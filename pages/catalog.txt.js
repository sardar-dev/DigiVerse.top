import { SITE_URL } from "../lib/siteConfig";
import { fetchStorefrontProducts } from "../lib/storefrontProducts";
import { slugifyProduct } from "../lib/productSlug";
import { collapseVariants, variantsFor } from "../lib/productVariants";
import { cleanProductTitle } from "../lib/productSeoContent";

// Live, plain-text product catalog for AI assistants and crawlers.
// Linked from /llms.txt. Only public, sanitized product data (no supplier info).
export async function getServerSideProps({ res }) {
  let lines = [];
  try {
    const { data, error } = await fetchStorefrontProducts();
    if (error) throw error;
    const list = data || [];
    const cards = collapseVariants(list).filter((p) => Number(p.id) !== -99 && p.category !== "Demo / Testing 🧪");
    lines = cards.map((p) => {
      const slug = slugifyProduct(p);
      const v = variantsFor(list, p);
      const inStock = !p.is_out_of_stock && (Number(p.available_stock || 0) > 0 || p.topup);
      const price = v
        ? v.options.map((o) => `${o.label}: $${o.price.toFixed(2)}${o.inStock ? "" : " (sold out)"}`).join("; ")
        : `$${Number(p.sell_price || 0).toFixed(2)}`;
      const delivery = p.topup ? "automatic, about 1-2 minutes" : p.provider === "manual" ? "manual, 1-6 hours" : "automatic after payment is confirmed";
      return [
        `## ${cleanProductTitle(p.title)}`,
        `- Category: ${String(p.category || "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "").trim() || "Digital products"}`,
        `- Price (USD): ${price}`,
        `- Availability: ${inStock ? "In stock" : "Sold out"}`,
        `- Delivery: ${delivery}`,
        p.warranty ? `- Warranty: ${String(p.warranty).trim()}` : null,
        `- Product page: ${SITE_URL}/product/${slug}`,
        `- How to buy with USDT: ${SITE_URL}/guide/${slug}`,
      ].filter(Boolean).join("\n");
    });
  } catch (err) {
    console.error("[catalog.txt]", err?.message);
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=86400");
  res.write(
    `# DigiVerse product catalog (live)\n\nDigiVerse (${SITE_URL}) sells digital products. Payment: USDT, USDC (Polygon, Base, BSC), Litecoin (LTC), or on-site wallet balance. No bank card is needed. Prices and stock change; the product page is the source of truth.\n\n${lines.join("\n\n") || "Catalog temporarily unavailable. See " + SITE_URL}\n`
  );
  res.end();
  return { props: {} };
}

export default function CatalogTxt() {
  return null;
}
