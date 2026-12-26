import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { requireAdmin } from "../../../lib/requireAdmin";

// Admin statistics. Only runs when the admin opens/refreshes the Stats
// tab (no polling, no cron). Order/wallet totals are added up inside the
// database (admin_order_stats, migration 021) so only a few numbers cross
// the wire. Without that migration it falls back to reading the rows.
const ORDER_ROW_CAP = 10000;
const RECENT_USERS = 25;
const round = (n) => Number(Number(n || 0).toFixed(2));
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);

// Combines Supabase Auth users (source of truth for signups) with public.profiles (balances)
// and auto-heals any users who don't yet have a public.profiles row.
async function getRecentUsers(limit = 25) {
  try {
    const [authListRes, profileListRes] = await Promise.all([
      supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: limit }),
      supabaseAdmin
        .from("profiles")
        .select("id, email, balance, created_at")
        .order("created_at", { ascending: false, nullsFirst: false })
        .limit(limit),
    ]);

    const authUsers = authListRes.data?.users || [];
    const profiles = profileListRes.data || [];

    const profileById = new Map();
    const profileByEmail = new Map();
    for (const p of profiles) {
      if (p.id) profileById.set(p.id, p);
      if (p.email) profileByEmail.set(p.email.toLowerCase(), p);
    }

    const seenEmails = new Set();
    const merged = [];

    // 1. Process auth users first (Supabase Auth records all signups immediately)
    for (const u of authUsers) {
      const email = (u.email || "").toLowerCase();
      if (!email || seenEmails.has(email)) continue;
      seenEmails.add(email);

      const prof = profileById.get(u.id) || profileByEmail.get(email);
      const createdAt = u.created_at || prof?.created_at || new Date().toISOString();
      merged.push({
        id: u.id,
        email: u.email,
        balance: prof ? Number(prof.balance || 0) : 0,
        created_at: createdAt,
      });

      // Auto-heal missing profile in background
      if (!prof) {
        supabaseAdmin
          .from("profiles")
          .upsert(
            {
              id: u.id,
              email: u.email,
              username:
                u.user_metadata?.username ||
                (u.email ? u.email.split("@")[0] : `user_${u.id.slice(0, 5)}`),
              balance: 0,
              created_at: createdAt,
            },
            { onConflict: "id" }
          )
          .then(() => {})
          .catch(() => {});
      }
    }

    // 2. Add any profiles not in the auth.users response
    for (const p of profiles) {
      const email = (p.email || "").toLowerCase();
      if (!email || seenEmails.has(email)) continue;
      seenEmails.add(email);
      merged.push({
        id: p.id,
        email: p.email,
        balance: Number(p.balance || 0),
        created_at: p.created_at || new Date().toISOString(),
      });
    }

    // Sort descending by created_at so newest signups are strictly at the top
    merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return merged.slice(0, limit);
  } catch (e) {
    console.error("[getRecentUsers] error, falling back to profiles:", e.message);
    const { data: fallback } = await supabaseAdmin
      .from("profiles")
      .select("email, balance, created_at")
      .order("created_at", { ascending: false, nullsFirst: false })
      .limit(limit);
    return fallback || [];
  }
}

// Same totals as the SQL function, computed from rows (fallback path).
async function statsFromRows(since7, since30) {
  const queryOrders = (cols) =>
    supabaseAdmin.from("orders").select(cols).order("created_at", { ascending: false }).limit(ORDER_ROW_CAP);
  let ordersRes = await queryOrders(
    "status, total, quantity, paid_with, created_at, user_id, product_id, unit_cost, products(title, cost_price)"
  );
  if (ordersRes.error && /unit_cost/i.test(ordersRes.error.message)) {
    ordersRes = await queryOrders("status, total, quantity, paid_with, created_at, user_id, product_id, products(title, cost_price)");
  }
  const [topups, balances] = await Promise.all([
    supabaseAdmin.from("wallet_topups").select("amount, status").eq("status", "credited").limit(ORDER_ROW_CAP),
    supabaseAdmin.from("profiles").select("balance").gt("balance", 0).limit(ORDER_ROW_CAP),
  ]);

  const rows = ordersRes.data || [];
  const out = {
    total: rows.length, last7: 0, last30: 0, delivered: 0, buyers: 0,
    by_status: {}, by_method: {}, sales: 0, profit: 0, sales7: 0, profit7: 0, sales30: 0, profit30: 0,
    daily: [], top: [], topups: (topups.data || []).length,
    topup_total: (topups.data || []).reduce((s, t) => s + Number(t.amount || 0), 0),
    held: (balances.data || []).reduce((s, b) => s + Number(b.balance || 0), 0),
    truncated: rows.length >= ORDER_ROW_CAP,
  };
  const buyers = new Set();
  const daily = new Map();
  const top = new Map();
  const cutoff14 = Date.now() - 14 * 86400000;
  for (const o of rows) {
    out.by_status[o.status] = (out.by_status[o.status] || 0) + 1;
    if (o.created_at >= since7) out.last7++;
    if (o.created_at >= since30) out.last30++;
    const delivered = o.status === "delivered";
    if (delivered) {
      const t = Number(o.total) || 0;
      const gain = t - Number(o.unit_cost ?? o.products?.cost_price ?? 0) * (o.quantity || 0);
      out.delivered++;
      out.sales += t;
      out.profit += gain;
      if (o.created_at >= since7) { out.sales7 += t; out.profit7 += gain; }
      if (o.created_at >= since30) { out.sales30 += t; out.profit30 += gain; }
      buyers.add(o.user_id);
      const m = o.paid_with || "onchain";
      out.by_method[m] = (out.by_method[m] || 0) + 1;
      const cur = top.get(o.product_id) || { title: o.products?.title || `#${o.product_id}`, units: 0, revenue: 0, profit: 0 };
      cur.units += o.quantity;
      cur.revenue += t;
      cur.profit += gain;
      top.set(o.product_id, cur);
    }
    if (new Date(o.created_at).getTime() >= cutoff14) {
      const k = dayKey(o.created_at);
      const d = daily.get(k) || { date: k, orders: 0, revenue: 0 };
      d.orders++;
      if (delivered) d.revenue += Number(o.total) || 0;
      daily.set(k, d);
    }
  }
  out.buyers = buyers.size;
  out.daily = Array.from(daily.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
  out.top = Array.from(top.values()).sort((a, b) => b.units - a.units).slice(0, 8);
  return out;
}

// Income per month for the last N calendar months (UTC), oldest first, with
// empty months filled in as zeros. Uses admin_monthly_stats (migration 059);
// without it, adds up delivered orders from the last N months in code.
async function getMonthly(months = 12) {
  const now = new Date();
  const keys = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const byMonth = new Map(keys.map((k) => [k, { month: k, orders: 0, sales: 0, profit: 0 }]));

  const rpc = await supabaseAdmin.rpc("admin_monthly_stats", { p_months: months });
  if (!rpc.error && Array.isArray(rpc.data)) {
    for (const r of rpc.data) {
      const m = byMonth.get(r.month);
      if (m) {
        m.orders = Number(r.orders) || 0;
        m.sales = Number(r.sales) || 0;
        m.profit = Number(r.profit) || 0;
      }
    }
  } else {
    const from = `${keys[0]}-01T00:00:00Z`;
    const q = (cols) =>
      supabaseAdmin
        .from("orders")
        .select(cols)
        .eq("status", "delivered")
        .gte("created_at", from)
        .order("created_at", { ascending: false })
        .limit(ORDER_ROW_CAP);
    let res = await q("created_at, total, quantity, unit_cost, products(cost_price)");
    if (res.error && /unit_cost/i.test(res.error.message)) res = await q("created_at, total, quantity, products(cost_price)");
    for (const o of res.data || []) {
      const m = byMonth.get(String(o.created_at).slice(0, 7));
      if (!m) continue;
      const t = Number(o.total) || 0;
      m.orders++;
      m.sales += t;
      m.profit += t - Number(o.unit_cost ?? o.products?.cost_price ?? 0) * (o.quantity || 0);
    }
  }
  return keys.map((k) => {
    const m = byMonth.get(k);
    return { month: k, orders: m.orders, sales: round(m.sales), profit: round(m.profit) };
  });
}

// Computes top sellers for 24h, 7d, and 30d from a single lightweight query
// of delivered orders in the last 30 days (zero SQL migration needed).
async function getTopRecent(since24h, since7, since30, limit = 10) {
  const q = (cols) =>
    supabaseAdmin
      .from("orders")
      .select(cols)
      .eq("status", "delivered")
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(ORDER_ROW_CAP);

  let res = await q("product_id, quantity, total, unit_cost, created_at, products(title, cost_price)");
  if (res.error && /unit_cost/i.test(res.error.message)) {
    res = await q("product_id, quantity, total, created_at, products(title, cost_price)");
  }

  const maps = {
    "24h": new Map(),
    "7d": new Map(),
    "30d": new Map(),
  };

  const add = (map, o, qty, rev, gain) => {
    const key = o.product_id ?? o.products?.title ?? "unknown";
    const cur = map.get(key) || {
      title: o.products?.title || `#${o.product_id}`,
      units: 0,
      revenue: 0,
      profit: 0,
    };
    cur.units += qty;
    cur.revenue += rev;
    cur.profit += gain;
    map.set(key, cur);
  };

  for (const o of res.data || []) {
    const qty = Number(o.quantity) || 0;
    const rev = Number(o.total) || 0;
    const cost = Number(o.unit_cost ?? o.products?.cost_price ?? 0) * qty;
    const gain = rev - cost;
    add(maps["30d"], o, qty, rev, gain);
    if (o.created_at >= since7) add(maps["7d"], o, qty, rev, gain);
    if (o.created_at >= since24h) add(maps["24h"], o, qty, rev, gain);
  }

  const toList = (map) =>
    Array.from(map.values())
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
      .slice(0, limit)
      .map((p) => ({
        title: p.title,
        units: p.units,
        revenue: round(p.revenue),
        profit: round(p.profit),
      }));

  return {
    "24h": toList(maps["24h"]),
    "7d": toList(maps["7d"]),
    "30d": toList(maps["30d"]),
  };
}

export default async function handler(req, res) {
  const session = await requireAdmin(req, res);
  if (!session) return;

  const since24h = new Date(Date.now() - 86400000).toISOString();
  const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const day24h = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const day7 = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const day30 = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const count = (table, apply) => {
    let q = supabaseAdmin.from(table).select("*", { count: "exact", head: true });
    if (apply) q = apply(q);
    return q;
  };

  const [users, users7, users30, productsAll, productsLive, productsManual, invoicesPending, adjustments, recentUsers, market, marketDailyRes, rpc, monthly, topRecent] =
    await Promise.all([
      count("profiles"),
      count("profiles", (q) => q.gte("created_at", since7)),
      count("profiles", (q) => q.gte("created_at", since30)),
      count("products"),
      count("products", (q) => q.eq("selected", true).gt("available_stock", 0)),
      count("products", (q) => q.eq("provider", "manual")),
      count("wallet_deposit_invoices", (q) => q.eq("status", "pending")),
      count("wallet_adjustments"),
      getRecentUsers(RECENT_USERS),
      // Supplier-side movers: biggest stock drops first (migration 020).
      supabaseAdmin
        .from("product_sources")
        .select("id, supplier, supplier_title, product_id, cost, stock, stock_drops, stock_ups, drops_since, products(title, selected, sell_price)")
        .gt("stock_drops", 0)
        .order("stock_drops", { ascending: false })
        .limit(15),
      // Daily supplier stock history (migration 060 — optional).
      supabaseAdmin
        .from("product_source_stock_daily")
        .select("source_id, day, drops, ups, product_sources(supplier, supplier_title, product_id, cost, stock, products(title, selected))")
        .gte("day", day30)
        .gt("drops", 0)
        .limit(1000),
      supabaseAdmin.rpc("admin_order_stats"),
      getMonthly(12).catch(() => []),
      getTopRecent(since24h, since7, since30, 10).catch(() => ({ "24h": [], "7d": [], "30d": [] })),
    ]);

  // Build period-filtered "Selling fast at your suppliers" lists (24h, 7d, 30d).
  const marketDailyReady = !marketDailyRes.error;
  const marketByPeriod = { "24h": [], "7d": [], "30d": [] };
  if (marketDailyReady) {
    const maps = { "24h": new Map(), "7d": new Map(), "30d": new Map() };
    const addMove = (map, row) => {
      const ps = row.product_sources;
      if (!ps) return;
      const cur = map.get(row.source_id) || {
        title: ps.supplier_title || ps.products?.title || `#${ps.product_id}`,
        supplier: ps.supplier,
        cost: Number(ps.cost),
        stock: ps.stock,
        drops: 0,
        ups: 0,
        onStore: !!ps.products?.selected,
        inCatalog: !!ps.products,
      };
      cur.drops += Number(row.drops) || 0;
      cur.ups += Number(row.ups) || 0;
      map.set(row.source_id, cur);
    };
    for (const r of marketDailyRes.data || []) {
      addMove(maps["30d"], r);
      if (r.day >= day7) addMove(maps["7d"], r);
      if (r.day >= day24h) addMove(maps["24h"], r);
    }
    const sortTop = (map) =>
      Array.from(map.values())
        .sort((a, b) => b.drops - a.drops)
        .slice(0, 15);
    marketByPeriod["24h"] = sortTop(maps["24h"]);
    marketByPeriod["7d"] = sortTop(maps["7d"]);
    marketByPeriod["30d"] = sortTop(maps["30d"]);
  }

  const st = !rpc.error && rpc.data ? rpc.data : await statsFromRows(since7, since30);
  const delivered = Number(st.delivered) || 0;

  return res.status(200).json({
    success: true,
    generatedAt: new Date().toISOString(),
    truncated: Boolean(st.truncated),
    users: {
      total: users.count ?? 0,
      last7: users7.count ?? 0,
      last30: users30.count ?? 0,
      buyers: Number(st.buyers) || 0,
      recent: Array.isArray(recentUsers) ? recentUsers : (recentUsers?.data || []),
    },
    orders: {
      total: Number(st.total) || 0,
      last7: Number(st.last7) || 0,
      last30: Number(st.last30) || 0,
      delivered,
      byStatus: st.by_status || {},
      byMethod: { onchain: 0, wallet_balance: 0, ...(st.by_method || {}) },
      avgOrderValue: delivered ? round(Number(st.sales) / delivered) : 0,
      daily: (st.daily || []).map((d) => ({ date: d.date, orders: Number(d.orders), revenue: Number(d.revenue) })),
      monthly,
    },
    revenue: {
      total: round(st.sales),
      last7: round(st.sales7),
      last30: round(st.sales30),
      profit: round(st.profit),
      profit7: round(st.profit7),
      profit30: round(st.profit30),
    },
    products: {
      total: productsAll.count ?? 0,
      live: productsLive.count ?? 0,
      manual: productsManual.count ?? 0,
      top: (st.top || []).map((p) => ({
        title: p.title,
        units: Number(p.units),
        revenue: round(p.revenue),
        profit: round(p.profit),
      })),
      topByPeriod: {
        "24h": topRecent["24h"],
        "7d": topRecent["7d"],
        "30d": topRecent["30d"],
        all: (st.top || []).map((p) => ({
          title: p.title,
          units: Number(p.units),
          revenue: round(p.revenue),
          profit: round(p.profit),
        })),
      },
      // null = migration 020 not run yet.
      marketDailyReady,
      marketByPeriod: market.error
        ? null
        : {
            "24h": marketByPeriod["24h"],
            "7d": marketByPeriod["7d"],
            "30d": marketByPeriod["30d"],
            all: (market.data || []).map((m) => ({
              title: m.supplier_title || m.products?.title || `#${m.product_id}`,
              supplier: m.supplier,
              cost: Number(m.cost),
              stock: m.stock,
              drops: m.stock_drops,
              ups: m.stock_ups,
              since: m.drops_since,
              onStore: !!m.products?.selected,
              inCatalog: !!m.products,
            })),
          },
      market: market.error
        ? null
        : (market.data || []).map((m) => ({
            title: m.supplier_title || m.products?.title || `#${m.product_id}`,
            supplier: m.supplier,
            cost: Number(m.cost),
            stock: m.stock,
            drops: m.stock_drops,
            ups: m.stock_ups,
            since: m.drops_since,
            onStore: !!m.products?.selected,
            inCatalog: !!m.products,
          })),
    },
    wallet: {
      topups: Number(st.topups) || 0,
      topupTotal: round(st.topup_total),
      heldBalance: round(st.held),
      pendingInvoices: invoicesPending.count ?? 0,
      adjustments: adjustments.count ?? 0,
    },
  });
}
