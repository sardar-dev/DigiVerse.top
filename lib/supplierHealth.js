import { supabaseAdmin } from "./supabaseAdmin";
import { sendTelegramMessage } from "./telegram";

// Supplier health alert. When several orders hit an uncertain supplier result
// (timeouts, line-count mismatches) in a short window, tell the admin once on
// Telegram so they can check the supplier before more customers are affected.
//
// No new tables: it counts recent needs_reconciliation orders and remembers
// the last alert time in the existing app_meta key/value table.
const WINDOW_MIN = 30;
const THRESHOLD = 3;
const COOLDOWN_MIN = 60;
const META_KEY = "supplier_health_alert_at";

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function checkSupplierHealth() {
  try {
    const since = new Date(Date.now() - WINDOW_MIN * 60000).toISOString();
    const { data: rows, error } = await supabaseAdmin
      .from("orders")
      .select("id, failure_reason")
      .eq("status", "needs_reconciliation")
      .gte("updated_at", since)
      .limit(50);
    if (error || !rows || rows.length < THRESHOLD) return { alerted: false };

    const { data: meta } = await supabaseAdmin.from("app_meta").select("value").eq("key", META_KEY).maybeSingle();
    const last = Number(meta?.value || 0);
    if (last && Date.now() - last < COOLDOWN_MIN * 60000) return { alerted: false };

    // Claim the cooldown first so parallel requests send only one alert.
    await supabaseAdmin
      .from("app_meta")
      .upsert({ key: META_KEY, value: String(Date.now()), updated_at: new Date().toISOString() });

    const reasons = {};
    for (const r of rows) {
      const k = String(r.failure_reason || "unknown").split(":")[0].slice(0, 40);
      reasons[k] = (reasons[k] || 0) + 1;
    }
    const lines = Object.entries(reasons)
      .map(([k, n]) => `• ${esc(k)}: ${n}`)
      .join("\n");
    await sendTelegramMessage(
      `⚠️ <b>Supplier problem?</b>\n${rows.length} orders need review in the last ${WINDOW_MIN} min:\n${lines}\n\n` +
        `Check the supplier panel before retrying or refunding. These orders are held, not refunded.`
    );
    return { alerted: true };
  } catch (e) {
    console.warn("[supplierHealth] check failed:", e?.message);
    return { alerted: false };
  }
}
