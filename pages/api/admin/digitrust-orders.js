import { requireAdmin } from "../../../lib/requireAdmin";
import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { getOrders, getOrder } from "../../../lib/digitrust";

// GET                    -> raw list of DigiTrust's recent orders (old behaviour)
// GET ?order_id=<our id> -> a short, readable verdict for ONE of our orders:
//                           did DigiTrust really process it, and with how many items?
// Delivered items (logins/keys) are never returned, only counts.

const pick = (o, keys) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k];
  return null;
};
const itemCount = (o) => {
  const it = o?.items ?? o?.accounts ?? o?.delivered_items ?? o?.products;
  if (Array.isArray(it)) return it.length;
  if (typeof it === "string" && it.trim()) return it.split("\n").filter(Boolean).length;
  const n = pick(o, ["items_count", "item_count"]);
  return n === null ? null : Number(n);
};
function summarize(o) {
  return {
    id: pick(o, ["id", "order_id"]),
    status: pick(o, ["status", "state"]) || "unknown",
    product: pick(o, ["product_title", "title", "product_name"]) || pick(o?.product || {}, ["title", "name"]),
    quantity: Number(pick(o, ["quantity", "qty"])) || null,
    items: itemCount(o),
    price: pick(o, ["total", "total_price", "price", "amount"]),
    created_at: pick(o, ["created_at", "createdAt", "date"]),
  };
}

export default async function handler(req, res) {
  const session = await requireAdmin(req, res);
  if (!session) return;

  const orderId = req.query.order_id;
  try {
    if (!orderId) {
      const data = await getOrders({ limit: 30 });
      return res.status(200).json({ success: true, orders: data.orders || data });
    }

    const { data: ord } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, quantity, status, failure_reason, items, digitrust_order_id, created_at, updated_at, products(title)")
      .eq("id", orderId)
      .maybeSingle();
    if (!ord) return res.status(404).json({ success: false, error: "order_not_found" });

    const ours = {
      order_number: ord.order_number || String(ord.id).slice(0, 8).toUpperCase(),
      product: ord.products?.title || null,
      quantity: Number(ord.quantity) || 1,
      status: ord.status,
      items_saved: Array.isArray(ord.items) ? ord.items.length : 0,
      reason: ord.failure_reason || null,
      digitrust_order_id: ord.digitrust_order_id || null,
    };

    let match = null;
    let how = null;
    if (ord.digitrust_order_id) {
      try {
        const one = await getOrder(ord.digitrust_order_id);
        match = summarize(one.order || one);
        how = "by order id";
      } catch {}
    }
    let candidates = [];
    if (!match) {
      const data = await getOrders({ limit: 50 });
      const list = (data.orders || data || []).map(summarize);
      const at = new Date(ord.updated_at || ord.created_at).getTime();
      candidates = list.filter((o) => {
        const t = o.created_at ? new Date(o.created_at).getTime() : NaN;
        return Number.isFinite(t) && Math.abs(t - at) <= 20 * 60 * 1000;
      });
      // prefer same quantity, then closest in time
      const sameQty = candidates.filter((o) => !o.quantity || o.quantity === ours.quantity);
      if (sameQty.length === 1) {
        match = sameQty[0];
        how = "by time and quantity";
      }
    }

    let verdict;
    if (match) {
      const got = match.items;
      const done = /deliver|complete|success|done/i.test(match.status);
      if (done && got === ours.quantity) {
        verdict = { level: "ok", text: `Delivered on DigiTrust: ${got}/${ours.quantity} item(s). It was really purchased, so you can use "Mark delivered" after copying the items from DigiTrust.` };
      } else if (got !== null && got !== ours.quantity) {
        verdict = { level: "warn", text: `DigiTrust shows ${got} item(s) but the customer bought ${ours.quantity}. Ask DigiTrust support about the difference before refunding or delivering.` };
      } else {
        verdict = { level: "warn", text: `Found on DigiTrust with status "${match.status}". Check the status there before you decide.` };
      }
    } else if (candidates.length > 1) {
      verdict = { level: "warn", text: "More than one DigiTrust order near that time. Compare the list below with this order." };
    } else {
      verdict = { level: "bad", text: "No matching order in DigiTrust's last 50 orders around that time. It was most likely NOT purchased, so refunding is probably safe. Check DigiTrust's own panel once to be sure." };
    }

    return res.status(200).json({ success: true, ours, match, how, nearby: candidates.slice(0, 5), verdict });
  } catch (e) {
    return res.status(502).json({ success: false, error: e.message });
  }
}
