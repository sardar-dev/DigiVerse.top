import { createPagesServerClient } from "@supabase/auth-helpers-nextjs";
import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { fulfillOrder } from "../../../lib/fulfillOrder";
import { resolveBuffProvider } from "../../../lib/tunvnBuff";
import * as tunvn from "../../../lib/suppliers/tunvn";
import { cleanupExpiredPendingOrders } from "../../../lib/orderCleanup";
import { notifyTelegramPaymentIssue } from "../../../lib/telegram";

export const config = { maxDuration: 30 };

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

  const { order_id } = req.body || {};
  if (!order_id) {
    return res.status(400).json({ success: false, error: "order_id_required" });
  }

  // Reject and purge if unpaid order is older than 30 minutes
  const { data: existingOrder } = await supabaseAdmin
    .from("orders")
    .select("id, status, created_at, product_id, quantity")
    .eq("id", order_id)
    .single();

  if (existingOrder) {
    const ageMs = Date.now() - new Date(existingOrder.created_at).getTime();
    if (existingOrder.status === "pending_payment" && ageMs >= 30 * 60 * 1000) {
      cleanupExpiredPendingOrders().catch(() => {});
      try {
        await notifyTelegramPaymentIssue({
          order: existingOrder,
          stage: "Payment Page > Pay with Wallet Balance",
          method: "Wallet Balance",
          error: "order_expired",
          errorDetails: "Order expired after 30 minutes.",
          userEmail: session?.user?.email,
        });
      } catch {}
      return res.status(410).json({
        success: false,
        error: "order_expired",
        message: "This order has expired after 30 minutes. Please place a new order.",
      });
    }
  }

  // Last line of defence: the order's quantity must still be inside the product's
  // min/max (create.js already checks this; limits may have changed since).
  if (existingOrder?.status === "pending_payment" && existingOrder.product_id != null) {
    const { data: lim } = await supabaseAdmin
      .from("products")
      .select("min_order_qty, max_order_qty")
      .eq("id", existingOrder.product_id)
      .maybeSingle();
    const q = Number(existingOrder.quantity) || 1;
    const lo = Number(lim?.min_order_qty) > 1 ? Number(lim.min_order_qty) : 1;
    const hi = Number(lim?.max_order_qty) > 0 ? Number(lim.max_order_qty) : null;
    if (q < lo) return res.status(400).json({ success: false, error: "qty_below_minimum", min_qty: lo });
    if (hi !== null && q > hi) return res.status(400).json({ success: false, error: "qty_exceeds_maximum", max_qty: hi });
  }

  // Atomically claim the order: only succeeds if it's still
  // pending_payment, so a double-click / parallel request can't pay
  // for (and deduct balance for) the same order twice.
  const { data: claimedOrder, error: claimErr } = await supabaseAdmin
    .from("orders")
    .update({ status: "paid", paid_with: "wallet_balance", updated_at: new Date().toISOString() })
    .eq("id", order_id)
    .eq("user_id", session.user.id)
    .eq("status", "pending_payment")
    .select()
    .single();

  if (claimErr || !claimedOrder) {
    return res.status(409).json({ success: false, error: "order_not_available" });
  }

  // Handle Demo / Test Product (ID: -99) immediately without touching wallet balance
  if (claimedOrder.product_id === -99) {
    let result;
    try {
      result = await fulfillOrder(claimedOrder);
    } catch (e) {
      console.error("[pay-with-balance] demo fulfillOrder threw:", e?.message);
      return res.status(500).json({ success: false, error: "fulfillment_failed" });
    }
    return res.status(200).json({ success: true, items: result.items || [], manual: false });
  }

  // Buff supplier pre-check: TunVN enforces wallet balance upfront; Ppure falls back to Manual queue if low
  let { data: prod, error: prodErr } = await supabaseAdmin
    .from("products")
    .select("tunvn_buff, buff_provider, cost_price")
    .eq("id", claimedOrder.product_id)
    .maybeSingle();
  if (prodErr && /buff_provider/i.test(prodErr.message || "")) {
    ({ data: prod } = await supabaseAdmin
      .from("products")
      .select("tunvn_buff, cost_price")
      .eq("id", claimedOrder.product_id)
      .maybeSingle());
  }

  if (resolveBuffProvider(prod) === "tunvn") {
    let tunvnBal = null;
    try {
      const balRes = await tunvn.getBalance();
      tunvnBal = balRes?.balance;
    } catch (e) {
      console.warn("[pay-with-balance] tunvn balance check failed (non-fatal):", e?.message);
    }

    // Only enforce balance limit if we successfully retrieved a finite balance number from TunVN.
    // If TunVN balance check timed out or was null, do not block the user — let buffOrder proceed.
    if (Number.isFinite(tunvnBal)) {
      const bal = Math.max(0, tunvnBal);
      const unitCost = Number(prod.cost_price) > 0 ? Number(prod.cost_price) : 0.06;
      const maxAffordable = Math.floor(bal / unitCost);
      const reqQty = Number(claimedOrder.quantity) || 1;

      if (maxAffordable < reqQty) {
        // Revert order back to pending_payment without touching user's wallet balance!
        await supabaseAdmin
          .from("orders")
          .update({ status: "pending_payment", updated_at: new Date().toISOString() })
          .eq("id", order_id);

        try {
          await notifyTelegramPaymentIssue({
            order: claimedOrder,
            product: prod,
            stage: "Payment Page > Pay with Wallet Balance",
            method: "Wallet Balance",
            error: "supplier_balance_limit",
            errorDetails: `Supplier capacity limit: available ${maxAffordable}B < requested ${reqQty}B`,
            userEmail: session?.user?.email,
          });
        } catch {}

        return res.status(409).json({
          success: false,
          error: "supplier_balance_limit",
          max_qty: maxAffordable,
          message: maxAffordable > 0
            ? `You can order up to ${maxAffordable}B tokens right now. Please lower your quantity.`
            : `This product is temporarily unavailable. Please try again later.`,
        });
      }
    }
  }

  // Atomic, single-statement balance deduction — `decrement_balance_
  // if_enough` does `balance = balance - x WHERE balance >= x` as one
  // Postgres UPDATE, so two simultaneous purchases can never both
  // succeed against a balance that only covers one of them.
  const { data: newBalance, error: balErr } = await supabaseAdmin.rpc(
    "decrement_balance_if_enough",
    { p_user_id: session.user.id, p_amount: claimedOrder.total }
  );

  if (balErr) {
    // Something went wrong before any money moved — safe to put the
    // order back for a retry.
    await supabaseAdmin
      .from("orders")
      .update({ status: "pending_payment", updated_at: new Date().toISOString() })
      .eq("id", order_id);
    return res.status(500).json({ success: false, error: balErr.message });
  }

  if (newBalance === null) {
    // The WHERE balance >= amount clause matched no row — insufficient funds.
    await supabaseAdmin
      .from("orders")
      .update({ status: "pending_payment", updated_at: new Date().toISOString() })
      .eq("id", order_id);

    try {
      await notifyTelegramPaymentIssue({
        order: claimedOrder,
        product: prod,
        stage: "Payment Page > Pay with Wallet Balance",
        method: "Wallet Balance",
        error: "insufficient_balance",
        errorDetails: "Customer wallet balance is insufficient to cover order total.",
        userEmail: session?.user?.email,
      });
    } catch {}

    return res.status(402).json({ success: false, error: "insufficient_balance" });
  }

  let result;
  try {
    result = await fulfillOrder(claimedOrder);
  } catch (e) {
    console.error("[pay-with-balance] fulfillOrder threw:", e?.message);
    // Unexpected crash — refund the balance immediately so user isn't stuck
    try {
      if (Number(claimedOrder.gifts_redeemed || 0) > 0) {
        await supabaseAdmin.rpc("release_reserved_gifts", { p_order_id: claimedOrder.id });
      }
      await supabaseAdmin.rpc("increment_balance", {
        p_user_id: session.user.id,
        p_amount: claimedOrder.total,
      });
    } catch (refundErr) {
      console.error("[pay-with-balance] auto-refund failed:", refundErr?.message);
    }
    await supabaseAdmin
      .from("orders")
      .update({ status: "failed", failure_reason: "fulfillment_crashed: " + (e?.message || "unknown"), updated_at: new Date().toISOString() })
      .eq("id", claimedOrder.id);
    return res.status(500).json({ success: false, error: "fulfillment_failed_please_contact_support" });
  }
  if (!result.success) {
    // fulfillOrder itself returned failure — check if it's a refundable failure
    const refundableErrors = [
      "out_of_stock_refund_pending",
      "fulfillment_failed_refund_pending",
      // NOT "fulfillment_uncertain_pending_review": an uncertain result (e.g. a
      // supplier timeout) may mean the supplier DID fulfil the order. Refunding
      // here would give the customer the goods and the money. The order stays
      // in needs_reconciliation for an admin to confirm, then deliver or refund.
    ];
    if (refundableErrors.includes(result.error)) {
      try {
        if (Number(claimedOrder.gifts_redeemed || 0) > 0) {
          await supabaseAdmin.rpc("release_reserved_gifts", { p_order_id: claimedOrder.id });
        }
        await supabaseAdmin.rpc("increment_balance", {
          p_user_id: session.user.id,
          p_amount: claimedOrder.total,
        });
        await supabaseAdmin
          .from("orders")
          .update({ status: "refunded", updated_at: new Date().toISOString() })
          .eq("id", claimedOrder.id);
        return res.status(409).json({ success: false, error: result.error + "_refunded" });
      } catch (refundErr) {
        console.error("[pay-with-balance] refund on failure failed:", refundErr?.message);
      }
    }
    return res.status(502).json({ success: false, error: result.error });
  }
  if (Number(claimedOrder.gifts_redeemed || 0) > 0) {
    try {
      await supabaseAdmin.rpc("finalize_gift_redemption", {
        p_order_id: claimedOrder.id,
        p_actual_cost: claimedOrder.unit_cost ? Number(claimedOrder.unit_cost) : null,
      });
    } catch (finErr) {
      console.warn("[pay-with-balance] finalize_gift_redemption error:", finErr?.message);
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
