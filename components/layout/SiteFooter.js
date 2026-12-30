import { SUPPORT_TELEGRAM } from "../../lib/supportContact";
import { useEffect, useState } from "react";
import Link from "next/link";
import FeedbackModal from "../FeedbackModal";
import { SITE_NAME_PLAIN } from "../../lib/siteConfig";
import { supabase } from "../../lib/supabaseClient";
import { useT } from "../../lib/i18n";

export default function SiteFooter() {
  const { t } = useT();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [telegramLink, setTelegramLink] = useState("https://t.me/digiverse_top");
  const [referralEnabled, setReferralEnabled] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setLoggedIn(!!data?.session));

    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (d && typeof d.referral_enabled === "boolean") {
          setReferralEnabled(d.referral_enabled);
        }
        if (d?.channel_type === "telegram" && d?.whatsapp_link) {
          setTelegramLink(d.whatsapp_link);
        } else if (d?.telegram_channel_link) {
          setTelegramLink(d.telegram_channel_link);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <footer className="mt-auto border-t border-border bg-surface text-ink">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        {/* Navigation Grid: Balanced 2-column subgrid on mobile, multi-column on desktop */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Brand & Mission Column */}
          <div className="space-y-4 lg:col-span-5">
            <Link href="/" className="inline-flex items-center gap-2.5" aria-label={`${SITE_NAME_PLAIN} home`}>
              <img
                src="/logo-mark-72.png"
                alt=""
                width={36}
                height={36}
                className="h-9 w-9 rounded-xl object-cover shadow-xs"
                loading="lazy"
              />
              <span className="text-xl font-bold tracking-tight text-ink">{SITE_NAME_PLAIN}</span>
            </Link>

            <p className="max-w-md text-xs sm:text-sm leading-relaxed text-muted">
              {t("Premier cloud digital commerce platform for AI tokens, developer licenses, and instant digital assets.")}
            </p>

            {/* Operational Status Badge */}
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span>{t("All Systems Operational")}</span>
              </div>
            </div>

            {/* Community Telegram Action */}
            <div className="pt-1">
              <a
                href={telegramLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full sm:w-auto items-center justify-center sm:justify-start gap-2 rounded-xl border border-border bg-bg/60 px-4 py-2.5 text-xs font-semibold text-ink shadow-xs transition-all hover:border-brand-light hover:bg-brand-soft/50"
              >
                <svg className="h-4 w-4 text-[#229ED9]" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M21.9 4.6 18.7 19.7c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.6 13.5 1.9 12c-1-.3-1-1 .2-1.5L20.4 3.4c.9-.3 1.6.2 1.5 1.2z" />
                </svg>
                <span>{t("Join our Telegram Community")}</span>
              </a>
            </div>
          </div>

          {/* Links Grid: 2 columns on mobile, 3 on sm+ */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:col-span-7 lg:gap-8">
            {/* Column 1: Products */}
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-ink">{t("Products")}</p>
              <ul className="space-y-0 text-xs sm:space-y-2.5 sm:text-sm">
                <li>
                  <Link href="/" className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Storefront Catalog")}
                  </Link>
                </li>
                <li>
                  <Link href="/muse-ai-tokens" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Muse AI Tokens")}
                  </Link>
                </li>
                {referralEnabled && (
                  <li>
                    <Link href="/account/referrals" prefetch={false} className="inline-flex items-center gap-1.5 inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                      <span>{t("Referral Rewards")}</span>
                      <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-brand-dark">FREE</span>
                    </Link>
                  </li>
                )}
                <li>
                  <Link href="/account/orders" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Order History")}
                  </Link>
                </li>
                <li>
                  <Link href="/account/wallet" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Wallet & Top-up")}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 2: Support */}
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-ink">{t("Support")}</p>
              <ul className="space-y-0 text-xs sm:space-y-2.5 sm:text-sm">
                <li>
                  <a href={SUPPORT_TELEGRAM} target="_blank" rel="noopener noreferrer" className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Customer Support Desk")}
                  </a>
                </li>
                <li>
                  <a
                    href={SUPPORT_TELEGRAM}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0"
                  >
                    {t("Telegram Support")}
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setFeedbackOpen(true)}
                    className="text-left inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0"
                  >
                    {t("Feedback & Suggestions")}
                  </button>
                </li>
                <li>
                  <Link href="/blog" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Blog & Knowledge Base")}
                  </Link>
                </li>
                <li>
                  <Link href="/about" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("About DigiVerse")}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Column 3: Legal & Account */}
            <div className="col-span-2 space-y-3 sm:col-span-1">
              <p className="text-xs font-bold uppercase tracking-wider text-ink">{t("Legal")}</p>
              <ul className="grid grid-cols-2 gap-x-2 gap-y-0 text-xs sm:block sm:space-y-2.5 sm:text-sm">
                <li>
                  <Link href="/terms" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Terms of Service")}
                  </Link>
                </li>
                <li>
                  <Link href="/privacy" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Privacy Policy")}
                  </Link>
                </li>
                <li>
                  <Link href="/about" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                    {t("Replacement Warranty")}
                  </Link>
                </li>
                {loggedIn && (
                  <li>
                    <Link href="/account/orders" prefetch={false} className="inline-block py-2.5 text-muted transition-colors hover:text-brand sm:py-0">
                      {t("My Account")}
                    </Link>
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>

        {/* Accepted Payment Methods Bar */}
        <div className="mt-10 border-t border-border pt-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                {t("Accepted Payments:")}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <img src="/crypto/usdt.svg" alt="USDT" width={14} height={14} className="h-3.5 w-3.5 rounded-full" />
                  <span>USDT</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <img src="/crypto/usdc.svg" alt="USDC" width={14} height={14} className="h-3.5 w-3.5 rounded-full" />
                  <span>USDC</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <img src="/crypto/bsc.svg" alt="BSC" width={14} height={14} className="h-3.5 w-3.5 rounded-full" />
                  <span>BNB Chain</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <img src="/crypto/polygon.svg" alt="Polygon" width={14} height={14} className="h-3.5 w-3.5 rounded-full" />
                  <span>Polygon</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <img src="/crypto/base.svg" alt="Base" width={14} height={14} className="h-3.5 w-3.5 rounded-full" />
                  <span>Base</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-bg/60 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                  <span>👛</span>
                  <span>{t("Balance")}</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-muted pt-1 sm:pt-0">
              <span className="inline-flex items-center gap-1">⚡ {t("Instant delivery on most products")}</span>
              <span className="text-border hidden sm:inline" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">🛡️ {t("100% Replacement Warranty")}</span>
            </div>
          </div>
        </div>

        {/* Legal Disclaimer & Copyright */}
        <div className="mt-8 space-y-4 border-t border-border pt-6">
          <p className="text-[11px] leading-relaxed text-muted">
            {t(
              "{site} is an independent reseller of digital products. We are not affiliated with, endorsed by or sponsored by the owners of any product or brand named on this site; all names and trademarks belong to their respective owners. We never ask for the password of any third-party account.",
              { site: SITE_NAME_PLAIN }
            )}
          </p>
          <div className="flex flex-col gap-2 pt-1 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} {SITE_NAME_PLAIN}. {t("All rights reserved.")}</span>
            <span className="font-medium text-ink/75">{t("Cloud Digital Commerce")}</span>
          </div>
        </div>
      </div>

      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
    </footer>
  );
}
