import Head from "next/head";
import { useRouter } from "next/router";
import { SITE_NAME, SITE_NAME_PLAIN, SITE_URL, SITE_DESCRIPTION } from "../lib/siteConfig";

const BRAND_NAME = SITE_NAME_PLAIN || "DigiVerse";

// One shared component so every page gets consistent, correct SEO
// tags optimized for WhatsApp, Telegram, Facebook, Twitter/X, Discord & Google.
export default function SEO({
  title,
  description,
  path = "",
  noindex = false,
  image,
  type = "website",
  cardType, // default: large card for the shared 1200x630 banner, compact card for custom (square product) images
  imageWidth,
  imageHeight,
  keywords,
  jsonLd,
  fullTitleOverride, // exact <title>, no brand suffix appended
  englishOnly = false, // English-only content: canonical + alternates point at the English URL
}) {
  const { locale = "en" } = useRouter();

  // Clean, high-CTR title without trailing raw emoji that break chat crawler decoders
  const fullTitle = fullTitleOverride
    ? fullTitleOverride
    : title
    ? `${title} | ${BRAND_NAME}`
    : `${BRAND_NAME} — Buy Digital Software Licenses & Muse AI Tokens`;

  const defaultKeywords =
    "digital software licenses, Muse AI tokens, buy Muse AI tokens, cheap license keys, Windows keys, office licenses, crypto software store, USDT digital goods, instant digital delivery, DigiVerse";
  const kw = keywords || defaultKeywords;

  const isNonEnglishLocale = locale && locale !== "en";
  const url = `${SITE_URL}${path}`;

  // Default to square branded preview image (600x600, ~29KB)
  // Perfectly optimized for WhatsApp (<300KB requirement), Telegram, Facebook, Twitter
  const isCustomImage = Boolean(image);
  const defaultImage = `${SITE_URL}/og-banner.jpg`; // 1200x630 banner, 171KB
  const img = isCustomImage
    ? (/^https?:\/\//.test(image) ? image : `${SITE_URL}${image}`)
    : defaultImage;

  const desc = description || SITE_DESCRIPTION;

  // Image metadata for WhatsApp and Facebook scraper
  const isJpg = isCustomImage ? /\.jpe?g($|\?)/i.test(img) : true;
  const isWebp = isCustomImage && /\.webp($|\?)/i.test(img);
  const mimeType = isJpg ? "image/jpeg" : isWebp ? "image/webp" : "image/png";
  const imgW = imageWidth || (isCustomImage ? 512 : 1200);
  const imgH = imageHeight || (isCustomImage ? 512 : 630);

  return (
    <Head>
      {/* Primary HTML & Search Meta Tags */}
      <title>{fullTitle}</title>
      <meta name="title" content={fullTitle} />
      <meta name="description" content={desc} />
      <meta name="keywords" content={kw} />
      <link rel="canonical" href={url} />

      {/* Canonical English-only alternate (prevents /ar and /ru duplicate indexing) */}
      <link rel="alternate" hrefLang="en" href={`${SITE_URL}${path}`} />
      <link rel="alternate" hrefLang="x-default" href={`${SITE_URL}${path}`} />

      {/* Search Engine Robots Directive */}
      {noindex ? (
        <meta name="robots" content="noindex, nofollow" />
      ) : isNonEnglishLocale ? (
        <meta name="robots" content="noindex, follow" />
      ) : (
        <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
      )}

      {/* Open Graph (Facebook, WhatsApp, LinkedIn, Discord, Telegram, Slack) */}
      <meta property="og:type" content={type} />
      <meta property="og:site_name" content={BRAND_NAME} />
      <meta name="application-name" content={BRAND_NAME} />
      <meta name="apple-mobile-web-app-title" content={BRAND_NAME} />
      <meta property="og:url" content={url} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={desc} />
      <meta property="og:locale" content={isNonEnglishLocale ? ({ ar: "ar_AR", ru: "ru_RU" }[locale] || "en_US") : "en_US"} />
      <meta property="og:image" content={img} />
      <meta property="og:image:secure_url" content={img} />
      <meta property="og:image:type" content={mimeType} />
      <meta property="og:image:width" content={String(imgW)} />
      <meta property="og:image:height" content={String(imgH)} />
      <meta property="og:image:alt" content={fullTitle} />

      {/* Twitter / X & Telegram Card (summary = clean compact card, NOT massive banner) */}
      <meta name="twitter:card" content={cardType || (isCustomImage ? "summary" : "summary_large_image")} />
      <meta name="twitter:url" content={url} />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={desc} />
      <meta name="twitter:image" content={img} />
      <meta name="twitter:image:alt" content={fullTitle} />

      {/* WhatsApp, Google & Schema Microdata Fallbacks */}
      <meta itemProp="name" content={fullTitle} />
      <meta itemProp="description" content={desc} />
      <meta itemProp="image" content={img} />
      <link rel="image_src" href={img} />

      {/* Browser Theme & Mobile App Manifest */}
      <meta name="theme-color" content="#3169F5" />
      <meta name="msapplication-TileColor" content="#3169F5" />
      <meta name="msapplication-TileImage" content={`${SITE_URL}/icon-192.png`} />

      {/* Google Search Console ownership verification */}
      <meta name="google-site-verification" content="sRurRBK_qxB1q-UqsaETPM22-DJDUgYvwrB04Sngv7g" />

      {/* Branded icons (transparent PNGs + multi-size ICO; 48px/96px/192px for Google Search) */}
      <link rel="icon" href="/favicon.ico" sizes="any" />
      <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />
      <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png" />
      <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
      <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
      <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
      <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
      <link rel="manifest" href="/manifest.webmanifest" />

      {/* AI & Answer Engine Context (AEO & GEO Optimization) */}
      <link rel="alternate" type="text/plain" href="/llms.txt" title="LLM Context" />
      {/* viewport meta lives in pages/_document.js — Next.js requires it
          there, not per-page, so it isn't duplicated here. */}

      {/* Structured Data (JSON-LD for Google Rich Results) */}
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd),
          }}
        />
      )}
    </Head>
  );
}
