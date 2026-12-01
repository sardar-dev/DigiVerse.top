import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { requireAdmin } from "../../../lib/requireAdmin";
import { CRYPTO_NETWORKS, isLtcNetwork } from "../../../lib/cryptoNetworks";
import { isLtcTxHashFormat } from "../../../lib/ltcVerifier";

const LIMIT = 150;
const PAID_STATUSES = ["paid", "fulfilling", "delivered", "awaiting_manual_fulfillment"];
const PROBLEM_STATUSES = ["failed", "needs_reconciliation", "refunded", "cancelled"];

function resolvePaymentDisplay({ paymentNetwork, txHash, ltcExpectedAmount, usdExact }) {
  const cleanHash = txHash ? String(txHash).trim() : null;
  let networkId = null;

  if (paymentNetwork && CRYPTO_NETWORKS[paymentNetwork]) {
    networkId = paymentNetwork;
  } else if ((cleanHash && isLtcTxHashFormat(cleanHash)) || Number(ltcExpectedAmount) > 0) {
    networkId = "ltc";
  } else if (cleanHash) {
    // Legacy EVM rows recorded before per-network tracking defaulted to BSC BEP20
    networkId = "usdt_bep20";
  }

  if (!networkId) {
    return {
      network_id: null,
      network_label: null,
      token: null,
      coin_amount: usdExact !== null && usdExact !== undefined ? Number(usdExact) : null,
      explorer_url: null,
    };
  }

  const net = CRYPTO_NETWORKS[networkId];
  const isLtc = isLtcNetwork(networkId);
  const coinAmount = isLtc
    ? Number(ltcExpectedAmount) > 0
      ? Number(ltcExpectedAmount)
      : null
    : usdExact !== null && usdExact !== undefined
    ? Number(usdExact)
    : null;

  return {
    network_id: networkId,
    network_label: net.shortNetwork,
    token: net.token,
    coin_amount: coinAmount,
    explorer_url: cleanHash && net.explorerTx ? `${net.explorerTx}${encodeURIComponent(cleanHash)}` : null,
  };
}

// Every incoming-money event the admin cares about, in one list:
//  - wallet_topup  : deposits made from the wallet page (credited, or the
//                    generated-but-unpaid invoices: pending / expired)
//  - onchain_order : products paid directly on-chain (with tx hash,
//                    plus orders still awaiting payment in the last 24h)
//  - adjustment    : manual credits/debits made by an admin
// Runs only when the tab is opened or refreshed.
export default async function handler(req, res) {
  const session = await requireAdmin(req, res);
  if (!session) return;

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  async function fetchInputs(withNetworkCols) {
    const invCols = withNetworkCols
      ? "id, user_id, requested_amount, unique_amount, status, tx_hash, payment_network, ltc_expected_amount, expires_at, created_at"
      : "id, user_id, requested_amount, unique_amount, status, tx_hash, expires_at, created_at";
    const orderCols = withNetworkCols
      ? "id, user_id, email, order_number, total, expected_amount, payment_network, ltc_expected_amount, status, tx_hash, created_at, products(title)"
      : "id, user_id, email, order_number, total, expected_amount, status, tx_hash, created_at, products(title)";

    return Promise.all([
      supabaseAdmin
        .from("wallet_topups")
        .select("id, user_id, tx_hash, amount, status, created_at")
        .order("created_at", { ascending: false })
        .limit(LIMIT),
      supabaseAdmin
        .from("wallet_deposit_invoices")
        .select(invCols)
        .order("created_at", { ascending: false })
        .limit(LIMIT),
      supabaseAdmin
        .from("orders")
        .select(orderCols)
        .eq("paid_with", "onchain")
        .not("tx_hash", "is", null)
        .order("created_at", { ascending: false })
        .limit(LIMIT),
      supabaseAdmin
        .from("orders")
        .select(orderCols)
        .eq("paid_with", "onchain")
        .eq("status", "pending_payment")
        .is("tx_hash", null)
        .gte("created_at", dayAgo)
        .order("created_at", { ascending: false })
        .limit(LIMIT),
      supabaseAdmin
        .from("wallet_adjustments")
        .select("id, user_id, amount, reason, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
  }

  let [topupsRes, invoicesRes, paidOrdersRes, pendingOrdersRes, adjRes] = await fetchInputs(true);
  if ([invoicesRes, paidOrdersRes, pendingOrdersRes].some((r) => r.error && /payment_network|ltc_expected_amount/i.test(r.error.message || ""))) {
    [topupsRes, invoicesRes, paidOrdersRes, pendingOrdersRes, adjRes] = await fetchInputs(false);
  }

  for (const r of [topupsRes, invoicesRes, paidOrdersRes, pendingOrdersRes, adjRes]) {
    if (r.error) return res.status(500).json({ success: false, error: r.error.message });
  }

  const topups = topupsRes.data || [];
  const invoices = invoicesRes.data || [];
  const paidOrders = paidOrdersRes.data || [];
  const pendingOrders = pendingOrdersRes.data || [];
  const adjustments = adjRes.data || [];

  const userIds = [
    ...new Set(
      [...topups, ...invoices, ...paidOrders, ...pendingOrders, ...adjustments]
        .map((r) => r.user_id)
        .filter(Boolean)
    ),
  ];
  const emails = new Map();
  if (userIds.length) {
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("id, email")
      .in("id", userIds);
    for (const p of profiles || []) emails.set(p.id, p.email);
  }
  const emailOf = (row) =>
    (row.user_id ? emails.get(row.user_id) : null) ||
    row.email ||
    (row.user_id ? `Account #${String(row.user_id).slice(0, 6)}` : "Guest");

  // Exact on-chain amount for a credited top-up = its matched invoice.
  const invoiceByTx = new Map();
  for (const inv of invoices) if (inv.tx_hash) invoiceByTx.set(inv.tx_hash.toLowerCase(), inv);

  const now = Date.now();
  const rows = [];

  for (const t of topups) {
    const inv = t.tx_hash ? invoiceByTx.get(String(t.tx_hash).toLowerCase()) : null;
    const payMeta = resolvePaymentDisplay({
      paymentNetwork: inv?.payment_network,
      txHash: t.tx_hash,
      ltcExpectedAmount: inv?.ltc_expected_amount,
      usdExact: inv?.unique_amount ?? null,
    });
    rows.push({
      id: `t-${t.id}`,
      source: "wallet_topup",
      state: t.status === "credited" ? "confirmed" : "problem",
      label: t.status === "credited" ? "Credited" : t.status,
      email: emailOf(t),
      amount: Number(t.amount),
      exact: inv?.unique_amount ?? null,
      ...payMeta,
      note: "Wallet top-up",
      tx_hash: t.tx_hash,
      created_at: t.created_at,
    });
  }

  for (const i of invoices) {
    if (i.status === "matched") continue; // already shown as a credited top-up
    const confirming = i.status === "awaiting_confirmations";
    const expired =
      !confirming &&
      (i.status === "expired" ||
        i.status === "cancelled" ||
        (i.status === "pending" && new Date(i.expires_at).getTime() < now));
    const txHash = confirming ? i.tx_hash || null : null;
    const payMeta = resolvePaymentDisplay({
      paymentNetwork: i.payment_network,
      txHash,
      ltcExpectedAmount: i.ltc_expected_amount,
      usdExact: Number(i.unique_amount),
    });
    rows.push({
      id: `i-${i.id}`,
      source: "wallet_topup",
      state: expired ? "expired" : "pending",
      label: confirming ? "Confirming on-chain" : expired ? "Expired" : "Awaiting payment",
      email: emailOf(i),
      amount: Number(i.requested_amount),
      exact: Number(i.unique_amount),
      ...payMeta,
      note: confirming ? "Wallet top-up (confirming)" : "Wallet top-up (not paid)",
      tx_hash: txHash,
      created_at: i.created_at,
    });
  }

  for (const o of [...paidOrders, ...pendingOrders]) {
    let state = "pending";
    let label = "Awaiting payment";
    if (o.tx_hash) {
      if (PAID_STATUSES.includes(o.status)) {
        state = "confirmed";
        label = "Paid";
      } else if (PROBLEM_STATUSES.includes(o.status)) {
        state = "problem";
        label = o.status.replaceAll("_", " ");
      } else if (o.status === "awaiting_confirmations") {
        label = "Confirming on-chain";
      } else {
        label = "Verifying";
      }
    }
    const payMeta = resolvePaymentDisplay({
      paymentNetwork: o.payment_network,
      txHash: o.tx_hash,
      ltcExpectedAmount: o.ltc_expected_amount,
      usdExact: Number(o.expected_amount),
    });
    rows.push({
      id: `o-${o.id}`,
      source: "onchain_order",
      state,
      label,
      email: emailOf(o),
      amount: Number(o.total),
      exact: Number(o.expected_amount),
      ...payMeta,
      note: `Order #${o.order_number} · ${o.products?.title || "product"}`,
      tx_hash: o.tx_hash,
      created_at: o.created_at,
    });
  }

  for (const a of adjustments) {
    const amt = Number(a.amount);
    rows.push({
      id: `a-${a.id}`,
      source: "adjustment",
      state: "confirmed",
      label: amt >= 0 ? "Admin credit" : "Admin debit",
      email: emailOf(a),
      amount: amt,
      exact: null,
      network_id: null,
      network_label: null,
      token: null,
      coin_amount: null,
      explorer_url: null,
      note: a.reason,
      tx_hash: null,
      created_at: a.created_at,
    });
  }

  rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const since = now - 24 * 60 * 60 * 1000;
  const recent = (src) =>
    rows.filter(
      (r) => r.source === src && r.state === "confirmed" && new Date(r.created_at).getTime() >= since
    );
  const sum = (list) => Number(list.reduce((s, r) => s + r.amount, 0).toFixed(2));
  const topup24 = recent("wallet_topup");
  const order24 = recent("onchain_order");

  return res.status(200).json({
    success: true,
    rows,
    summary: {
      topup24Count: topup24.length,
      topup24Amount: sum(topup24),
      order24Count: order24.length,
      order24Amount: sum(order24),
      pending: rows.filter((r) => r.state === "pending").length,
    },
  });
}
