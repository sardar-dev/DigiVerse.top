import { extractInviteCode, isValidInviteCode } from "../../lib/inviteCode";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import SEO from "../../components/SEO";
import SiteHeader from "../../components/layout/SiteHeader";
import SiteFooter from "../../components/layout/SiteFooter";
import PageContainer from "../../components/layout/PageContainer";
import PaymentPanel from "../../components/PaymentPanel";
import DeliveredItems from "../../components/ui/DeliveredItems";
import Alert from "../../components/ui/Alert";
import { PrimaryButton, SecondaryButton } from "../../components/ui/Button";
import { FormInput } from "../../components/ui/FormInput";
import { fetchStorefrontProducts } from "../../lib/storefrontProducts";
import { slugifyProduct, extractProductId, getProductUrl, getProductInitial } from "../../lib/productSlug";
import { toProductCode, fromProductCode } from "../../lib/productLink";
import { SITE_URL } from "../../lib/siteConfig";
import { useT } from "../../lib/i18n";
import { formatWarranty } from "../../lib/formatWarranty";
import { getReferralSettings } from "../../lib/referralSettings";
import { supabase } from "../../lib/supabaseClient";
import * as fpixel from "../../lib/fpixel";
import { merchantOfferExtras } from "../../lib/merchantOffer";
import { collapseVariants, variantsFor, sameVariantGroup } from "../../lib/productVariants";
import { buildProductContent, h1For } from "../../lib/productSeoContent";
import { getDeliveredCount } from "../../lib/productStats";
import ProductInfoSections from "../../components/product/ProductInfoSections";

const RESERVED_PATHS = new Set([
  "api",
  "admin",
  "account",
  "auth",
  "login",
  "signup",
  "about",
  "terms",
  "privacy",
  "blog",
  "reset-password",
  "muse-ai-tokens",
  "product",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "llms.txt",
]);

export async function getServerSideProps({ params, req, res, locale = "en" }) {
  const { slug } = params || {};

  // Cheap early exits: no DB call for reserved names or file-like probes
  // (wp-login.php, .env, backup.zip ...). Cache the 404 briefly at the CDN.
  if (!slug || RESERVED_PATHS.has(slug) || /\.[a-z0-9]{2,5}$/i.test(slug)) {
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return { notFound: true };
  }

  const productId = extractProductId(slug);

  let products = [];
  try {
    const { data, error } = await fetchStorefrontProducts();
    if (error) throw error;
    products = data || [];
  } catch (err) {
    console.error("[pages/[slug]] Error fetching storefront products:", err?.message);
    return { notFound: true };
  }

  // Match by slug, generated slug, or product ID
  const product = products.find(
    (p) =>
      p.slug === slug ||
      slugifyProduct(p) === slug ||
      String(p.id) === String(productId)
  );

  if (!product) {
    // Unknown slug: let the CDN cache this 404 so repeated probes skip the DB.
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
    return { notFound: true };
  }

  const canonicalSlug = slugifyProduct(product);

  // If accessed via non-canonical slug (like legacy /slug-54 or direct id /25), 301 redirect cleanly
  if (slug !== canonicalSlug) {
    const prefix = locale && locale !== "en" ? `/${locale}` : "";
    const destination = `${prefix}/product/${canonicalSlug}`;
    if (res && !res.writableEnded && !req?.url?.includes("/_next/data/")) {
      res.writeHead(301, {
        Location: `${SITE_URL}${destination}`,
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      });
      res.end();
      return { props: {} };
    }
    return {
      redirect: {
        destination,
        permanent: true,
      },
    };
  }

  const variants = variantsFor(products, product);

  const related = collapseVariants(products)
    .filter((p) => String(p.id) !== String(product.id) && !sameVariantGroup(p, product))
    .filter((p) => (product.category ? p.category === product.category : true))
    .slice(0, 4);

  // Internal links to products outside this category (SEO + discovery).
  const more = collapseVariants(products)
    .filter((p) => String(p.id) !== String(product.id) && !sameVariantGroup(p, product))
    .filter((p) => Number(p.id) !== -99 && p.category !== "Demo / Testing 🧪")
    .filter((p) => !product.category || p.category !== product.category)
    .slice(0, 6)
    .map((p) => ({ slug: slugifyProduct(p), title: String(p.title || "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "").trim() }));

  const soldCount = await getDeliveredCount(
    (variants?.options || [{ id: product.id }]).map((o) => o.id)
  );

  const refSettings = await getReferralSettings().catch(() => null);
  const referralEnabled = refSettings?.referral_enabled !== false;

  res.setHeader(
    "Cache-Control",
    "public, s-maxage=300, stale-while-revalidate=86400"
  );

  const isForcedOut = Boolean(product.is_out_of_stock);

  return {
    props: {
      product: {
        id: String(product.id),
        code: toProductCode(product.id),
        slug: canonicalSlug,
        title: product.title || "",
        description: product.description || product.short_description || "",
        shortDescription: product.short_description || "",
        price: Number(product.sell_price) || 0,
        availableStock: isForcedOut ? 0 : Number(product.available_stock || 0),
        inStock: !isForcedOut && (Number(product.available_stock || 0) > 0 || Boolean(product.topup)),
        isOutOfStock: isForcedOut,
        category: product.category || "Digital Software",
        imageUrl: product.image_url || null,
        provider: product.provider || "internal",
        delivery: product.delivery || null,
        deliveryBadge: product.delivery_badge || null,
        autoDelivery: Boolean(product.auto_delivery),
        warranty: product.warranty ? String(product.warranty).trim() : null,
        requiresEmail: Boolean(product.requires_email),
        activationField: product.activation_field || null,
        activationPlaceholder: product.activation_placeholder || null,
        minOrderQty: product.min_order_qty || 1,
        maxOrderQty: product.max_order_qty || null,
        topup: Boolean(product.topup),
      },
      related: related.map((p) => ({
        id: String(p.id),
        code: toProductCode(p.id),
        slug: slugifyProduct(p),
        title: p.title || "",
        price: Number(p.sell_price) || 0,
        imageUrl: p.image_url || null,
        category: p.category || null,
        inStock: !Boolean(p.is_out_of_stock) && (Number(p.available_stock || 0) > 0 || Boolean(p.topup)),
      })),
      canonicalSlug,
      variants,
      referralEnabled,
      soldCount,
      more,
    },
  };
}

export default function ProductLandingPage({ product, canonicalSlug: ownSlug, variants = null, related, referralEnabled, soldCount = null, more = [] }) {
  // All duration options of one product share a single canonical URL (the
  // default option), so search engines see one page, not one per duration.
  const canonicalSlug = variants?.primarySlug || ownSlug;
  const router = useRouter();
  const { t, locale } = useT();

  const [session, setSession] = useState(null);
  const [step, setStep] = useState("form"); // 'form' | 'summary' | 'order' | 'done'
  const [quantity, setQuantity] = useState("1");
  const [email, setEmail] = useState("");
  const [activationInfo, setActivationInfo] = useState("");
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [items, setItems] = useState(null);
  const [manual, setManual] = useState(false);
  const [creating, setCreating] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState(null);
  const [couponError, setCouponError] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [availableGiftsData, setAvailableGiftsData] = useState(null);
  const [giftsToRedeem, setGiftsToRedeem] = useState(0);
  const [buffState, setBuffState] = useState(null);
  const [ticker, setTicker] = useState("");

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (d.buy_modal_ticker) setTicker(d.buy_modal_ticker);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user?.email) {
        setEmail(data.session.user.email);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s?.user?.email) {
        setEmail(s.user.email);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Check gift box availability for Muse AI tokens
  useEffect(() => {
    let active = true;
    if (product.topup || String(product.id) === "-12") {
      fetch("/api/wallet/gifts/available")
        .then((r) => r.json())
        .then((d) => {
          if (!active) return;
          if (d?.eligible && d?.max_redeemable > 0) {
            setAvailableGiftsData(d);
            setGiftsToRedeem(1);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [product.id, product.topup]);

  // Track Muse AI token buff delivery status
  useEffect(() => {
    if (step !== "done" || !product?.topup || !order?.id) return;
    let stop = false;
    async function check() {
      try {
        const res = await fetch("/api/orders/buff-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ order_id: order.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (stop) return;
        if (data.state === "done" || data.status === "completed") {
          if (Array.isArray(data.items) && data.items.length > 0) setItems(data.items);
          setBuffState("done");
          return;
        }
        if (data.state === "manual") {
          setBuffState("idle");
          return;
        }
        if (data.state === "failed" || data.status === "failed") {
          setBuffState("failed");
          return;
        }
        setTimeout(check, 3000);
      } catch {
        if (!stop) setTimeout(check, 4000);
      }
    }
    setBuffState("polling");
    check();
    return () => {
      stop = true;
    };
  }, [step, product?.topup, order?.id]);

  const isDemo = String(product.id) === "-99" || product.category === "Demo / Testing 🧪";
  const isManual =
    product.deliveryBadge === "manual"
      ? true
      : product.deliveryBadge === "auto"
      ? false
      : product.provider === "manual" && !product.autoDelivery;

  const deliveryLabel = product.deliveryBadge
    ? product.deliveryBadge
    : isDemo
    ? "⚡ 0-Cost Test Order"
    : isManual
    ? product.delivery || t("Manual delivery within 1–6 hours")
    : t("Instant 0-second delivery");

  const cleanTitle = (product.title || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

  const cleanDeliveryLabel = String(deliveryLabel || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

  const content = buildProductContent(product, { variants, soldCount });

  const pageTitle =
    cleanTitle.length <= 30
      ? `Buy ${cleanTitle.replace(/^buy\s+/i, "")} with USDT – $${product.price.toFixed(2)} | DigiVerse`
      : `${cleanTitle} | DigiVerse`;

  const rawBodyText = String(product.shortDescription || product.description || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/[#*_`>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const pricePart = `Buy ${cleanTitle} for $${product.price.toFixed(2)} at DigiVerse.`;
  const stockPart = product.inStock ? ` ${cleanDeliveryLabel}.` : " Currently sold out, check back soon.";
  const payPart = " Pay with USDT, USDC & LTC.";
  const baseDesc = `${pricePart}${stockPart}${payPart}`;
  const remainingChars = 156 - baseDesc.length - 1;
  const excerpt =
    remainingChars >= 28 && rawBodyText.length > 0
      ? ` ${rawBodyText.length > remainingChars ? `${rawBodyText.slice(0, remainingChars - 1).trim()}…` : rawBodyText}`
      : "";
  const pageDescription = `${baseDesc}${excerpt}`.slice(0, 158);
  const schemaDescription = rawBodyText ? `${pricePart} ${rawBodyText}`.slice(0, 500) : pageDescription;

  const canonicalUrl = `${SITE_URL}/product/${canonicalSlug}`;

  // Structured Data: Schema.org Product, Offer, BreadcrumbList, FAQPage
  const productSchema = {
    "@type": "Product",
    name: cleanTitle,
    image: [product.imageUrl || `${SITE_URL}/og-preview.jpg`],
    description: schemaDescription,
    sku: `DV-${product.id}`,
    brand: {
      "@type": "Brand",
      name: "DigiVerse",
    },
    offers: {
      "@type": "Offer",
      url: canonicalUrl,
      priceCurrency: "USD",
      price: product.price.toFixed(2),
      availability: product.inStock
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "DigiVerse",
        url: `${SITE_URL}/`,
      },
      priceValidUntil: "2027-12-31",
      ...merchantOfferExtras(SITE_URL),
    },
  };

  const breadcrumbsSchema = {
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: `${SITE_URL}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: product.category || "Store",
        item: `${SITE_URL}/#catalog`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: cleanTitle,
        item: canonicalUrl,
      },
    ],
  };

  const faqList = [
    {
      "@type": "Question",
      name: `How do I receive ${cleanTitle} after payment?`,
      acceptedAnswer: {
        "@type": "Answer",
        text: isManual
          ? `This product is fulfilled manually by our support team within 1 to 6 hours. You will receive your access credentials or activation link directly in your DigiVerse account dashboard under My Orders.`
          : `Delivery is 100% automated and instant. As soon as your crypto transaction or wallet balance payment is confirmed, your license key or access code is claimed and displayed immediately on your screen and saved to My Orders.`,
      },
    },
    {
      "@type": "Question",
      name: "Which payment methods are accepted?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "We accept USDT and USDC across BNB Smart Chain (BEP20), Polygon PoS, and Base (Coinbase L2), as well as Litecoin (LTC), with zero processing fees. You can also pay instantly using your DigiVerse account wallet balance.",
      },
    },
    {
      "@type": "Question",
      name: "What is the warranty policy?",
      acceptedAnswer: {
        "@type": "Answer",
        text: `Warranty terms and duration vary by product and are clearly stated in each product's description. If you encounter any technical issue or key problem during the stated warranty period, our support team will replace it promptly or provide assistance through our 24/7 support desk.`,
      },
    },
  ];

  for (const [q, a] of content.faqs.filter((_, i) => i !== 2)) {
    faqList.push({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } });
  }

  if (referralEnabled) {
    faqList.push({
      "@type": "Question",
      name: "How does the free Referral Reward Box program work?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "When friends register through your personal referral link, you earn free gift boxes with 0-second instant unlock (zero lock delay). Each gift box redeems for 1 Billion Muse AI Tokens. Clicking “Claim Gift” on your referrals dashboard automatically applies your reward at checkout for an instant $0.00 total.",
      },
    });
  }

  const faqSchema = {
    "@type": "FAQPage",
    mainEntity: faqList,
  };

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [productSchema, breadcrumbsSchema, faqSchema],
  };

  const parsedQty = parseInt(quantity, 10) || 0;
  // Quantity limits set by the admin (min defaults to 1, max empty = no limit).
  const minQtyAllowed = Math.max(1, Number(product.minOrderQty) || 1);
  const maxQtyAllowed = Number(product.maxOrderQty) > 0 ? Number(product.maxOrderQty) : null;
  const qtyIsWhole = /^\d+$/.test(String(quantity).trim());
  const qtyRangeError =
    quantity === "" || parsedQty <= 0 || !qtyIsWhole
      ? ""
      : parsedQty < minQtyAllowed
      ? describeError(t, "qty_below_minimum", undefined, undefined, undefined, minQtyAllowed)
      : maxQtyAllowed !== null && parsedQty > maxQtyAllowed
      ? describeError(t, "qty_exceeds_maximum", undefined, undefined, maxQtyAllowed)
      : "";
  const maxRedeemableGifts = availableGiftsData?.max_redeemable || 0;
  const effectiveGifts = Math.min(giftsToRedeem, maxRedeemableGifts, parsedQty || 1);
  const unitPriceNum = Number(product.price) || 0;
  const currentTotalQty = Math.max(parsedQty, effectiveGifts);
  const giftDiscountAmount = effectiveGifts * unitPriceNum;
  const paidQty = Math.max(0, currentTotalQty - effectiveGifts);
  const subtotal = Number((paidQty * unitPriceNum).toFixed(2));
  const total = (coupon ? coupon.final : subtotal).toFixed(2);

  useEffect(() => {
    setCoupon(null);
    setCouponError("");
  }, [paidQty]);

  async function applyCoupon() {
    if (!couponInput.trim()) return;
    if (paidQty <= 0) {
      setCouponError(t("This order is already 100% free with your gift box."));
      return;
    }
    setCouponError("");
    setCouponBusy(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: couponInput.trim(),
          product_id: product.id,
          quantity: paidQty,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success || data.valid) {
        setCoupon(data);
      } else {
        setCoupon(null);
        setCouponError(describeError(t, data.error, undefined, data.min_order));
      }
    } catch {
      setCouponError(t("Couldn't check that code — try again."));
    } finally {
      setCouponBusy(false);
    }
  }

  function handleProceedToSummary(e) {
    e.preventDefault();
    setError("");

    if (parsedQty <= 0 || !qtyIsWhole) {
      setError(t("Please enter a valid quantity."));
      return;
    }
    // Min / max apply to every product, not only manual ones.
    if (qtyRangeError) {
      setError(qtyRangeError);
      return;
    }
    if (product.requiresEmail && !email.trim()) {
      setError(describeError(t, "email_required"));
      return;
    }
    if (product.requiresEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t("Please enter a valid email address."));
      return;
    }
    if (product.topup && !isValidInviteCode(extractInviteCode(activationInfo))) {
      setError(describeError(t, "invalid_invite_code"));
      return;
    }
    if (product.provider === "manual") {
      if (product.activationField && !activationInfo.trim()) {
        setError(describeError(t, "activation_info_required"));
        return;
      }
    }
    setStep("summary");
  }

  async function handleConfirmOrder() {
    setError("");
    setCreating(true);

    try {
      const res = await fetch("/api/orders/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.id,
          quantity: parsedQty,
          email: product.requiresEmail ? email : (session?.user?.email || null),
          activation_info: activationInfo,
          coupon_code: coupon ? coupon.code : undefined,
          gifts_to_redeem: effectiveGifts,
        }),
      });
      const data = await res.json();
      setCreating(false);

      if (!data.success) {
        const errMsg = data.message || describeError(t, data.error, data.available, data.min_order, data.max_qty);
        setError(errMsg);
        if (data.max_qty !== undefined && Number(data.max_qty) >= 0) {
          if (Number(data.max_qty) > 0) {
            setQuantity(String(data.max_qty));
          }
        }
        setCoupon(null);
        setStep("form");
        return;
      }

      setOrder(data.order);

      // Order fully paid (e.g. 100% gift box or auto-claim)
      if (data.order?.status && data.order.status !== "pending_payment") {
        fpixel.event("Purchase", {
          content_name: product.title,
          content_ids: [String(product.id)],
          content_type: "product",
          value: Number(data.order?.total) || 0,
          currency: "USD",
          num_items: parseInt(quantity, 10) || 1,
        });
        setItems(data.items || data.order.items || []);
        setManual(data.manual !== undefined ? data.manual : (data.order.manual || false));
        setStep("done");
        return;
      }

      fpixel.event("InitiateCheckout", {
        content_name: product.title,
        content_ids: [String(product.id)],
        content_type: "product",
        value: Number(data.order?.total) || 0,
        currency: "USD",
        num_items: parseInt(quantity, 10) || 1,
      });

      setStep("order");
    } catch {
      setCreating(false);
      setError(t("Failed to create order. Please try again."));
      setStep("form");
    }
  }

  const stepShortLabels = {
    form: t("Details"),
    summary: t("Review"),
    order: t("Payment"),
    done: t("Delivery"),
  };

  const stepLabels = {
    form: t("1. Details & Qty"),
    summary: t("2. Review Order"),
    order: t("3. Payment"),
    done: t("4. Delivery"),
  };

  return (
    <>
      <SEO
        fullTitleOverride={pageTitle}
        description={pageDescription}
        path={`/product/${canonicalSlug}`}
        type="product"
        noindex={isDemo}
        image={product.imageUrl || `${SITE_URL}/og-preview.jpg`}
        keywords={`${cleanTitle.toLowerCase()}, buy ${cleanTitle.toLowerCase()}, ${cleanTitle.toLowerCase()} crypto, ${cleanTitle.toLowerCase()} usdt, cheap license keys, digiverse`}
        jsonLd={jsonLd}
      />

      <div className="min-h-screen bg-bg text-ink flex flex-col">
        <SiteHeader />

        <main className="flex-1">
          <PageContainer>
            {/* Breadcrumb Navigation */}
            <nav
              aria-label="Breadcrumb"
              className="py-4 text-xs sm:text-sm text-muted flex items-center gap-1.5 flex-wrap"
            >
              <Link href="/" className="hover:text-brand transition-colors">
                {t("Home")}
              </Link>
              <span className="text-border" aria-hidden="true">/</span>
              <Link href="/#catalog" className="hover:text-brand transition-colors">
                {product.category || t("Store")}
              </Link>
              <span className="text-border" aria-hidden="true">/</span>
              <span className="text-ink font-medium truncate max-w-[260px] sm:max-w-none">
                {cleanTitle}
              </span>
            </nav>

            {/* Main Product Showcase Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pb-16 items-start">
              {/* Product Info & Specifications (Left Column) */}
              <div className="lg:col-span-7 flex flex-col justify-start">
                <div className="flex items-center gap-2 flex-wrap mb-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft/80 border border-brand/20 px-3 py-1 text-xs font-semibold text-brand backdrop-blur-xs shadow-2xs">
                    {product.category}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border shadow-2xs ${
                      isDemo
                        ? "bg-brand-soft text-brand border-brand-light/40"
                        : isManual
                        ? "bg-warning-soft text-warning border-warning/20"
                        : "bg-success-soft text-success border-success/20"
                    }`}
                  >
                    <span>{isManual ? "🕒" : "⚡"}</span>
                    <span>{String(deliveryLabel).replace(/^[⚡🕒\s]+/, "")}</span>
                  </span>
                  {product.inStock && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface border border-border/80 px-2.5 py-1 text-xs font-medium text-ink shadow-2xs">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
                      </span>
                      <span>{isDemo ? t("Unlimited Stock") : t("Verified Stock")}</span>
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-ink leading-tight">
                  {h1For(product)}
                </h1>

                {/* Visual Image / Letter Badge & Key Trust Highlights */}
                <div className="mt-6 relative overflow-hidden flex flex-col sm:flex-row items-start sm:items-center gap-5 p-5 rounded-2xl border border-border/80 bg-surface shadow-card hover:shadow-card-hover transition-all duration-300">
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-brand/40 to-transparent" />

                  {product.imageUrl ? (
                    <div className="group/img relative flex-shrink-0">
                      <img
                        src={product.imageUrl}
                        alt={`${cleanTitle} – buy with USDT`}
                        width={96}
                        height={96}
                        fetchPriority="high"
                        decoding="async"
                        className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl border border-border/80 object-cover bg-bg p-1.5 shadow-2xs transition-transform duration-300 group-hover/img:scale-105"
                      />
                    </div>
                  ) : (
                    <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-2xl bg-gradient-to-br from-brand-soft to-surface flex items-center justify-center text-3xl font-extrabold text-brand shadow-2xs border border-border/80 shrink-0">
                      {getProductInitial(product.title)}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 w-full sm:flex-1 text-xs">
                    <div className="rounded-xl border border-border/70 bg-bg/50 p-3 hover:border-brand/30 hover:bg-brand-soft/20 transition-all">
                      <span className="text-muted block text-[11px] font-medium flex items-center gap-1">
                        <span>⚡</span>
                        <span>{t("Fulfillment")}</span>
                      </span>
                      <span className="font-bold text-ink block mt-0.5 text-xs sm:text-sm">
                        {isManual
                          ? t("Manual (1–6 hrs)")
                          : product.topup
                          ? t("Auto Boost (1–2 min)")
                          : t("Instant (0-sec)")}
                      </span>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-bg/50 p-3 hover:border-brand/30 hover:bg-brand-soft/20 transition-all">
                      <span className="text-muted block text-[11px] font-medium flex items-center gap-1">
                        <span>🛡️</span>
                        <span>{t("Warranty")}</span>
                      </span>
                      <span className="font-bold text-ink block mt-0.5 text-xs sm:text-sm truncate">
                        {formatWarranty(product.warranty)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Description & Overview */}
                <div className="mt-8 space-y-4">
                  <div className="rounded-2xl border border-border/80 bg-surface p-5 sm:p-6 shadow-card hover:shadow-card-hover transition-all duration-300">
                    <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold text-ink mb-3.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-soft text-brand text-xs ring-1 ring-brand/10">
                        📋
                      </span>
                      <span>{t("Product Overview & Details")}</span>
                    </h2>
                    <div className="rounded-xl border border-border/60 bg-bg/40 p-4 text-xs sm:text-sm leading-relaxed text-ink/90 whitespace-pre-wrap">
                      {product.description || t("Genuine digital license with instant fulfillment and verified replacement guarantee.")}
                    </div>
                  </div>

                  {/* Specifications List */}
                  <div className="rounded-2xl border border-border/80 bg-surface p-5 sm:p-6 shadow-card space-y-3">
                    <h3 className="flex items-center gap-2 text-sm sm:text-base font-bold text-ink mb-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-soft text-brand text-xs ring-1 ring-brand/10">
                        ⚙️
                      </span>
                      <span>{t("Specifications & Guarantee")}</span>
                    </h3>
                    <div className="divide-y divide-border/60 text-xs sm:text-sm">
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-muted flex items-center gap-1.5">
                          <span>📁</span>
                          <span>{t("Product Category")}</span>
                        </span>
                        <span className="font-semibold text-ink">{product.category}</span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-muted flex items-center gap-1.5">
                          <span>⚡</span>
                          <span>{t("Fulfillment Mode")}</span>
                        </span>
                        <span className="font-semibold text-ink">{deliveryLabel}</span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-muted flex items-center gap-1.5">
                          <span>🛡️</span>
                          <span>{t("Warranty Policy")}</span>
                        </span>
                        <span className="font-semibold text-ink">{formatWarranty(product.warranty)}</span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-muted flex items-center gap-1.5">
                          <span>🔒</span>
                          <span>{t("Payment Security")}</span>
                        </span>
                        <span className="font-semibold text-success flex items-center gap-1">
                          <span>✓</span>
                          <span>{t("On-Chain EVM RPC Verified")}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Order & Checkout Section (Right Column) */}
              <div className="lg:col-span-5 lg:sticky lg:top-24">
                <div className="relative overflow-hidden rounded-3xl border border-border/90 bg-surface p-5 sm:p-7 shadow-[0_10px_35px_-5px_rgba(23,33,58,0.06)] ring-1 ring-border/50 space-y-5 transition-all">
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-brand/20 via-brand to-brand/20" />

                  {/* Step Progress Tracker */}
                  <div className="space-y-3 border-b border-border/70 pb-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs ${
                            step === "done" ? "bg-success" : "bg-brand"
                          }`}
                        >
                          {step === "form" ? "1" : step === "summary" ? "2" : step === "order" ? "3" : "✓"}
                        </span>
                        <span className="text-xs font-bold uppercase tracking-wider text-ink">
                          {stepLabels[step]}
                        </span>
                      </div>
                      {(step === "summary" || step === "order") && (
                        <button
                          type="button"
                          onClick={() => setStep("form")}
                          className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-brand hover:underline transition-colors cursor-pointer"
                        >
                          ← {t("Change details")}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {["form", "summary", "order", "done"].map((s, idx) => {
                        const curIdx = ["form", "summary", "order", "done"].indexOf(step);
                        const filled = idx <= curIdx;
                        return (
                          <div key={s} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                filled
                                  ? step === "done"
                                    ? "bg-success"
                                    : "bg-brand"
                                  : "bg-border"
                              }`}
                              aria-hidden="true"
                            />
                            <span
                              className={`block truncate text-center text-[10px] font-medium sm:text-[11px] ${
                                idx === curIdx ? "text-ink" : "text-muted"
                              }`}
                            >
                              {stepShortLabels[s]}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Scrolling ticker marquee — shown when admin has set announcement */}
                  {ticker && (
                    <div className="overflow-hidden rounded-xl border border-warning/30 bg-warning-soft/40 py-2 px-1 text-xs text-warning">
                      <div className="dv-ticker-track flex whitespace-nowrap font-medium">
                        <span className="inline-block px-4">📢 {ticker}</span>
                        <span className="inline-block px-4" aria-hidden="true">📢 {ticker}</span>
                        <span className="inline-block px-4" aria-hidden="true">📢 {ticker}</span>
                      </div>
                    </div>
                  )}

                  {/* ── CASE 1: OUT OF STOCK ── */}
                  {!product.inStock ? (
                    <div className="space-y-4 py-2">
                      <div className="rounded-2xl border border-danger/30 bg-danger/10 p-5 text-center space-y-2">
                        <span className="text-3xl block">⚠️</span>
                        <h3 className="font-bold text-base text-danger">{t("Currently Sold Out")}</h3>
                        <p className="text-xs text-muted leading-relaxed">
                          {t("This product is temporarily out of stock. We are restocking soon — please check back later or reach out to 24/7 support.")}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled
                        className="w-full rounded-xl bg-bg border border-border py-3.5 px-4 font-bold text-sm text-muted cursor-not-allowed opacity-60"
                      >
                        {t("Sold Out")}
                      </button>
                    </div>
                  ) : (
                    /* ── CASE 2: IN STOCK CHECKOUT FLOW ── */
                    <>
                      {/* STEP 1: QUANTITY & DETAILS */}
                      {step === "form" && (
                        <form onSubmit={handleProceedToSummary} noValidate className="space-y-4">
                          {/* Unit Price */}
                          <div className="flex items-baseline justify-between rounded-2xl border border-border/80 bg-gradient-to-br from-bg/90 via-surface to-brand-soft/20 p-4 shadow-2xs" dir="ltr">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-muted block mb-0.5">
                                {t("Unit Price")}
                              </span>
                              <div className="flex items-baseline gap-1.5">
                                <span className="font-mono text-3xl sm:text-4xl font-black text-ink">
                                  ${product.price.toFixed(2)}
                                </span>
                                <span className="text-xs font-bold text-muted uppercase">USDT / USDC</span>
                              </div>
                            </div>
                            <div className="text-end">
                              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success ring-1 ring-success/20">
                                <span>✓</span>
                                <span>{t("Zero Payment Fees")}</span>
                              </span>
                            </div>
                          </div>

                          {/* Free Gift Box auto-applied banner for Muse AI */}
                          {(product.topup || String(product.id) === "-12") && availableGiftsData?.max_redeemable > 0 && (
                            <div className="rounded-xl border border-success/40 bg-success-soft/30 px-3.5 py-2.5 text-xs text-success flex items-center justify-between font-medium">
                              <span>🎁 {t("1 Free Gift Box auto-applied ({n} available)", { n: availableGiftsData.max_redeemable })}</span>
                              <button
                                type="button"
                                onClick={() => setGiftsToRedeem(giftsToRedeem > 0 ? 0 : 1)}
                                className="underline font-bold text-[11px] cursor-pointer"
                              >
                                {giftsToRedeem > 0 ? t("Don't use") : t("Use box")}
                              </button>
                            </div>
                          )}

                          {/* Duration / option selector (products merged as options) */}
                          {variants && (
                            <div className="space-y-2">
                              <div className="text-xs font-bold text-ink">{t("Duration")}</div>
                              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("Duration")}>
                                {variants.options.map((v) => (
                                  <button
                                    key={v.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={v.current}
                                    disabled={creating}
                                    onClick={() => {
                                      if (!v.current) router.push(`/product/${v.slug}`, undefined, { scroll: false });
                                    }}
                                    className={`rounded-xl border px-3 py-2.5 text-start transition-all cursor-pointer ${
                                      v.current
                                        ? "border-brand bg-brand-soft ring-2 ring-brand/30"
                                        : "border-border bg-surface hover:border-brand/40"
                                    }`}
                                  >
                                    <div className="text-sm font-bold text-ink">{v.label}</div>
                                    <div className="text-xs text-muted" dir="ltr">
                                      ${v.price.toFixed(2)}
                                      {!v.inStock && <span className="ms-1.5 text-danger">· {t("Out of stock")}</span>}
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Quantity Selector */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <label className="font-bold text-ink">
                                {t("Quantity")}
                                {(product.minOrderQty > 1 || product.maxOrderQty) && (
                                  <span className="ml-1.5 font-normal text-muted" dir="ltr">
                                    ({product.minOrderQty || 1}–{product.maxOrderQty || "∞"})
                                  </span>
                                )}
                              </label>
                              {isDemo ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand border border-brand-light/40">
                                  <span className="h-1.5 w-1.5 rounded-full bg-brand animate-pulse"></span>
                                  <span>{t("Unlimited stock")}</span>
                                </span>
                              ) : product.availableStock > 0 && !product.topup && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-muted border border-border">
                                  <span className="h-1.5 w-1.5 rounded-full bg-success"></span>
                                  <span>{product.availableStock} {t("available")}</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setQuantity(String(Math.max(minQtyAllowed, (parseInt(quantity, 10) || minQtyAllowed) - 1)))}
                                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/90 bg-surface text-ink hover:bg-brand-soft hover:border-brand/40 font-bold text-xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                                aria-label="Decrease quantity"
                              >
                                –
                              </button>
                              <input
                                type="number"
                                min={product.minOrderQty || 1}
                                max={product.maxOrderQty || undefined}
                                value={quantity}
                                onChange={(e) => setQuantity(e.target.value)}
                                aria-invalid={Boolean(qtyRangeError)}
                                className={`h-11 flex-1 rounded-xl border bg-bg px-3 ${qtyRangeError ? "border-danger ring-2 ring-danger/20" : "border-border/90 focus:border-brand focus:ring-2 focus:ring-brand/20"}`
                                  + " text-center font-mono text-lg font-extrabold text-ink focus:outline-none transition-all shadow-inner"}
                              />
                              <button
                                type="button"
                                onClick={() => setQuantity(String(Math.min(maxQtyAllowed ?? Infinity, (parseInt(quantity, 10) || 0) + 1)))}
                                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/90 bg-surface text-ink hover:bg-brand-soft hover:border-brand/40 font-bold text-xl shadow-2xs active:scale-95 transition-all cursor-pointer"
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                            {qtyRangeError && (
                              <p role="alert" className="text-xs font-medium text-danger">
                                {qtyRangeError}
                              </p>
                            )}
                          </div>

                          {/* Customer Email — only shown if this product explicitly requires it */}
                          {product.requiresEmail && (
                            <FormInput
                              label={t("Your Email Address")}
                              type="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="you@example.com"
                              required
                              hint={t("Your order receipt and access keys will be sent here.")}
                            />
                          )}

                          {/* Activation Info (e.g. invite code, username) */}
                          {product.activationField && (
                            <FormInput
                              label={t(product.activationField)}
                              value={activationInfo}
                              onChange={(e) => setActivationInfo(e.target.value)}
                              placeholder={product.activationPlaceholder || t("Enter {field}", { field: product.activationField })}
                              required
                              hint={product.topup ? t("Enter your Muse AI invite code to receive tokens.") : undefined}
                            />
                          )}

                          {/* Coupon Code Accordion */}
                          <div className="space-y-1.5 pt-1">
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={couponInput}
                                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                                placeholder={t("Discount Code")}
                                className="min-h-[44px] flex-1 rounded-xl border border-border/80 bg-bg px-3 text-xs font-mono uppercase text-ink focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none transition-all"
                              />
                              {coupon ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCoupon(null);
                                    setCouponInput("");
                                  }}
                                  className="min-h-[44px] px-4 rounded-xl border border-danger/30 text-danger text-xs font-bold hover:bg-danger-soft transition-colors cursor-pointer"
                                >
                                  {t("Remove")}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={applyCoupon}
                                  disabled={couponBusy || !couponInput.trim()}
                                  className="min-h-[44px] px-4 rounded-xl bg-surface border border-border text-ink hover:border-brand-light hover:bg-brand-soft/40 text-xs font-bold transition-all disabled:opacity-50 cursor-pointer"
                                >
                                  {couponBusy ? t("Checking…") : t("Apply")}
                                </button>
                              )}
                            </div>
                            {coupon && (
                              <p className="text-xs text-success font-medium">
                                ✓ {t("Coupon applied: save ${n}", { n: (subtotal - coupon.final).toFixed(2) })}
                              </p>
                            )}
                            {couponError && <p className="text-xs text-danger">{couponError}</p>}
                          </div>

                          {/* Subtotal & Total Preview */}
                          <div className="rounded-2xl border border-border/80 bg-bg/50 p-4 space-y-2 text-xs">
                            <div className="flex justify-between text-muted">
                              <span>{t("Subtotal")}</span>
                              <span className="font-mono text-ink" dir="ltr">${(parsedQty * unitPriceNum).toFixed(2)}</span>
                            </div>
                            {giftDiscountAmount > 0 && (
                              <div className="flex justify-between text-success font-medium">
                                <span>🎁 {t("Gift Box Discount")}</span>
                                <span className="font-mono" dir="ltr">-${giftDiscountAmount.toFixed(2)}</span>
                              </div>
                            )}
                            {coupon && (
                              <div className="flex justify-between text-success font-medium">
                                <span>🏷️ {t("Coupon Discount")}</span>
                                <span className="font-mono" dir="ltr">-${(subtotal - coupon.final).toFixed(2)}</span>
                              </div>
                            )}
                            <div className="flex justify-between pt-2 border-t border-border/70 text-sm font-bold text-ink items-baseline">
                              <span>{t("Total Amount")}</span>
                              <div className="text-end" dir="ltr">
                                <span className="font-mono text-2xl font-black text-brand">${total}</span>
                                <span className="text-xs font-bold text-muted ms-1">USDT</span>
                              </div>
                            </div>
                          </div>

                          <Alert variant="error">{error}</Alert>

                          <button
                            type="submit"
                            disabled={Boolean(qtyRangeError)}
                            className="group relative flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3.5 text-sm font-bold text-white shadow-sm transition-all duration-150 hover:bg-brand-dark active:scale-[0.99] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span>{t("Continue to Review")}</span>
                            <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
                          </button>

                          {/* Buyer Trust Micro-Strip */}
                          <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[10px] text-muted font-medium">
                            <div className="rounded-lg bg-bg/60 border border-border/60 py-1.5 px-1">
                              <span className="block text-xs mb-0.5">⚡</span>
                              <span>
                                {isDemo
                                  ? t("Test Mode")
                                  : isManual
                                  ? t("Manual Dispatch")
                                  : product.topup
                                  ? t("Auto Boost")
                                  : t("Instant Stock")}
                              </span>
                            </div>
                            <div className="rounded-lg bg-bg/60 border border-border/60 py-1.5 px-1">
                              <span className="block text-xs mb-0.5">🛡️</span>
                              <span>{t("Warranty")}</span>
                            </div>
                            <div className="rounded-lg bg-bg/60 border border-border/60 py-1.5 px-1">
                              <span className="block text-xs mb-0.5">🔒</span>
                              <span>0% EVM Fee</span>
                            </div>
                          </div>
                        </form>
                      )}

                      {/* STEP 2: ORDER SUMMARY CONFIRM */}
                      {step === "summary" && (
                        <div className="space-y-4 text-sm">
                          <div className="rounded-2xl border border-border/80 divide-y divide-border/60 bg-bg/40 text-xs overflow-hidden">
                            <div className="p-3.5 flex justify-between items-center">
                              <span className="text-muted">{t("Product")}</span>
                              <span className="font-semibold text-ink text-end max-w-[220px] truncate">{product.title}</span>
                            </div>
                            <div className="p-3.5 flex justify-between items-center">
                              <span className="text-muted">{t("Quantity")}</span>
                              <span className="font-mono font-bold text-ink text-sm">{parsedQty}</span>
                            </div>
                            {product.requiresEmail && email && (
                              <div className="p-3.5 flex justify-between items-center">
                                <span className="text-muted">{t("Email")}</span>
                                <span className="font-mono text-ink truncate max-w-[200px]">{email}</span>
                              </div>
                            )}
                            {activationInfo && (
                              <div className="p-3.5 flex justify-between items-center">
                                <span className="text-muted">{product.activationField || t("Activation")}</span>
                                <span className="font-mono text-ink truncate max-w-[200px]">{activationInfo}</span>
                              </div>
                            )}
                            <div className="p-3.5 flex justify-between items-baseline text-sm font-bold bg-surface">
                              <span className="text-ink">{t("Total to Pay")}</span>
                              <div className="text-end">
                                <span className="font-mono text-xl font-black text-brand">${total}</span>
                                <span className="text-xs font-bold text-muted ms-1">USDT</span>
                              </div>
                            </div>
                          </div>

                          <Alert variant="error">{error}</Alert>

                          <div className="flex gap-3">
                            <SecondaryButton onClick={() => setStep("form")} className="flex-1 min-h-[44px] py-2.5 text-xs font-bold">
                              ← {t("Back")}
                            </SecondaryButton>
                            <button
                              type="button"
                              onClick={handleConfirmOrder}
                              disabled={creating}
                              className="group flex-1 min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-brand py-2.5 px-4 text-xs font-bold text-white shadow-sm hover:bg-brand-dark active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
                            >
                              <span>{creating ? t("Creating order…") : t("Confirm & Pay")}</span>
                              {!creating && <span className="group-hover:translate-x-0.5 transition-transform">→</span>}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* STEP 3: PAYMENT */}
                      {step === "order" && order && (
                        <PaymentPanel
                          order={order}
                          product={product}
                          onBack={() => setStep("form")}
                          onDone={(result) => {
                            setOrder((prev) => (prev ? { ...prev, status: "paid" } : prev));
                            fpixel.event("Purchase", {
                              content_name: product.title,
                              content_ids: [String(order.product_id)],
                              content_type: "product",
                              value: Number(order.total) || 0,
                              currency: "USD",
                              num_items: Number(order.quantity) || 1,
                            });
                            setItems(result.items);
                            setManual(result.manual);
                            setStep("done");
                          }}
                        />
                      )}

                      {/* STEP 4: DELIVERY */}
                      {step === "done" && (
                        <div className="space-y-4 text-sm">
                          {/* Confirmation Receipt Header */}
                          <div className="rounded-2xl border border-success/30 bg-gradient-to-br from-success-soft/70 via-surface to-surface p-5 text-center shadow-2xs space-y-2.5">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success text-xl font-bold text-white shadow-sm">
                              ✓
                            </div>
                            <div>
                              <h3 className="font-extrabold text-lg text-ink">{t("Payment Confirmed!")}</h3>
                              <p className="mt-1 text-xs font-mono text-muted" dir="ltr">
                                {t("Order #{n}", {
                                  n: order?.order_number || String(order?.id || "").slice(0, 8).toUpperCase(),
                                })}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs" dir="ltr">
                              <span className="rounded-full border border-border bg-bg px-2.5 py-1 font-mono font-semibold text-ink">
                                {currentTotalQty}× {product.topup ? "1B" : t("Unit(s)")}
                              </span>
                              <span className="rounded-full border border-success/30 bg-success-soft px-2.5 py-1 font-mono font-bold text-success">
                                {Number(total) > 0 ? `$${total} USDT` : `🎁 ${t("Free Gift Box")}`}
                              </span>
                            </div>
                          </div>

                          {/* Target Invite Code / Activation Info Summary */}
                          {activationInfo && (
                            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-bg/70 px-3.5 py-2.5 text-xs">
                              <span className="font-medium text-muted">
                                {product.activationField ? t(product.activationField) : t("Invite Code")}
                              </span>
                              <span className="font-mono font-bold text-ink truncate max-w-[60%]" dir="ltr">
                                {activationInfo}
                              </span>
                            </div>
                          )}

                          {/* Muse AI Boost Delivery Status */}
                          {product.topup && buffState === "done" && (
                            <div className="rounded-2xl border border-success/30 bg-success-soft p-4 space-y-1">
                              <div className="flex items-center gap-2 font-bold text-success">
                                <span>🎉</span>
                                <span>{t("Tokens delivered successfully!")}</span>
                              </div>
                              <p className="text-xs text-ink/80 leading-relaxed">
                                {t("The Muse AI tokens have been credited to your invite code.")}
                              </p>
                            </div>
                          )}

                          {product.topup && buffState === "polling" && (
                            <div className="rounded-2xl border border-brand-light/50 bg-brand-soft p-4 space-y-2">
                              <div className="flex items-center gap-2.5 font-semibold text-ink">
                                <span className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand border-t-transparent" />
                                <span>{t("Processing token delivery to your invite code…")}</span>
                              </div>
                              <p className="text-xs text-muted leading-relaxed">
                                {t("Your tokens are being credited automatically. Delivery usually finishes within 1–2 minutes and updates right here and in My Orders.")}
                              </p>
                            </div>
                          )}

                          {product.topup && buffState === "failed" && (
                            <Alert variant="warning">
                              {t("Automated delivery requires quick verification. Please track status in My Orders or contact support.")}
                            </Alert>
                          )}

                          {/* Digital Stock Key Display */}
                          {items && items.length > 0 && (
                            <div className="space-y-2">
                              <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                                {t("Your Delivered Items")}
                              </h4>
                              <DeliveredItems items={items} />
                            </div>
                          )}

                          {/* Manual Delivery Notice (shown when queued manually, not while live API is delivering) */}
                          {manual && buffState !== "polling" && buffState !== "done" && (
                            <Alert variant="info">
                              {t("This order requires manual dispatch. Our support team is fulfilling it within 1–6 hours. You can track updates in your Orders tab.")}
                            </Alert>
                          )}

                          <div className="pt-1 flex flex-col gap-2.5">
                            <Link
                              href="/account/orders"
                              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark active:scale-[0.99]"
                            >
                              <span>{t("View in My Orders")}</span>
                              <span aria-hidden="true">→</span>
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                setStep("form");
                                setOrder(null);
                                setItems(null);
                                setBuffState("idle");
                                setQuantity("1");
                              }}
                              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-brand-soft/50 hover:border-brand-light active:scale-[0.99] cursor-pointer"
                            >
                              {t("Place Another Order")}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-14">
              <ProductInfoSections content={content} guideHref={`/guide/${canonicalSlug}`} more={more} t={t} />
            </div>

            {/* Product FAQ Section (Placed directly after details & quantity / checkout section) */}
            <section className="mt-14 pt-10 border-t border-border">
              <div className="max-w-3xl mb-6">
                <h3 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
                  {t("Frequently Asked Questions")}
                </h3>
                <p className="text-xs sm:text-sm text-muted mt-1">
                  {t("Common questions about purchasing and receiving {title}.", { title: cleanTitle })}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {faqList.map((item, idx) => (
                  <div key={idx} className="rounded-2xl border border-border bg-surface p-5 shadow-xs text-xs sm:text-sm">
                    <h4 className="font-semibold text-ink text-sm sm:text-base mb-2">{item.name}</h4>
                    <p className="text-muted leading-relaxed">{item.acceptedAnswer.text}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Related Products Section */}
            {related && related.length > 0 && (
              <section className="border-t border-border pt-12 pb-16">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">
                      {t("Related Products")}
                    </h2>
                    <p className="text-xs sm:text-sm text-muted mt-0.5">
                      {t("More premium digital licenses in {category}", { category: product.category })}
                    </p>
                  </div>
                  <Link href="/#catalog" className="text-xs sm:text-sm font-semibold text-brand hover:underline">
                    {t("View all")} →
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {related.map((rel) => (
                    <Link
                      key={rel.id}
                      href={`/product/${rel.slug}`}
                      className="group rounded-2xl border border-border bg-surface p-4 shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-brand/40 hover:shadow-card-hover flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          {rel.imageUrl ? (
                            <img
                              src={rel.imageUrl}
                              alt={rel.title}
                              className="h-10 w-10 rounded-xl border border-border object-cover bg-bg p-0.5"
                            />
                          ) : (
                            <div className="h-10 w-10 rounded-xl bg-brand-soft text-brand font-bold flex items-center justify-center text-sm">
                              {getProductInitial(rel.title)}
                            </div>
                          )}
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${rel.inStock ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10" : "text-danger bg-danger/10"}`}>
                            {rel.inStock ? t("In Stock") : t("Sold out")}
                          </span>
                        </div>
                        <h3 className="font-bold text-sm text-ink line-clamp-2 group-hover:text-brand transition-colors">
                          {rel.title}
                        </h3>
                      </div>
                      <div className="mt-4 pt-3 border-t border-border/80 flex items-center justify-between">
                        <span className="font-mono font-bold text-base text-ink" dir="ltr">
                          ${rel.price.toFixed(2)}
                        </span>
                        <span className="text-xs font-semibold text-brand group-hover:translate-x-0.5 transition-transform">
                          {t("Buy")} →
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </PageContainer>
        </main>

        <SiteFooter />
      </div>
    </>
  );
}

function describeError(t, code, available, minOrder, maxQty, minQty) {
  switch (code) {
    case "invalid_coupon":
      return t("That coupon code wasn't found.");
    case "coupon_inactive":
      return t("This coupon is no longer active.");
    case "coupon_expired":
      return t("This coupon has expired.");
    case "coupon_wrong_product":
      return t("This coupon doesn't apply to this product.");
    case "coupon_min_order":
      return t("Minimum order of ${amount} required for this coupon.", {
        amount: Number(minOrder || 0).toFixed(2),
      });
    case "coupon_used_up":
      return t("This coupon has reached its maximum uses.");
    case "coupon_already_used":
      return t("You have already used this coupon.");
    case "coupon_unavailable":
      return t("This coupon is not available for this order amount.");
    case "coupon_login_required":
    case "login_required":
      return t("Please log in to apply this coupon code.");
    case "login_required_for_gifts":
      return t("Please log in to redeem referral gift boxes.");
    case "email_required":
      return t("Please enter your email address.");
    case "qty_below_minimum":
      return t("Minimum order quantity is {n}.", { n: minQty || 1 });
    case "qty_exceeds_maximum":
      return t("Maximum order quantity is {n}.", { n: maxQty });
    case "invalid_invite_code":
      return t("Please enter a valid 6-character invite code (letters and numbers only).");
    case "activation_info_required":
      return t("Please enter the required account or invite information.");
    case "not_enough_stock":
      return available !== undefined
        ? t("Only {n} available in stock.", { n: available })
        : t("Not enough stock available.");
    case "product_not_available":
      return t("This product is currently unavailable.");
    case "supplier_balance_limit":
      return maxQty > 0
        ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: maxQty })
        : t("Temporarily unavailable right now. Please check back soon.");
    default:
      return code ? String(code).replaceAll("_", " ") : t("Something went wrong. Please try again.");
  }
}
