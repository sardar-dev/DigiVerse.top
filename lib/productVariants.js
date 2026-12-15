// Product "variants" (duration options such as 1 Month / 2 Months).
//
// Each option is still its own product row (own price, stock, supplier,
// orders). Only three optional columns link them: variant_group,
// variant_label, variant_order (migration 057). Products without a
// variant_group are untouched by everything in this file.
import { slugifyProduct } from "./productSlug";

const groupKey = (p) => (p?.variant_group ? String(p.variant_group).trim().toLowerCase() : "");
const inStock = (p) => !p.is_out_of_stock && Number(p.available_stock || 0) > 0;

function sortedOptions(list, key) {
  return list
    .filter((p) => groupKey(p) === key)
    .sort((a, b) => {
      const o = Number(a.variant_order || 0) - Number(b.variant_order || 0);
      if (o !== 0) return o;
      return Number(a.sell_price || 0) - Number(b.sell_price || 0);
    });
}

// The option a group is listed / canonicalised under: the first one in
// stock (by variant_order), else simply the first one.
function pickPrimary(options) {
  return options.find(inStock) || options[0];
}

// Homepage / sitemap / API list: one entry per group instead of one per option.
export function collapseVariants(list) {
  if (!Array.isArray(list)) return list;
  const seen = new Set();
  const out = [];
  for (const p of list) {
    const key = groupKey(p);
    if (!key) {
      out.push(p);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const options = sortedOptions(list, key);
    const primary = pickPrimary(options);
    out.push({
      ...primary,
      // keep the primary's real URL even though the card title becomes the group name
      slug: slugifyProduct(primary),
      title: String(primary.variant_group).trim(),
      variant_count: options.length,
    });
  }
  return out;
}

// Options for the selector on a product page. Returns null when the product
// has no group, or the group has only one option (nothing to choose).
export function variantsFor(list, product) {
  const key = groupKey(product);
  if (!key) return null;
  const options = sortedOptions(list, key);
  if (options.length < 2) return null;
  const primary = pickPrimary(options);
  return {
    group: String(product.variant_group).trim(),
    primarySlug: slugifyProduct(primary),
    options: options.map((p) => ({
      id: String(p.id),
      slug: slugifyProduct(p),
      label: String(p.variant_label || p.title || "").trim(),
      price: Number(p.sell_price) || 0,
      inStock: inStock(p) || Boolean(p.tunvn_buff || p.buff_provider),
      current: String(p.id) === String(product.id),
    })),
  };
}

export const sameVariantGroup = (a, b) => Boolean(groupKey(a)) && groupKey(a) === groupKey(b);
