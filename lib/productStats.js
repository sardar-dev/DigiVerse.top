import { supabaseAdmin } from "./supabaseAdmin";

// Real number of delivered orders for these product ids (never invented).
export async function getDeliveredCount(productIds) {
  try {
    const { count, error } = await supabaseAdmin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .in("product_id", productIds)
      .eq("status", "delivered");
    return error ? null : count || 0;
  } catch {
    return null;
  }
}
