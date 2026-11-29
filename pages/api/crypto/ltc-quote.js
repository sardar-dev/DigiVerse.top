import { createPagesServerClient } from "@supabase/auth-helpers-nextjs";
import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import {
  getLtcPayoutWallet,
  getLtcPriceUsd,
  requiredLtcConfirmations,
  usdToLtcAmount,
} from "../../../lib/ltcVerifier";

const QUOTE_TTL_MS = 30 * 60 * 1000;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "method_not_allowed" });
  }

  const ltcWallet = getLtcPayoutWallet();
  if (!ltcWallet) {
    return res.status(503).json({ success: false, error: "ltc_not_configured" });
  }

  let session = null;
  try {
    const supabaseServer = createPagesServerClient({ req, res });
    const sessionRes = await supabaseServer.auth.getSession();
    session = sessionRes.data?.session || null;
  } catch {}

  const { order_id, invoice_id, refresh = false } = req.body || {};
  if (!order_id && !invoice_id) {
    return res.status(400).json({ success: false, error: "order_or_invoice_required" });
  }

  if (order_id) {
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select("id, user_id, total, expected_amount, status, ltc_expected_amount, ltc_rate_usd, ltc_quoted_at")
      .eq("id", order_id)
      .maybeSingle();

    if (error && /ltc_expected_amount/i.test(error.message || "")) {
      return res.status(500).json({ success: false, error: "ltc_migration_pending" });
    }
    if (error || !order) {
      return res.status(404).json({ success: false, error: "order_not_found" });
    }
    if (order.user_id && (!session || order.user_id !== session.user.id)) {
      return res.status(403).json({ success: false, error: "not_your_order" });
    }

    const usdAmount = Number(order.expected_amount || order.total || 0);
    const reqConf = requiredLtcConfirmations(usdAmount);
    const existingQuotedAt = order.ltc_quoted_at ? new Date(order.ltc_quoted_at).getTime() : 0;
    if (
      !refresh &&
      Number(order.ltc_expected_amount) > 0 &&
      (order.status === "awaiting_confirmations" || Date.now() - existingQuotedAt < QUOTE_TTL_MS)
    ) {
      return res.status(200).json({
        success: true,
        ltc_amount: Number(order.ltc_expected_amount),
        ltc_rate_usd: Number(order.ltc_rate_usd),
        required_confirmations: reqConf,
        payout_wallet: ltcWallet,
      });
    }

    let rate;
    try {
      rate = await getLtcPriceUsd();
    } catch (e) {
      return res.status(503).json({ success: false, error: "ltc_price_unavailable" });
    }

    const ltcAmount = usdToLtcAmount(usdAmount, rate);
    if (!ltcAmount) {
      return res.status(400).json({ success: false, error: "invalid_amount" });
    }

    const { error: updErr } = await supabaseAdmin
      .from("orders")
      .update({
        payment_network: "ltc",
        ltc_expected_amount: ltcAmount,
        ltc_rate_usd: rate,
        ltc_quoted_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    if (updErr) {
      return res.status(500).json({ success: false, error: updErr.message });
    }

    return res.status(200).json({
      success: true,
      ltc_amount: ltcAmount,
      ltc_rate_usd: rate,
      required_confirmations: reqConf,
      payout_wallet: ltcWallet,
    });
  }

  // Wallet deposit invoice quote
  if (!session) {
    return res.status(401).json({ success: false, error: "login_required" });
  }

  const { data: invoice, error: invErr } = await supabaseAdmin
    .from("wallet_deposit_invoices")
    .select("id, user_id, requested_amount, unique_amount, status, expires_at, ltc_expected_amount, ltc_rate_usd, ltc_quoted_at")
    .eq("id", invoice_id)
    .maybeSingle();

  if (invErr && /ltc_expected_amount/i.test(invErr.message || "")) {
    return res.status(500).json({ success: false, error: "ltc_migration_pending" });
  }
  if (invErr || !invoice || invoice.user_id !== session.user.id) {
    return res.status(404).json({ success: false, error: "invoice_not_found" });
  }
  if (!["pending", "awaiting_confirmations"].includes(invoice.status)) {
    return res.status(409).json({ success: false, error: "invoice_not_pending" });
  }

  const usdForConfirmations = Number(invoice.requested_amount || invoice.unique_amount || 0);
  const usdToConvert = Number(invoice.unique_amount || invoice.requested_amount || 0);
  const reqConf = requiredLtcConfirmations(usdForConfirmations);

  const existingQuotedAt = invoice.ltc_quoted_at ? new Date(invoice.ltc_quoted_at).getTime() : 0;
  if (
    !refresh &&
    Number(invoice.ltc_expected_amount) > 0 &&
    (invoice.status === "awaiting_confirmations" || Date.now() - existingQuotedAt < QUOTE_TTL_MS)
  ) {
    return res.status(200).json({
      success: true,
      ltc_amount: Number(invoice.ltc_expected_amount),
      ltc_rate_usd: Number(invoice.ltc_rate_usd),
      required_confirmations: reqConf,
      payout_wallet: ltcWallet,
    });
  }

  let rate;
  try {
    rate = await getLtcPriceUsd();
  } catch {
    return res.status(503).json({ success: false, error: "ltc_price_unavailable" });
  }

  const ltcAmount = usdToLtcAmount(usdToConvert, rate);
  if (!ltcAmount) {
    return res.status(400).json({ success: false, error: "invalid_amount" });
  }

  const { error: updInvErr } = await supabaseAdmin
    .from("wallet_deposit_invoices")
    .update({
      payment_network: "ltc",
      ltc_expected_amount: ltcAmount,
      ltc_rate_usd: rate,
      ltc_quoted_at: new Date().toISOString(),
    })
    .eq("id", invoice.id);

  if (updInvErr) {
    return res.status(500).json({ success: false, error: updInvErr.message });
  }

  return res.status(200).json({
    success: true,
    ltc_amount: ltcAmount,
    ltc_rate_usd: rate,
    required_confirmations: reqConf,
    payout_wallet: ltcWallet,
  });
}
