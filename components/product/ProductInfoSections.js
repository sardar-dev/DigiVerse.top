import Link from "next/link";

// Server-rendered facts, price table, buying steps and keyword sections.
export default function ProductInfoSections({ content, guideHref, more = [], t }) {
  const { facts, priceHead, priceRows, steps, kwBlocks, warrantyText } = content;
  return (
    <section className="border-t border-border pt-10 space-y-10" aria-label={t("Product details")}>
      <div>
        <h2 className="text-xl font-bold text-ink">{t("Product facts")}</h2>
        <dl className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2">
          {facts.map(([k, v], i) => (
            <div key={k} className={`bg-surface p-3.5 ${facts.length % 2 === 1 && i === facts.length - 1 ? "sm:col-span-2" : ""}`}>
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="mt-0.5 text-sm font-semibold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <h2 className="text-xl font-bold text-ink">{t("Price table")}</h2>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-bg text-left text-xs text-muted">
              <tr>{priceHead.map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {priceRows.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  {r.map((c, j) => <td key={j} className="px-4 py-2.5 text-ink" dir={j === 1 ? "ltr" : undefined}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="text-xl font-bold text-ink">{t("Warranty")}</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">{warrantyText}</p>
      </div>

      <div>
        <h2 className="text-xl font-bold text-ink">{t("How to buy with USDT")}</h2>
        <ol className="mt-4 list-decimal space-y-2 ps-5 text-sm leading-relaxed text-ink">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
        {guideHref && (
          <p className="mt-3 text-sm">
            <Link href={guideHref} className="font-semibold text-brand hover:underline">{t("Read the full buying guide")} →</Link>
          </p>
        )}
      </div>

      {kwBlocks.map((b) => (
        <div key={b.heading}>
          <h2 className="text-xl font-bold text-ink">{b.heading}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">{b.text}</p>
        </div>
      ))}

      {more.length > 0 && (
        <div>
          <h2 className="text-xl font-bold text-ink">{t("More from DigiVerse")}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {more.map((m) => (
              <li key={m.slug}>
                <Link href={`/product/${m.slug}`} className="inline-flex rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink hover:border-brand/40 hover:text-brand">
                  {m.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
