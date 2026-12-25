import Link from "next/link";
import SEO from "../../components/SEO";
import SiteHeader from "../../components/layout/SiteHeader";
import SiteFooter from "../../components/layout/SiteFooter";
import PageContainer from "../../components/layout/PageContainer";
import { fetchStorefrontProducts } from "../../lib/storefrontProducts";
import { slugifyProduct } from "../../lib/productSlug";
import { collapseVariants, variantsFor } from "../../lib/productVariants";
import { buildProductContent, cleanProductTitle } from "../../lib/productSeoContent";
import { getDeliveredCount } from "../../lib/productStats";
import { SITE_URL } from "../../lib/siteConfig";

// "How to buy {product} with USDT" guide: price table, steps, warranty, FAQ.
export async function getServerSideProps({ params, res }) {
  const { slug } = params || {};
  let list = [];
  try {
    const { data, error } = await fetchStorefrontProducts();
    if (error) throw error;
    list = data || [];
  } catch {
    return { notFound: true };
  }
  const cards = collapseVariants(list).filter((p) => Number(p.id) !== -99 && p.category !== "Demo / Testing 🧪");
  const p = cards.find((x) => slugifyProduct(x) === slug);
  if (!p) {
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
    return { notFound: true };
  }
  const variants = variantsFor(list, p);
  const soldCount = await getDeliveredCount((variants?.options || [{ id: p.id }]).map((o) => o.id));
  const isForcedOut = Boolean(p.is_out_of_stock);
  const product = {
    id: String(p.id),
    title: p.title || "",
    price: Number(p.sell_price) || 0,
    availableStock: isForcedOut ? 0 : Number(p.available_stock || 0),
    inStock: !isForcedOut && (Number(p.available_stock || 0) > 0 || Boolean(p.topup)),
    provider: p.provider || "internal",
    warranty: p.warranty ? String(p.warranty).trim() : null,
    activationField: p.activation_field || null,
    maxOrderQty: p.max_order_qty || null,
    topup: Boolean(p.topup),
  };
  const content = buildProductContent(product, { variants, soldCount });
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=86400");
  return { props: { slug, product, content } };
}

export default function BuyGuide({ slug, product, content }) {
  const name = cleanProductTitle(product.title);
  const price = product.price.toFixed(2);
  const title = product.topup
    ? `Buy ${name} with USDT: from $${price} per 1B | How to Buy`
    : `How to Buy ${name} with USDT | $${price}`;
  const description = `${name} costs $${price}. Step-by-step guide to pay with USDT, USDC or Litecoin: price table, delivery, warranty and FAQ. ${content.deliveryText}.`.slice(0, 160);
  const url = `${SITE_URL}/guide/${slug}`;
  const productUrl = `${SITE_URL}/product/${slug}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "HowTo",
        name: `How to buy ${name} with USDT`,
        step: content.steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
      },
      {
        "@type": "FAQPage",
        mainEntity: content.faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
          { "@type": "ListItem", position: 2, name, item: productUrl },
          { "@type": "ListItem", position: 3, name: "How to buy", item: url },
        ],
      },
    ],
  };

  return (
    <div className="flex min-h-screen flex-col">
      <SEO title={title} description={description} path={`/guide/${slug}`} jsonLd={jsonLd} englishOnly fullTitleOverride={`${title} | DigiVerse`} />
      <SiteHeader />
      <main className="flex-1">
        <PageContainer className="space-y-8 py-10" width="max-w-3xl">
          <nav aria-label="Breadcrumb" className="text-xs text-muted">
            <Link href="/" className="hover:underline">Home</Link> /{" "}
            <Link href={`/product/${slug}`} className="hover:underline">{name}</Link>
          </nav>
          <header className="space-y-3">
            <h1 className="text-2xl font-bold leading-tight text-ink sm:text-4xl">How to buy {name} with USDT</h1>
            <p className="text-sm text-muted">
              {name} costs ${price}. Pay with USDT, USDC (Polygon, Base, BSC) or Litecoin, or from your DigiVerse wallet balance. No bank card needed.
            </p>
            {product.inStock ? (
              <Link href={`/product/${slug}`} className="inline-flex min-h-11 items-center rounded-lg bg-brand px-5 text-sm font-medium text-white hover:bg-brand/90">
                Buy {name} →
              </Link>
            ) : (
              <p className="inline-flex rounded-lg border border-danger/30 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger">Sold Out. See the product page for restock updates.</p>
            )}
          </header>

          <section>
            <h2 className="text-xl font-bold text-ink">Price table</h2>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-bg text-left text-xs text-muted">
                  <tr>{content.priceHead.map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {content.priceRows.map((r, i) => (
                    <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="px-4 py-2.5 text-ink">{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-bold text-ink">Steps</h2>
            <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink">
              {content.steps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </section>

          <section>
            <h2 className="text-xl font-bold text-ink">Delivery and warranty</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted"><b className="text-ink">Delivery:</b> {content.deliveryText}.</p>
            <p className="mt-2 text-sm leading-relaxed text-muted"><b className="text-ink">Warranty:</b> {content.warrantyText}</p>
          </section>

          {content.kwBlocks.map((b) => (
            <section key={b.heading}>
              <h2 className="text-xl font-bold text-ink">{b.heading}</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">{b.text}</p>
            </section>
          ))}

          <section>
            <h2 className="text-xl font-bold text-ink">FAQ</h2>
            <div className="mt-3 space-y-3">
              {content.faqs.map(([q, a]) => (
                <div key={q} className="rounded-2xl border border-border bg-surface p-4">
                  <h3 className="text-sm font-semibold text-ink">{q}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{a}</p>
                </div>
              ))}
            </div>
          </section>

          <p className="text-sm">
            <Link href={`/product/${slug}`} className="font-semibold text-brand hover:underline">Go to the {name} product page →</Link>
          </p>
        </PageContainer>
      </main>
      <SiteFooter />
    </div>
  );
}
