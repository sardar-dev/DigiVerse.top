import { Resend } from "resend";
import { supabaseAdmin } from "./supabaseAdmin";

// Emails the customer when an order that was NOT delivered instantly (manual
// delivery, Muse boost status polling, admin confirmation) is finally
// delivered. The email never contains the delivered items (they can be
// logins or keys): it only links to My Orders, where the customer is signed in.
// Best-effort: any failure is swallowed so it can never break order handling.
const SITE = "https://digiverse.top";
let resend = null;

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function emailOrderDelivered(orderId) {
  try {
    if (!process.env.RESEND_API_KEY || !orderId) return;
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, order_number, user_id, email, product_id, status")
      .eq("id", orderId)
      .maybeSingle();
    // Guests have no My Orders page to open, so only signed-up customers get it.
    if (!order || order.status !== "delivered" || !order.user_id) return;

    const { data: prof } = await supabaseAdmin.from("profiles").select("email").eq("id", order.user_id).maybeSingle();
    const to = prof?.email || order.email;
    if (!to) return;

    let title = "";
    if (order.product_id) {
      const { data: p } = await supabaseAdmin.from("products").select("title").eq("id", order.product_id).maybeSingle();
      title = p?.title || "";
    }
    const num = order.order_number || String(order.id).slice(0, 8).toUpperCase();

    if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || "orders@resend.dev",
      to,
      subject: `Your DigiVerse order #${num} is delivered`,
      html:
        `<p>Good news! Your order${title ? ` <b>${esc(title)}</b>` : ""} (#${esc(num)}) has been delivered.</p>` +
        `<p><a href="${SITE}/account/orders">Open My Orders</a> to see your delivery details.</p>` +
        `<p>If something looks wrong, reply to this email or open a support ticket from your account.</p>` +
        `<p style="color:#888;font-size:12px">DigiVerse · digiverse.top</p>`,
    });
  } catch (e) {
    console.warn("[notifyCustomer] email failed:", e?.message);
  }
}
