import { createPagesServerClient } from "@supabase/auth-helpers-nextjs";
import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { verifyUsdtTopup } from "../../../lib/bscscan";
import { getNetworkConfig, isLtcNetwork } from "../../../lib/cryptoNetworks";
import { isLtcTxHashFormat, normalizeLtcTxHash, verifyLtcTransfer } from "../../../lib/ltcVerifier";
import { claimTxHash, confirmTxHash, releaseTxHash } from "../../../lib/claimTxHash";
import { frozenSeconds, recordWrongHash, isWrongHash, frozenResponse } from "../../../lib/hashLimit";
import { notifyTelegramDeposit, notifyTelegramDepositIssue } from "../../../lib/telegram";

// Customer must first create a deposit invoice (see
// create-deposit-invoice.js), which assigns a unique exact amount
// (e.g. $10.0047) to their requested round amount (e.g. $10). They
// send exactly that amount, then submit the tx hash here.
//
// Why: crediting "whatever amount the tx moved" (the old behavior)
// let anyone who sees a pending transfer to our payout wallet on the
// public blockchain race the real sender to submit that hash first.
// Matching the on-chain amount against an invoice ONLY the current
// user holds — and never releasing that unique amount to anyone else
// while it's still pending — makes that race impossible: an
// attacker's own transaction can only ever match an invoice the
// attacker themselves created, so claiming someone else's transfer
// no longer buys them anything.
// Invoices differ by as little as 0.0001, so the match must be exact —
// this only absorbs float rounding, never a neighboring invoice.
const AMOUNT_TOLERANCE = 0.00002;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "method_not_allowed" });
  }

  const supabaseServer = createPagesServerClient({ req, res });
  const {
    data: { session },
  } = await supabaseServer.auth.getSession();

  if (!session) {
    return res.status(401).json({ success: false, error: "login_required" });
  }

  const { tx_hash: rawTxHash, invoice_id, network: rawNetwork } = req.body || {};
  if (!rawTxHash) {
    return res.status(400).json({ success: false, error: "tx_hash_required" });
  }
  if (!invoice_id) {
    return res.status(400).json({ success: false, error: "invoice_required" });
  }
  const hintedLtc = isLtcNetwork(rawNetwork) || (!rawNetwork && isLtcTxHashFormat(rawTxHash));
  const tx_hash = hintedLtc
    ? normalizeLtcTxHash(rawTxHash) || String(rawTxHash).trim().toLowerCase()
    : String(rawTxHash).trim().toLowerCase();
  const clientIp =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "";
  const selectedNet = getNetworkConfig(rawNetwork);

  // Too many wrong hashes recently → short freeze.
  const frozen = await frozenSeconds(session.user.id);
  if (frozen > 0) return res.status(429).json(frozenResponse(frozen));

  // The invoice must belong to this user and still be pending (or awaiting_confirmations).
  let { data: invoice, error: invErr } = await supabaseAdmin
    .from("wallet_deposit_invoices")
    .select("id, user_id, requested_amount, unique_amount, status, tx_hash, payment_network, ltc_expected_amount, expires_at")
    .eq("id", invoice_id)
    .single();
  if (invErr && /ltc_expected_amount|payment_network/i.test(invErr.message || "")) {
    ({ data: invoice, error: invErr } = await supabaseAdmin
      .from("wallet_deposit_invoices")
      .select("id, user_id, requested_amount, unique_amount, status, tx_hash, expires_at")
      .eq("id", invoice_id)
      .single());
  }

  if (invErr || !invoice || invoice.user_id !== session.user.id) {
    return res.status(404).json({ success: false, error: "invoice_not_found" });
  }

  const isResumingAwaiting =
    invoice.status === "awaiting_confirmations" &&
    invoice.tx_hash &&
    invoice.tx_hash.toLowerCase() === tx_hash;

  if (invoice.status !== "pending" && !isResumingAwaiting) {
    return res.status(409).json({ success: false, error: "invoice_not_pending" });
  }
  if (invoice.status === "pending" && new Date(invoice.expires_at).getTime() < Date.now()) {
    await supabaseAdmin
      .from("wallet_deposit_invoices")
      .update({ status: "expired" })
      .eq("id", invoice.id)
      .eq("status", "pending"); // don't resurrect one matched moments ago
    try {
      await notifyTelegramDepositIssue({
        email: session.user.email,
        requestedAmount: invoice.requested_amount,
        uniqueAmount: invoice.unique_amount,
        network: selectedNet.networkName,
        networkId: selectedNet.id,
        token: selectedNet.token,
        txHash: tx_hash,
        error: "invoice_expired",
        errorDetails: "Deposit invoice expired before tx hash verification.",
        clientIp,
      });
    } catch {}
    return res.status(410).json({ success: false, error: "invoice_expired" });
  }

  // Atomic claim — or resume ownership if this invoice is already awaiting LTC confirmations.
  if (isResumingAwaiting) {
    const { data: existingClaim } = await supabaseAdmin
      .from("used_tx_hashes")
      .select("used_by_type, used_by_id, status")
      .eq("tx_hash", tx_hash)
      .maybeSingle();
    if (existingClaim && existingClaim.used_by_id !== invoice.id) {
      return res.status(409).json({ success: false, error: "tx_already_used" });
    }
    if (!existingClaim) {
      const claim = await claimTxHash(tx_hash, "topup", invoice.id);
      if (!claim.claimed) return res.status(409).json({ success: false, error: "tx_already_used" });
    }
  } else {
    const claim = await claimTxHash(tx_hash, "topup", invoice.id);
    if (!claim.claimed) {
      const lock = await recordWrongHash(session.user.id);
      try {
        await notifyTelegramDepositIssue({
          email: session.user.email,
          requestedAmount: invoice.requested_amount,
          uniqueAmount: invoice.unique_amount,
          network: selectedNet.networkName,
          networkId: selectedNet.id,
          token: selectedNet.token,
          txHash: tx_hash,
          error: "tx_already_used",
          errorDetails: "Transaction hash was already claimed by another order or deposit.",
          clientIp,
        });
      } catch {}
      return res.status(409).json({
        success: false,
        error: lock ? "too_many_attempts" : "tx_already_used",
        ...(lock ? { retry_after: lock } : {}),
      });
    }
  }

  const isLtcInvoice = hintedLtc || invoice.payment_network === "ltc";
  let verdict;
  if (isLtcInvoice) {
    if (!Number(invoice.ltc_expected_amount)) {
      verdict = { ok: false, reason: "ltc_quote_missing" };
    } else {
      verdict = await verifyLtcTransfer({
        txHash: tx_hash,
        expectedLtcAmount: invoice.ltc_expected_amount,
        expectedUsdAmount: invoice.requested_amount,
      });
    }
  } else {
    verdict = await verifyUsdtTopup({ txHash: tx_hash, networkKey: rawNetwork });
  }

  if (!verdict.ok) {
    if (verdict.reason === "awaiting_confirmations" && isLtcInvoice) {
      await supabaseAdmin
        .from("wallet_deposit_invoices")
        .update({ status: "awaiting_confirmations", tx_hash, payment_network: "ltc" })
        .eq("id", invoice.id);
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

    if (isResumingAwaiting && verdict.reason === "chain_lookup_failed") {
      return res.status(202).json({
        success: false,
        awaiting_confirmations: true,
        error: "chain_lookup_failed",
        network: "ltc",
        tx_hash,
      });
    }

    await releaseTxHash(tx_hash);
    if (isResumingAwaiting) {
      await supabaseAdmin
        .from("wallet_deposit_invoices")
        .update({ status: "pending", tx_hash: null })
        .eq("id", invoice.id);
    }
    const lock = isWrongHash(verdict.reason) ? await recordWrongHash(session.user.id) : 0;
    if (verdict.reason === "wrong_recipient" || verdict.reason === "tx_failed") {
      try {
        await notifyTelegramDepositIssue({
          email: session.user.email,
          requestedAmount: invoice.requested_amount,
          uniqueAmount: invoice.unique_amount,
          network: selectedNet.networkName,
          networkId: selectedNet.id,
          token: selectedNet.token,
          txHash: tx_hash,
          error: verdict.reason,
          errorDetails:
            verdict.reason === "wrong_recipient"
              ? "Transfer was not sent to the configured payout wallet/token."
              : "Transaction failed on-chain.",
          clientIp,
        });
      } catch {}
    }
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

  // For EVM USD stablecoins, match exact invoice USD figure tightly;
  // LTC tolerance was already verified against invoice.ltc_expected_amount in verifyLtcTransfer.
  if (!isLtcInvoice && Math.abs(verdict.amount - Number(invoice.unique_amount)) > AMOUNT_TOLERANCE) {
    await releaseTxHash(tx_hash);
    const lock = await recordWrongHash(session.user.id);
    const verifiedNet = getNetworkConfig(verdict.network || rawNetwork);
    try {
      await notifyTelegramDepositIssue({
        email: session.user.email,
        requestedAmount: invoice.requested_amount,
        uniqueAmount: invoice.unique_amount,
        receivedAmount: verdict.amount,
        network: verdict.networkName || verifiedNet.networkName,
        networkId: verdict.network || verifiedNet.id,
        token: verdict.token || verifiedNet.token,
        txHash: tx_hash,
        error: "amount_mismatch",
        errorDetails: `Sent $${Number(verdict.amount).toFixed(4)} instead of exact invoice figure $${Number(invoice.unique_amount).toFixed(4)}.`,
        clientIp,
      });
    } catch {}
    if (lock) {
      return res.status(429).json({ success: false, error: "too_many_attempts", retry_after: lock });
    }
    return res.status(202).json({
      success: false,
      error: "amount_mismatch",
      expected: Number(invoice.unique_amount),
      received: verdict.amount,
    });
  }

  await confirmTxHash(tx_hash);

  const verifiedNet = getNetworkConfig(isLtcInvoice ? "ltc" : verdict.network || rawNetwork);
  const invoiceMatchPatch = {
    status: "matched",
    tx_hash,
    payment_network: isLtcInvoice ? "ltc" : verifiedNet.id,
  };

  // Atomically claim and close the pending/awaiting invoice before crediting balance
  // so two concurrent requests with different hashes cannot double-credit one invoice.
  let { data: matchedInvoice, error: matchErr } = await supabaseAdmin
    .from("wallet_deposit_invoices")
    .update(invoiceMatchPatch)
    .eq("id", invoice.id)
    .in("status", ["pending", "awaiting_confirmations"])
    .select("id")
    .maybeSingle();

  if (matchErr && /payment_network/i.test(matchErr.message || "")) {
    delete invoiceMatchPatch.payment_network;
    ({ data: matchedInvoice, error: matchErr } = await supabaseAdmin
      .from("wallet_deposit_invoices")
      .update(invoiceMatchPatch)
      .eq("id", invoice.id)
      .in("status", ["pending", "awaiting_confirmations"])
      .select("id")
      .maybeSingle());
  }

  if (matchErr || !matchedInvoice) {
    return res.status(409).json({ success: false, error: "invoice_not_pending" });
  }

  // Credit the round amount the customer asked for, not the unique
  // decimal figure — the extra cents were only ever a matching
  // fingerprint, never meant to show up in their balance.
  const creditAmount = Number(invoice.requested_amount);

  const { error: insertErr } = await supabaseAdmin.from("wallet_topups").insert({
    user_id: session.user.id,
    tx_hash,
    amount: creditAmount,
    status: "credited",
  });
  if (insertErr) {
    if (insertErr.code === "23505") {
      return res.status(409).json({ success: false, error: "tx_already_used" });
    }
    return res.status(500).json({ success: false, error: insertErr.message });
  }

  // Atomic, single-statement balance credit.
  const { data: newBalance, error: balErr } = await supabaseAdmin.rpc(
    "increment_balance",
    { p_user_id: session.user.id, p_amount: creditAmount }
  );
  if (balErr) {
    return res.status(500).json({ success: false, error: balErr.message });
  }

  let customerEmail = session.user.email;
  if (!customerEmail) {
    try {
      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("email")
        .eq("id", session.user.id)
        .maybeSingle();
      if (prof?.email) customerEmail = prof.email;
    } catch {}
  }

  // Await Telegram alert (bounded by timeout) so Vercel serverless does not drop it
  try {
    await notifyTelegramDeposit({
      email: customerEmail,
      amount: creditAmount,
      uniqueAmount: isLtcInvoice ? Number(invoice.ltc_expected_amount) : Number(invoice.unique_amount),
      networkId: verdict.network || verifiedNet.id,
      network: verdict.networkName || verifiedNet.networkName,
      token: verdict.token || verifiedNet.token,
      txHash: tx_hash,
      newBalance,
    });
  } catch (e) {
    console.warn("[topup] telegram alert error:", e?.message);
  }

  return res.status(200).json({ success: true, credited: creditAmount, balance: newBalance });
}
