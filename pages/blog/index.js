import Link from "next/link";
import SEO from "../../components/SEO";
import SiteHeader from "../../components/layout/SiteHeader";
import SiteFooter from "../../components/layout/SiteFooter";
import PageContainer from "../../components/layout/PageContainer";
import { getAllPosts } from "../../lib/blog";
import { useT, intlLocale } from "../../lib/i18n";

export async function getStaticProps() {
  const posts = getAllPosts().map(({ slug, path, title, description, date, readMinutes }) => ({
    slug, path, title, description, date, readMinutes,
  }));
  return { props: { posts } };
}

const fmt = (d, locale) =>
  d ? new Date(d).toLocaleDateString(intlLocale(locale), { year: "numeric", month: "long", day: "numeric" }) : "";

export default function BlogIndex({ posts }) {
  const { t, locale } = useT();
  return (
    <div className="flex min-h-screen flex-col bg-bg font-body text-ink">
      <SEO
        title={t("Blog")}
        fullTitleOverride="DigiVerse Blog: Muse AI Tokens, Digital Subscriptions Guides & Deals"
        description={t("Guides, comparisons and explainers about AI tools, Muse AI and digital subscriptions: honest, easy-to-read articles with prices, limits and tips.")}
        path="/blog"
      />
      <SiteHeader />
      <main className="flex-1">
        <PageContainer className="space-y-6 py-10" width="max-w-2xl">
          <header className="space-y-1">
            <h1 className="text-2xl font-semibold text-ink">{t("Blog")}</h1>
            <p className="text-sm text-muted">{t("Guides and comparisons on AI tools and digital subscriptions.")}</p>
          </header>
          {posts.length === 0 && <p className="text-sm text-muted">{t("No articles yet — check back soon.")}</p>}
          <ul className="space-y-4">
            {posts.map((p) => (
              <li key={p.slug} className="rounded-xl border border-border bg-surface p-5 shadow-card">
                <Link href={p.path} className="text-lg font-semibold text-ink hover:text-brand">
                  {p.title}
                </Link>
                <p className="mt-1 text-sm text-muted">{p.description}</p>
                <p className="mt-2 text-xs text-muted">
                  {fmt(p.date, locale)} · {t("{n} min read", { n: p.readMinutes })}
                </p>
              </li>
            ))}
          </ul>
        </PageContainer>
      </main>
      <SiteFooter />
    </div>
  );
}
