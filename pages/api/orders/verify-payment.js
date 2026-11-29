import { createPagesServerClient } from "@supabase/auth-helpers-nextjs";
import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { verifyUsdtPayment } from "../../../lib/bscscan";
import { isLtcNetwork } from "../../../lib/cryptoNetworks";
import { isLtcTxHashFormat, normalizeLtcTxHash, verifyLtcTransfer } from "../../../lib/ltcVerifier";
import { fulfillOrder } from "../../../lib/fulfillOrder";
import { claimTxHash, confirmTxHash, releaseTxHash } from "../../../lib/claimTxHash";
import { frozenSeconds, recordWrongHash, isWrongHash, frozenResponse } from "../../../lib/hashLimit";
import { cleanupExpiredPendingOrders } from "../../../lib/orderCleanup";
import { notifyTelegramPaymentIssue } from "../../../lib/telegram";

export const config = { maxDuration: 30 };

// Step 2 of checkout: customer submits the tx hash of their USDT
// (BEP20) transfer. We verify it on-chain, and if it checks out we
// immediately buy from DigiTrust and store the delivered items.
//
// Two things make this safe under double-clicks / parallel requests:
//  1. Claiming the order (pending_payment -> payment_submitted) is a
//     single conditional UPDATE — only one concurrent request can
//     ever win it.
//  2. Claiming the tx hash is a single atomic INSERT into a table
//     keyed on lower(tx_hash) — only one concurrent request can ever
//     claim the same transaction, and it can't be reused for a
//     different order or a wallet top-up either.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "method_not_allowed" });
  }

  let session = null;
  try {
    const supabaseServer = createPagesServerClient({ req, res });
    const sessionRes = await supabaseServer.auth.getSession();
    session = sessionRes.data?.session || null;
  } catch {}

  const { order_id, tx_hash: rawTxHash, network: rawNetwork } = req.body || {};
  if (!order_id || !rawTxHash) {
    return res.status(400).json({ success: false, error: "invalid_request" });
  }
  const hintedLtc = isLtcNetwork(rawNetwork) || (!rawNetwork && isLtcTxHashFormat(rawTxHash));
  const tx_hash = hintedLtc
    ? normalizeLtcTxHash(rawTxHash) || String(rawTxHash).trim().toLowerCase()
    : String(rawTxHash).trim().toLowerCase();

  const callerKey = session?.user?.id || (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "guest";

  // Too many wrong hashes recently → short freeze.
  const frozen = await frozenSeconds(callerKey);
  if (frozen > 0) return res.status(429).json(frozenResponse(frozen));

  const { data: order, error: orderErr } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", order_id)
    .single();

  if (orderErr || !order) {
    return res.status(404).json({ success: false, error: "order_not_found" });
  }

  // Reject and purge if unpaid order is older than 30 minutes
  const orderAgeMs = Date.now() - new Date(order.created_at).getTime();
  if (order.status === "pending_payment" && orderAgeMs >= 30 * 60 * 1000) {
    cleanupExpiredPendingOrders().catch(() => {});
    try {
      await notifyTelegramPaymentIssue({
        order,
        stage: `Payment Page > Crypto Verification (${rawNetwork || "EVM"})`,
        method: `Crypto (${rawNetwork || "EVM"})`,
        txHash: tx_hash,
        error: "order_expired",
        errorDetails: "Order expired after 30 minutes.",
        clientIp: callerKey,
      });
    } catch {}
    return res.status(410).json({
      success: false,
      error: "order_expired",
      message: "This order has expired after 30 minutes. Please place a new order.",
    });
  }

  // Handle Demo / Test Product (ID: -99): instantly verify any text/hash without querying blockchain RPC
  if (order.product_id === -99) {
    const { data: claimedOrder, error: claimErr } = await supabaseAdmin
      .from("orders")
      .update({
        status: "paid",
        tx_hash: String(rawTxHash || "demo_test_hash").slice(0, 66),
        paid_with: "Crypto (Demo Test)",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .eq("status", "pending_payment")
      .select()
      .single();

    if (claimErr || !claimedOrder) {
      return res.status(409).json({ success: false, error: `order_already_${order.status}` });
    }

    let result;
    try {
      result = await fulfillOrder(claimedOrder);
    } catch (e) {
      console.error("[verify-payment] demo fulfillOrder threw:", e?.message);
      return res.status(500).json({ success: false, error: "fulfillment_failed" });
    }

    return res.status(200).json({ success: true, items: result.items || [], manual: false });
  }

  // If order belongs to an authenticated user, only that user can submit payment
  if (order.user_id && (!session || order.user_id !== session.user.id)) {
    return res.status(403).json({ success: false, error: "not_your_order" });
  }

  const isResumingAwaiting =
    order.status === "awaiting_confirmations" &&
    order.tx_hash &&
    order.tx_hash.toLowerCase() === tx_hash;

  if (order.status !== "pending_payment" && !isResumingAwaiting) {
    return res.status(409).json({ success: false, error: `order_already_${order.status}` });
  }

  // Atomically claim this tx hash before checking on-chain. When polling an order
  // already in `awaiting_confirmations`, verify the pending claim belongs to this order.
  if (isResumingAwaiting) {
    const { data: existingClaim } = await supabaseAdmin
      .from("used_tx_hashes")
      .select("used_by_type, used_by_id, status")
      .eq("tx_hash", tx_hash)
      .maybeSingle();
    if (existingClaim && existingClaim.used_by_id !== order.id) {
      return res.status(409).json({ success: false, error: "tx_already_used" });
    }
    if (!existingClaim) {
      const claim = await claimTxHash(tx_hash, "order", order.id);
      if (!claim.claimed) return res.status(409).json({ success: false, error: "tx_already_used" });
    }
  } else {
    const claim = await claimTxHash(tx_hash, "order", order.id);
    if (!claim.claimed) {
      const lock = await recordWrongHash(session?.user?.id || callerKey);
      try {
        await notifyTelegramPaymentIssue({
          order,
          stage: `Payment Page > Crypto Verification (${rawNetwork || "EVM"})`,
          method: `Crypto (${rawNetwork || "EVM"})`,
          network: rawNetwork,
          txHash: tx_hash,
          error: "tx_already_used",
          errorDetails: "Transaction hash has already been claimed on another order or deposit.",
          clientIp: callerKey,
          userEmail: session?.user?.email,
        });
      } catch {}
      return res.status(409).json({
        success: false,
        error: lock ? "too_many_attempts" : "tx_already_used",
        ...(lock ? { retry_after: lock } : {}),
      });
    }
  }

  // Atomically claim the order itself: only succeeds if it's still
  // pending_payment or awaiting_confirmations (when polling LTC).
  const expectedPrevStatus = order.status;
  const { data: claimedOrder, error: claimErr } = await supabaseAdmin
    .from("orders")
    .update({ status: "payment_submitted", tx_hash, updated_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", expectedPrevStatus)
    .select()
    .single();

  if (claimErr || !claimedOrder) {
    if (!isResumingAwaiting) await releaseTxHash(tx_hash);
    return res.status(409).json({ success: false, error: `order_already_${order.status}` });
  }

  const isLtcOrder = hintedLtc || claimedOrder.payment_network === "ltc";
  let verdict;
  if (isLtcOrder) {
    if (!Number(claimedOrder.ltc_expected_amount)) {
      verdict = { ok: false, reason: "ltc_quote_missing" };
    } else {
      verdict = await verifyLtcTransfer({
        txHash: tx_hash,
        expectedLtcAmount: claimedOrder.ltc_expected_amount,
        expectedUsdAmount: claimedOrder.expected_amount || claimedOrder.total,
      });
    }
  } else {
    verdict = await verifyUsdtPayment({
      txHash: tx_hash,
      expectedAmount: claimedOrder.expected_amount,
      networkKey: rawNetwork,
    });
  }

  if (!verdict.ok) {
    // Keep mempool-verified LTC orders in `awaiting_confirmations` (with tx_hash claimed)
    // so 30-min cleanup never cancels an in-flight payment while blocks confirm.
    if (verdict.reason === "awaiting_confirmations" && isLtcOrder) {
      await supabaseAdmin
        .from("orders")
        .update({
          status: "awaiting_confirmations",
          paid_with: "onchain",
          payment_network: "ltc",
          tx_hash,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);
      return res.status(202).json({
        success: false,
        awaiting_confirmations: true,
        error: "awaiting_confirmations",
        confirmations: verdict.confirmations ?? 0,
        required_confirmations: verdict.required_confirmations ?? 1,
        network: "ltc",
        tx_hash,
      });
    }

    // Transient explorer lookup blip while already awaiting confirmations: keep waiting state
    if (isResumingAwaiting && verdict.reason === "chain_lookup_failed") {
      await supabaseAdmin
        .from("orders")
        .update({ status: "awaiting_confirmations", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      return res.status(202).json({
        success: false,
        awaiting_confirmations: true,
        error: "chain_lookup_failed",
        network: "ltc",
        tx_hash,
      });
    }

    // Retryable — release both the order and the tx-hash claim so
    // the customer (or a retry) can try again once the tx confirms.
    await supabaseAdmin
      .from("orders")
      .update({ status: "pending_payment", updated_at: new Date().toISOString() })
      .eq("id", order.id);
    await releaseTxHash(tx_hash);
    const lock = isWrongHash(verdict.reason) ? await recordWrongHash(callerKey) : 0;

    try {
      await notifyTelegramPaymentIssue({
        order: claimedOrder,
        stage: `Payment Page > Crypto Verification (${verdict.networkName || rawNetwork || "EVM"})`,
        method: `Crypto (${verdict.networkName || rawNetwork || "EVM"})`,
        network: verdict.network || rawNetwork,
        txHash: tx_hash,
        error: verdict.reason,
        errorDetails: verdict.message || `On-chain check returned: ${verdict.reason}`,
        clientIp: callerKey,
        userEmail: session?.user?.email,
      });
    } catch {}

    return res.status(lock ? 429 : 202).json({
      success: false,
      error: lock ? "too_many_attempts" : verdict.reason,
      ...(verdict.confirmations !== undefined ? { confirmations: verdict.confirmations } : {}),
      ...(verdict.required_confirmations !== undefined
        ? { required_confirmations: verdict.required_confirmations }
        : {}),
      ...(lock ? { retry_after: lock } : {}),
    });
  }

  // Confirmed — burn the hash permanently and proceed.
  await confirmTxHash(tx_hash);

  const paidPatch = {
    status: "paid",
    paid_with: "onchain",
    updated_at: new Date().toISOString(),
    ...(verdict.network || rawNetwork ? { payment_network: verdict.network || rawNetwork } : {}),
  };
  let { error: paidErr } = await supabaseAdmin.from("orders").update(paidPatch).eq("id", order.id);
  if (paidErr && /payment_network/i.test(paidErr.message || "")) {
    delete paidPatch.payment_network;
    await supabaseAdmin.from("orders").update(paidPatch).eq("id", order.id);
  }

  let result;
  try {
    result = await fulfillOrder(claimedOrder);
  } catch (e) {
    console.error("[verify-payment] fulfillOrder threw:", e?.message);
    return res.status(500).json({ success: false, error: "fulfillment_failed_refund_pending" });
  }
  if (!result.success) {
    return res.status(502).json({ success: false, error: result.error });
  }
  if (Number(claimedOrder.gifts_redeemed || 0) > 0) {
    try {
      await supabaseAdmin.rpc("finalize_gift_redemption", {
        p_order_id: claimedOrder.id,
        p_actual_cost: claimedOrder.unit_cost ? Number(claimedOrder.unit_cost) : null,
      });
    } catch (finErr) {
      console.warn("[verify-payment] finalize_gift_redemption error:", finErr?.message);
    }
    try {
      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from("referral_gifts")
        .update({ status: "redeemed", redeemed_at: nowIso, order_id: claimedOrder.id })
        .or(`order_id.eq.${claimedOrder.id},and(owner_user_id.eq.${claimedOrder.user_id},status.eq.reserved)`);

      await supabaseAdmin
        .from("referral_gift_redemptions")
        .update({ status: "fulfilled", fulfilled_at: nowIso, order_id: claimedOrder.id })
        .or(`order_id.eq.${claimedOrder.id},and(user_id.eq.${claimedOrder.user_id},status.eq.reserved)`);
    } catch {}
  }

  return res.status(200).json({ success: true, items: result.items, manual: result.manual || false });
}
