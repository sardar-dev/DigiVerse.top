import { supabaseAdmin } from "../../../lib/supabaseAdmin";
import { requireAdmin } from "../../../lib/requireAdmin";
import { splitBoxes, MAX_BOX_LENGTH, MAX_BOXES_PER_SAVE, MAX_SHARED_LENGTH, SHARED_STOCK } from "../../../lib/stockBoxes";
import { slugifyProduct } from "../../../lib/productSlug";

// "Same content for every order" mode: the text lives in a server-only table.
async function saveSharedText(productId, text) {
  const { error } = await supabaseAdmin
    .from("product_shared_delivery")
    .upsert({ product_id: productId, content: text, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
const MIGRATION_053 = "Run supabase/migration_053_shared_delivery.sql in Supabase first.";
const MIGRATION_058 = "Run supabase/migration_058_shared_stock_limit.sql in Supabase first.";
const MIGRATION_054 = "Run supabase/migration_055_satu_buff.sql in the Supabase SQL Editor first to enable Ppure Store / Satu Digital API fulfillment.";

// Inserts delivery boxes for an auto-delivery product and recounts its
// stock. Returns how many were added.
async function addBoxes(productId, boxes) {
  if (boxes.length === 0) return 0;
  const { error } = await supabaseAdmin
    .from("product_stock_items")
    .insert(boxes.map((content) => ({ product_id: productId, content })));
  if (error) throw new Error(error.message);
  await supabaseAdmin.rpc("sync_auto_stock", { p_product_id: productId });
  return boxes.length;
}

// Manual products never call DigiTrust for anything (getProduct,
// purchase, stock/price sync) — they're entirely admin-managed rows
// in our own `products` table, distinguished by provider='manual'.
// IDs are always negative (via next_manual_product_id()) so they can
// never collide with a real DigiTrust product id.
export default async function handler(req, res) {
  const session = await requireAdmin(req, res);
  if (!session) return;

  if (req.method === "GET") {
    // Reasonable limit — this is an admin tool, not a public listing.
    const { data, error } = await supabaseAdmin
      .from("products")
      .select("*")
      .eq("provider", "manual")
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ success: false, error: error.message });
    // Admin-only: attach the shared delivery text of "same for everyone" products.
    const sharedIds = data.filter((p) => p.delivery_mode === "shared").map((p) => p.id);
    if (sharedIds.length) {
      const { data: texts } = await supabaseAdmin
        .from("product_shared_delivery")
        .select("product_id, content")
        .in("product_id", sharedIds);
      const byId = new Map((texts || []).map((t) => [t.product_id, t.content]));
      data.forEach((p) => {
        if (p.delivery_mode === "shared") p.shared_delivery_text = byId.get(p.id) || "";
      });
    }
    return res.status(200).json({ success: true, products: data });
  }

  if (req.method === "POST") {
    const {
      id, // omit to create a new product; pass to update an existing one
      ids, // bulk action instead — see below
      title,
      description,
      short_description, // short tagline shown on the storefront card
      image_url, // pasted link to an already-hosted logo/image
      category, // free-text tag, used for storefront filter tabs
      featured, // pin to show first on the storefront
      low_stock_threshold, // per-product "low stock" cutoff; null = default (3)
      min_order_qty, // minimum quantity per order (null = 1)
      max_order_qty, // maximum quantity per order (null = unlimited)
      sell_price,
      cost_price,
      available_stock,
      requires_email,
      delivery, // estimated delivery time text, e.g. "Within 1-6 hours"
      selected, // active/inactive
      is_out_of_stock, // force out of stock while keeping product on storefront
      activation_field, // null | free-text label shown to customer at checkout
      activation_placeholder, // optional placeholder text inside the activation input
      tunvn_buff, // true = fulfil via Muse AI Boost API (TunVN or Ppure)
      buff_provider, // null | "tunvn" | "ppure" (needs migration 054 for "ppure")
      auto_delivery, // true = customers get stored text "boxes" instantly after payment
      delivery_badge, // "auto" | "manual" | null
      new_boxes, // pasted box text to add in the same save (auto-delivery products)
      box_split, // "separator" (--- lines) | "line" (one box per line)
      delivery_mode, // "unique" (a box per order) | "shared" (same text for every order)
      shared_delivery_text, // the text every buyer gets when delivery_mode is "shared"
      shared_unlimited, // shared products only: false = keep a real stock number (migration 058)
      sell_price_delta_percent, // bulk-only: e.g. 5 for +5%
      slug,
      warranty,
    } = req.body || {};

    if (Array.isArray(ids) && ids.length > 0) {
      // Bulk actions, scoped to manual products only (provider filter
      // below) so this can never accidentally touch a DigiTrust row.
      if (typeof selected === "boolean") {
        const { error } = await supabaseAdmin
          .from("products")
          .update({ selected, updated_at: new Date().toISOString() })
          .in("id", ids)
          .eq("provider", "manual");
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true, updated: ids.length });
      }
      if (typeof is_out_of_stock === "boolean") {
        const { error } = await supabaseAdmin
          .from("products")
          .update({ is_out_of_stock, updated_at: new Date().toISOString() })
          .in("id", ids)
          .eq("provider", "manual");
        if (error) return res.status(500).json({ success: false, error: error.message });
        return res.status(200).json({ success: true, updated: ids.length });
      }
      if (sell_price_delta_percent !== undefined) {
        const pct = Number(sell_price_delta_percent);
        if (!Number.isFinite(pct) || pct <= -100) {
          return res.status(400).json({ success: false, error: "invalid_percent" });
        }
        const { data: rows, error: readErr } = await supabaseAdmin
          .from("products")
          .select("id, sell_price")
          .in("id", ids)
          .eq("provider", "manual");
        if (readErr) return res.status(500).json({ success: false, error: readErr.message });

        for (const r of rows) {
          const newPrice = Math.max(0.01, Math.round(Number(r.sell_price) * (1 + pct / 100) * 100) / 100);
          const { error } = await supabaseAdmin
            .from("products")
            .update({ sell_price: newPrice, updated_at: new Date().toISOString() })
            .eq("id", r.id)
            .eq("provider", "manual");
          if (error) return res.status(500).json({ success: false, error: error.message });
        }
        return res.status(200).json({ success: true, updated: rows.length });
      }
      return res.status(400).json({ success: false, error: "no_bulk_action_specified" });
    }

    const normalizedBuffProvider =
      buff_provider === undefined
        ? undefined
        : buff_provider === null || buff_provider === ""
        ? null
        : ["tunvn", "ppure", "satu"].includes(buff_provider)
        ? buff_provider
        : "__invalid__";
    if (normalizedBuffProvider === "__invalid__") {
      return res.status(400).json({ success: false, error: "invalid_buff_provider" });
    }
    const effectiveTunvnBuff =
      normalizedBuffProvider !== undefined ? Boolean(normalizedBuffProvider) : Boolean(tunvn_buff);

    const boxesToAdd = splitBoxes(new_boxes, box_split === "line" ? "line" : "separator");
    if (boxesToAdd.length > MAX_BOXES_PER_SAVE) {
      return res.status(400).json({ success: false, error: "too_many_boxes" });
    }
    if (boxesToAdd.some((b) => b.length > MAX_BOX_LENGTH)) {
      return res.status(400).json({ success: false, error: "box_too_long" });
    }

    const sharedText = typeof shared_delivery_text === "string" ? shared_delivery_text.trim() : undefined;
    if (delivery_mode !== undefined && delivery_mode !== "unique" && delivery_mode !== "shared") {
      return res.status(400).json({ success: false, error: "invalid_delivery_mode" });
    }
    if (sharedText && sharedText.length > MAX_SHARED_LENGTH) {
      return res.status(400).json({ success: false, error: "shared_text_too_long" });
    }

    // activation_field is now a free-text label (e.g. "Your Game ID")
    // — no whitelist needed, just length cap.
    if (activation_field !== undefined && activation_field !== null && activation_field !== "") {
      if (typeof activation_field !== "string" || activation_field.trim().length > 80) {
        return res.status(400).json({ success: false, error: "invalid_activation_field" });
      }
    }
    const normalizedActivation = (activation_field && activation_field.trim()) ? activation_field.trim() : null;
    const normalizedPlaceholder = (activation_placeholder && String(activation_placeholder).trim())
      ? String(activation_placeholder).trim()
      : null;

    // Never trust a price/stock from the client without validating
    // it server-side — these become real charges and real inventory.
    if (id === undefined) {
      // ── Create ──
      if (!title || typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ success: false, error: "title_required" });
      }
      const sell = Number(sell_price);
      if (!Number.isFinite(sell) || sell <= 0) {
        return res.status(400).json({ success: false, error: "invalid_sell_price" });
      }
      const cost = cost_price === undefined ? 0 : Number(cost_price);
      if (!Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ success: false, error: "invalid_cost_price" });
      }
      // Auto-delivery products start with 0 stock; stock is then
      // always the number of unsold boxes.
      const isShared = auto_delivery === true && delivery_mode === "shared";
      if (isShared && !sharedText) {
        return res.status(400).json({ success: false, error: "shared_text_required" });
      }
      const sharedLimited = isShared && shared_unlimited === false;
      const stock = isShared
        ? sharedLimited
          ? Number(available_stock)
          : SHARED_STOCK
        : auto_delivery === true
          ? 0
          : Number(available_stock);
      if (!Number.isInteger(stock) || stock < 0) {
        return res.status(400).json({ success: false, error: "invalid_stock" });
      }

      const { data: newId, error: idErr } = await supabaseAdmin.rpc(
        "next_manual_product_id"
      );
      if (idErr) return res.status(500).json({ success: false, error: idErr.message });

      const cleanSlug = typeof slug === "string" && slug.trim()
        ? slug.trim().replace(/^\/?product\//i, "").toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-")
        : slugifyProduct({ title: title.trim() });

      const insertPayload = {
        id: newId,
        provider: "manual",
        slug: cleanSlug,
        title: title.trim(),
        description: description || null,
        warranty: warranty ? String(warranty).trim() : null,
        sell_price: sell,
        cost_price: cost,
        real_stock: stock,
        available_stock: stock,
        requires_email: Boolean(requires_email) || normalizedActivation === "email",
        delivery: delivery || (auto_delivery === true ? "Instant" : "Within 24 hours"),
        // Only sent when on, so normal products work before migration_012 / 034 / 054.
        ...(auto_delivery === true ? { auto_delivery: true } : {}),
        ...(isShared ? { delivery_mode: "shared" } : {}),
        ...(sharedLimited ? { shared_stock_limited: true } : {}),
        ...(effectiveTunvnBuff ? { tunvn_buff: true } : {}),
        ...(normalizedBuffProvider ? { buff_provider: normalizedBuffProvider } : {}),
        ...(delivery_badge ? { delivery_badge } : {}),
        selected: Boolean(selected),
        is_out_of_stock: Boolean(is_out_of_stock),
        activation_field: normalizedActivation,
        activation_placeholder: normalizedPlaceholder,
        short_description: short_description || null,
        image_url: image_url || null,
        category: category || null,
        featured: Boolean(featured),
        low_stock_threshold:
          low_stock_threshold === undefined || low_stock_threshold === null || low_stock_threshold === ""
            ? null
            : Math.max(0, Number(low_stock_threshold) || 0),
        min_order_qty:
          min_order_qty === undefined || min_order_qty === null || min_order_qty === ""
            ? null
            : Math.max(1, Math.floor(Number(min_order_qty))),
        max_order_qty:
          max_order_qty === undefined || max_order_qty === null || max_order_qty === ""
            ? null
            : Math.max(1, Math.floor(Number(max_order_qty))),
      };

      let { data: inserted, error: insertErr } = await supabaseAdmin
        .from("products")
        .insert(insertPayload)
        .select()
        .single();

      if (insertErr && /delivery_badge/i.test(insertErr.message)) {
        delete insertPayload.delivery_badge;
        ({ data: inserted, error: insertErr } = await supabaseAdmin
          .from("products")
          .insert(insertPayload)
          .select()
          .single());
      }
      if (insertErr && /buff_provider/i.test(insertErr.message)) {
        if (normalizedBuffProvider === "ppure" || normalizedBuffProvider === "satu") {
          return res.status(400).json({ success: false, error: MIGRATION_054 });
        }
        delete insertPayload.buff_provider;
        ({ data: inserted, error: insertErr } = await supabaseAdmin
          .from("products")
          .insert(insertPayload)
          .select()
          .single());
      }

      if (insertErr) {
        const msg = /shared_stock_limited/i.test(insertErr.message)
          ? MIGRATION_058
          : /delivery_mode/i.test(insertErr.message)
            ? MIGRATION_053
            : insertErr.message;
        return res.status(500).json({ success: false, error: msg });
      }

      let addedBoxes = 0;
      if (isShared) {
        try {
          await saveSharedText(inserted.id, sharedText);
        } catch (e) {
          return res.status(500).json({ success: false, error: `product_created_but_text_failed: ${e.message}` });
        }
      } else if (auto_delivery === true) {
        try {
          addedBoxes = await addBoxes(inserted.id, boxesToAdd);
        } catch (e) {
          return res.status(500).json({
            success: false,
            error: `product_created_but_boxes_failed: ${e.message}`,
          });
        }
      }
      return res.status(200).json({ success: true, product: inserted, added_boxes: addedBoxes });
    }

    // ── Update ──
    const { data: existing, error: existingErr } = await supabaseAdmin
      .from("products")
      .select("*")
      .eq("id", id)
      .eq("provider", "manual")
      .maybeSingle();
    if (existingErr) return res.status(500).json({ success: false, error: existingErr.message });
    if (!existing) return res.status(404).json({ success: false, error: "product_not_found" });

    const patch = { updated_at: new Date().toISOString() };
    if (title !== undefined) {
      if (!title.trim()) return res.status(400).json({ success: false, error: "title_required" });
      patch.title = title.trim();
    }
    if (description !== undefined) patch.description = description || null;
    if (sell_price !== undefined) {
      const sell = Number(sell_price);
      if (!Number.isFinite(sell) || sell <= 0) {
        return res.status(400).json({ success: false, error: "invalid_sell_price" });
      }
      patch.sell_price = sell;
    }
    if (cost_price !== undefined) {
      const cost = Number(cost_price);
      if (!Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ success: false, error: "invalid_cost_price" });
      }
      patch.cost_price = cost;
    }
    const wasAuto = existing.auto_delivery === true;
    const nowAuto = typeof auto_delivery === "boolean" ? auto_delivery : wasAuto;
    if (typeof auto_delivery === "boolean" && auto_delivery !== wasAuto) {
      patch.auto_delivery = auto_delivery;
    }
    const wasShared = existing.delivery_mode === "shared";
    const nowShared = nowAuto && (delivery_mode !== undefined ? delivery_mode === "shared" : wasShared);
    const wasLimited = existing.shared_stock_limited === true;
    const nowLimited = nowShared && (shared_unlimited !== undefined ? shared_unlimited === false : wasLimited);
    if (nowShared) {
      if (!sharedText) {
        // Keep the saved text if the form did not send a new one.
        const { data: cur } = await supabaseAdmin
          .from("product_shared_delivery")
          .select("content")
          .eq("product_id", id)
          .maybeSingle();
        if (!cur?.content) return res.status(400).json({ success: false, error: "shared_text_required" });
      }
      if (nowLimited) {
        // Limited: a real number the admin sets; every paid order uses it up.
        const raw = available_stock;
        if (raw !== undefined && raw !== null && raw !== "") {
          const stock = Number(raw);
          if (!Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({ success: false, error: "invalid_stock" });
          }
          patch.available_stock = stock;
          patch.real_stock = stock;
        } else if (!wasLimited) {
          return res.status(400).json({ success: false, error: "invalid_stock" });
        }
      } else {
        // Unlimited stock: nothing to count and nothing to decrement.
        patch.available_stock = SHARED_STOCK;
        patch.real_stock = SHARED_STOCK;
      }
    }
    // Only written when it changes, so saving works before migration 058.
    if (nowLimited !== wasLimited) patch.shared_stock_limited = nowLimited;
    if (nowShared !== wasShared) patch.delivery_mode = nowShared ? "shared" : "unique";

    // While auto-delivery is on, stock is computed from the boxes.
    if (available_stock !== undefined && !nowAuto) {
      const stock = Number(available_stock);
      if (!Number.isInteger(stock) || stock < 0) {
        return res.status(400).json({ success: false, error: "invalid_stock" });
      }
      patch.available_stock = stock;
      patch.real_stock = stock;
    }
    if (normalizedBuffProvider !== undefined) {
      patch.buff_provider = normalizedBuffProvider;
      patch.tunvn_buff = Boolean(normalizedBuffProvider);
    } else if (typeof tunvn_buff === "boolean") {
      patch.tunvn_buff = tunvn_buff;
      if (!tunvn_buff) patch.buff_provider = null;
    }
    if (requires_email !== undefined) patch.requires_email = Boolean(requires_email);
    if (delivery !== undefined) patch.delivery = delivery;
    if (selected !== undefined) patch.selected = Boolean(selected);
    if (is_out_of_stock !== undefined) patch.is_out_of_stock = Boolean(is_out_of_stock);
    if (activation_field !== undefined) {
      patch.activation_field = normalizedActivation;
    }
    if (activation_placeholder !== undefined) {
      patch.activation_placeholder = normalizedPlaceholder;
    }
    if (short_description !== undefined) patch.short_description = short_description || null;
    if (typeof slug === "string") {
      const cleanSlug = slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "")
        .replace(/-+/g, "-");
      if (cleanSlug) patch.slug = cleanSlug;
    }
    if (warranty !== undefined) patch.warranty = warranty ? warranty.trim() : null;
    if (image_url !== undefined) patch.image_url = image_url || null;
    if (category !== undefined) patch.category = category || null;
    if (typeof featured === "boolean") patch.featured = featured;
    if (low_stock_threshold !== undefined) {
      patch.low_stock_threshold =
        low_stock_threshold === null || low_stock_threshold === ""
          ? null
          : Math.max(0, Number(low_stock_threshold) || 0);
    }
    if (min_order_qty !== undefined) {
      patch.min_order_qty =
        min_order_qty === null || min_order_qty === ""
          ? null
          : Math.max(1, Math.floor(Number(min_order_qty)));
    }
    if (max_order_qty !== undefined) {
      patch.max_order_qty =
        max_order_qty === null || max_order_qty === ""
          ? null
          : Math.max(1, Math.floor(Number(max_order_qty)));
    }

    if (delivery_badge !== undefined) patch.delivery_badge = delivery_badge || null;

    let { data: updated, error: updateErr } = await supabaseAdmin
      .from("products")
      .update(patch)
      .eq("id", id)
      .eq("provider", "manual")
      .select()
      .single();

    if (updateErr && /delivery_badge/i.test(updateErr.message)) {
      delete patch.delivery_badge;
      ({ data: updated, error: updateErr } = await supabaseAdmin
        .from("products")
        .update(patch)
        .eq("id", id)
        .eq("provider", "manual")
        .select()
        .single());
    }
    if (updateErr && /buff_provider/i.test(updateErr.message)) {
      if (normalizedBuffProvider === "ppure" || normalizedBuffProvider === "satu") {
        return res.status(400).json({ success: false, error: MIGRATION_054 });
      }
      delete patch.buff_provider;
      ({ data: updated, error: updateErr } = await supabaseAdmin
        .from("products")
        .update(patch)
        .eq("id", id)
        .eq("provider", "manual")
        .select()
        .single());
    }

    if (updateErr) {
      const msg = /shared_stock_limited/i.test(updateErr.message)
        ? MIGRATION_058
        : /delivery_mode/i.test(updateErr.message)
          ? MIGRATION_053
          : updateErr.message;
      return res.status(500).json({ success: false, error: msg });
    }
    let addedBoxes = 0;
    if (nowShared) {
      try {
        if (sharedText) await saveSharedText(id, sharedText);
      } catch (e) {
        const msg = /product_shared_delivery/i.test(e.message) ? MIGRATION_053 : e.message;
        return res.status(500).json({ success: false, error: `text_failed: ${msg}` });
      }
    } else if (nowAuto) {
      try {
        addedBoxes = await addBoxes(id, boxesToAdd);
        // Switched on (or back from "shared") without new boxes: stock = count of existing boxes.
        if ((!wasAuto || wasShared) && addedBoxes === 0) {
          await supabaseAdmin.rpc("sync_auto_stock", { p_product_id: id });
        }
      } catch (e) {
        return res.status(500).json({ success: false, error: `boxes_failed: ${e.message}` });
      }
    }
    return res.status(200).json({ success: true, product: updated, added_boxes: addedBoxes });
  }

  if (req.method === "DELETE") {
    // "Delete" always means archive (selected=false), never a real
    // row delete — existing orders reference this product id via a
    // foreign key, and a hard delete would break their order history.
    const { id } = req.body || {};
    if (!id) return res.status(400).json({ success: false, error: "id_required" });
    const { error } = await supabaseAdmin
      .from("products")
      .update({ selected: false, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("provider", "manual");
    if (error) return res.status(500).json({ success: false, error: error.message });
    return res.status(200).json({ success: true });
  }

  return res.status(405).json({ success: false, error: "method_not_allowed" });
}
