import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { supabase } from "../lib/supabaseClient";
import Alert from "./ui/Alert";
import { PrimaryButton, SecondaryButton, LinkButton } from "./ui/Button";
import { FormInput } from "./ui/FormInput";
import CopyButton, { StepBadge } from "./ui/CopyButton";
import { useT } from "../lib/i18n";
import { CRYPTO_NETWORKS, DEFAULT_NETWORK_ID, getNetworkConfig, isLtcNetwork } from "../lib/cryptoNetworks";
import CryptoBadge from "./ui/CryptoBadge";

// Used both in the checkout modal (fresh order) and on /account/orders
// (resuming a payment after a closed tab / refresh / lost connection).
// order needs: { id, total, payout_wallet }. Calls onDone(items) once
// the order is fulfilled.
export default function PaymentPanel({ order, product, onDone, onBack }) {
  const { t } = useT();
  const initialResumingConf =
    order?.status === "awaiting_confirmations" && order?.tx_hash
      ? {
          confirmations: 0,
          required_confirmations: Number(order.expected_amount || order.total || 0) < 2 ? 1 : 2,
          tx_hash: order.tx_hash,
        }
      : null;

  const [method, setMethod] = useState(initialResumingConf ? "onchain" : null); // 'wallet' | 'onchain' | null
  const [selectedNetwork, setSelectedNetwork] = useState(
    initialResumingConf ? order.payment_network || "ltc" : DEFAULT_NETWORK_ID
  );
  const [balance, setBalance] = useState(null);
  const [sessionUser, setSessionUser] = useState(null);
  const [walletLoginPrompt, setWalletLoginPrompt] = useState(false);
  const [txHash, setTxHash] = useState(initialResumingConf?.tx_hash || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [ltcQuote, setLtcQuote] = useState({
    loading: false,
    ltc_amount: order?.ltc_expected_amount ? Number(order.ltc_expected_amount) : null,
    ltc_rate_usd: order?.ltc_rate_usd ? Number(order.ltc_rate_usd) : null,
    required_confirmations: Number(order?.expected_amount || order?.total || 0) < 2 ? 1 : 2,
    payout_wallet: order?.ltc_payout_wallet || "",
    error: "",
  });
  const [awaitingConf, setAwaitingConf] = useState(initialResumingConf);
  const [telegramLink, setTelegramLink] = useState("https://t.me/digiverse_top");
  const [timeLeft, setTimeLeft] = useState(() => {
    if (!order?.created_at) return 30 * 60;
    const elapsed = Math.floor((Date.now() - new Date(order.created_at).getTime()) / 1000);
    return Math.max(0, 30 * 60 - elapsed);
  });
  const [buffLoading, setBuffLoading] = useState(true);
  const [buffCheck, setBuffCheck] = useState(null); // { is_buff, max_qty, affordable }

  useEffect(() => {
    let active = true;
    if (order?.product_id) {
      setBuffLoading(true);
      fetch(`/api/products/buff-info?product_id=${encodeURIComponent(order.product_id)}`)
        .then((r) => r.json())
        .then((d) => {
          if (!active) return;
          if (d?.is_buff) {
            const reqQty = Number(order.quantity) || 1;
            setBuffCheck({
              is_buff: true,
              max_qty: d.max_qty,
              affordable: Boolean(d.allow_manual_fallback) || d.max_qty >= reqQty,
            });
          } else {
            setBuffCheck({ is_buff: false });
          }
        })
        .catch(() => {
          if (active) setBuffCheck({ is_buff: false });
        })
        .finally(() => {
          if (active) setBuffLoading(false);
        });
    } else {
      setBuffLoading(false);
    }
    return () => {
      active = false;
    };
  }, [order?.product_id, order?.quantity]);

  useEffect(() => {
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;
      setSessionUser(session.user);
      const { data } = await supabase
        .from("profiles")
        .select("balance")
        .eq("id", session.user.id)
        .single();
      setBalance(Number(data?.balance || 0));
    })();

    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (d?.channel_type === "telegram" && d?.whatsapp_link) {
          setTelegramLink(d.whatsapp_link);
        } else if (d?.telegram_channel_link) {
          setTelegramLink(d.telegram_channel_link);
        }
      })
      .catch(() => {});
  }, []);

  const isLtcSelected = isLtcNetwork(selectedNetwork);
  const activeWalletAddress = isLtcSelected
    ? ltcQuote.payout_wallet || ""
    : order.payout_wallet || "";

  useEffect(() => {
    if (!activeWalletAddress) {
      setQrDataUrl("");
      return;
    }
    QRCode.toDataURL(activeWalletAddress, { margin: 1, width: 180 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [activeWalletAddress]);

  // Fetch / lock live LTC quote whenever customer selects Litecoin on-chain
  useEffect(() => {
    const isDemoOrder = Number(order?.product_id) === -99 || Number(product?.id) === -99;
    if (method !== "onchain" || !isLtcSelected || isDemoOrder || !order?.id) return;
    if (ltcQuote.ltc_amount && ltcQuote.payout_wallet) return;

    let cancelled = false;
    setLtcQuote((q) => ({ ...q, loading: true, error: "" }));
    fetch("/api/crypto/ltc-quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: order.id }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d?.success) {
          setLtcQuote({
            loading: false,
            ltc_amount: Number(d.ltc_amount),
            ltc_rate_usd: Number(d.ltc_rate_usd),
            required_confirmations: Number(d.required_confirmations || 1),
            payout_wallet: d.payout_wallet || "",
            error: "",
          });
        } else {
          setLtcQuote((q) => ({ ...q, loading: false, error: d?.error || "ltc_price_unavailable" }));
        }
      })
      .catch(() => {
        if (!cancelled) setLtcQuote((q) => ({ ...q, loading: false, error: "ltc_price_unavailable" }));
      });
    return () => {
      cancelled = true;
    };
  }, [method, isLtcSelected, order?.id, order?.product_id, product?.id, ltcQuote.ltc_amount, ltcQuote.payout_wallet]);

  // Auto-poll blockchain confirmations every 15s once mempool LTC tx is detected
  useEffect(() => {
    if (!awaitingConf?.tx_hash || !order?.id) return;
    let stopped = false;

    async function checkConf() {
      try {
        const res = await fetch("/api/orders/verify-payment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            order_id: order.id,
            tx_hash: awaitingConf.tx_hash,
            network: selectedNetwork,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (stopped) return;
        if (data.success) {
          setAwaitingConf(null);
          onDone({ items: data.items, manual: data.manual });
        } else if (data.awaiting_confirmations) {
          setAwaitingConf((prev) =>
            prev
              ? {
                  ...prev,
                  confirmations: data.confirmations ?? prev.confirmations,
                  required_confirmations: data.required_confirmations ?? prev.required_confirmations,
                }
              : prev
          );
        } else if (data.error && data.error !== "chain_lookup_failed") {
          setAwaitingConf(null);
          setError(data.message || describeError(t, data.error, data));
        }
      } catch {}
    }

    const first = setTimeout(checkConf, 8000);
    const iv = setInterval(checkConf, 15000);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awaitingConf?.tx_hash, order?.id, selectedNetwork]);

  useEffect(() => {
    if (awaitingConf) return;
    if (timeLeft <= 0) {
      fetch("/api/orders/cleanup-expired", { method: "POST" }).catch(() => {});
      return;
    }
    const interval = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(interval);
          fetch("/api/orders/cleanup-expired", { method: "POST" }).catch(() => {});
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [order?.id, awaitingConf]);

  const isPaymentBlocked = buffCheck?.is_buff && !buffCheck.affordable;

  const canPayWithBalance =
    balance !== null &&
    balance >= Number(order.total) &&
    !isPaymentBlocked &&
    !buffLoading;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeExpired = timeLeft === 0 && !awaitingConf;

  const reportPaymentError = (details = {}) => {
    try {
      const activeProd = product || order?.product || order?.products || null;
      const payload = {
        order_id: order?.id,
        product_id: order?.product_id || activeProd?.id,
        product_title: activeProd?.title || order?.product_title || `Product #${order?.product_id}`,
        total: order?.total,
        quantity: order?.quantity,
        network: selectedNetwork,
        method: details.method || (method === "wallet" ? "Wallet Balance" : method === "onchain" ? `Crypto (${selectedNetwork})` : "Payment Method Selection"),
        ...details,
      };

      fetch("/api/orders/report-payment-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {});
    } catch {}
  };

  const getCurrentStageName = () => {
    if (Number(order?.total) <= 0.0001) return "Payment Page > Free Gift Redemption";
    if (method === "wallet") return "Payment Page > Wallet Balance View";
    if (method === "onchain") return `Payment Page > Crypto On-Chain View (${selectedNetwork})`;
    return "Payment Page > Method Selection";
  };

  useEffect(() => {
    const handleWindowError = (event) => {
      reportPaymentError({
        eventType: "console_error",
        stage: `${getCurrentStageName()} > Browser Runtime Error`,
        console_error: event?.message || String(event),
      });
    };
    const handleUnhandledRejection = (event) => {
      reportPaymentError({
        eventType: "console_error",
        stage: `${getCurrentStageName()} > Unhandled Promise Rejection`,
        console_error: event?.reason?.message || String(event?.reason || "Promise rejection"),
      });
    };

    window.addEventListener("error", handleWindowError);
    window.addEventListener("unhandledrejection", handleUnhandledRejection);
    return () => {
      window.removeEventListener("error", handleWindowError);
      window.removeEventListener("unhandledrejection", handleUnhandledRejection);
    };
  }, [method, selectedNetwork, order?.id]);

  const handleBackToSelection = () => {
    reportPaymentError({
      eventType: "abandonment",
      stage: `${getCurrentStageName()} > Back to Quantity Selection`,
    });
    if (onBack) onBack();
  };

  const handleBackFromWallet = () => {
    reportPaymentError({
      eventType: "abandonment",
      stage: "Payment Page > Wallet Balance View > Returned to Method Selection",
      method: "Wallet Balance",
    });
    setMethod(null);
  };

  const handleBackFromOnchain = () => {
    reportPaymentError({
      eventType: "abandonment",
      stage: `Payment Page > Crypto On-Chain View (${selectedNetwork}) > Returned to Method Selection`,
      method: `Crypto On-Chain (${selectedNetwork})`,
    });
    setMethod(null);
  };

  async function payWithBalance() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/orders/pay-with-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: order.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        setAwaitingConf(null);
        onDone({ items: data.items, manual: data.manual });
      } else if (data.awaiting_confirmations) {
        setError("");
        setAwaitingConf({
          confirmations: data.confirmations ?? 0,
          required_confirmations:
            data.required_confirmations ?? ltcQuote.required_confirmations ?? 1,
          tx_hash: data.tx_hash || txHash,
        });
      } else {
        const msg = data.message || describeError(t, data.error, data) || t("Something went wrong. Please try again.");
        setError(msg);
        reportPaymentError({
          eventType: "payment_error",
          stage: "Payment Page > Pay with Wallet Balance",
          method: "Wallet Balance",
          error: data.error || `http_${res.status}`,
          error_details: msg,
        });
      }
    } catch (err) {
      const msg = t("Network error — please check your connection and try again.");
      setError(msg);
      reportPaymentError({
        eventType: "payment_error",
        stage: "Payment Page > Pay with Wallet Balance",
        method: "Wallet Balance",
        error: "network_error",
        error_details: err?.message || msg,
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitPayment() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/orders/verify-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: order.id, tx_hash: txHash, network: selectedNetwork }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        setAwaitingConf(null);
        onDone({ items: data.items, manual: data.manual });
      } else if (data.awaiting_confirmations) {
        setError("");
        setAwaitingConf({
          confirmations: data.confirmations ?? 0,
          required_confirmations:
            data.required_confirmations ?? ltcQuote.required_confirmations ?? 1,
          tx_hash: data.tx_hash || txHash,
        });
      } else {
        const msg = data.message || describeError(t, data.error, data) || t("Something went wrong. Please try again.");
        setError(msg);
        reportPaymentError({
          eventType: "payment_error",
          stage: `Payment Page > Crypto Verification (${selectedNetwork})`,
          method: `Crypto On-Chain (${selectedNetwork})`,
          tx_hash: txHash,
          network: selectedNetwork,
          error: data.error || `http_${res.status}`,
          error_details: msg,
        });
      }
    } catch (err) {
      const msg = t("Network error — please check your connection and try again.");
      setError(msg);
      reportPaymentError({
        eventType: "payment_error",
        stage: `Payment Page > Crypto Verification (${selectedNetwork})`,
        method: `Crypto On-Chain (${selectedNetwork})`,
        tx_hash: txHash,
        network: selectedNetwork,
        error: "network_error",
        error_details: err?.message || msg,
      });
    } finally {
      setBusy(false);
    }
  }

  // Free order covered 100% by referral gift boxes ($0.00)
  const isDemo = Number(order.product_id) === -99 || Number(product?.id) === -99;
  if (!isDemo && Number(order.gifts_redeemed || 0) > 0 && Number(order.total) <= 0.0001) {
    return (
      <div className="space-y-4 text-sm">
        <div className="rounded-xl border border-success/30 bg-success-soft/30 p-5 text-center">
          <span className="text-3xl block mb-1">🎁</span>
          <h3 className="font-bold text-base text-ink">{t("Free Gift Order!")}</h3>
          <p className="text-xs text-muted mt-1 leading-relaxed">
            {t("This order is fully covered by your Muse AI referral gift boxes. No payment is required.")}
          </p>
        </div>
        {buffCheck?.is_buff && !buffCheck.affordable && (
          <Alert variant="error">
            {buffCheck.max_qty > 0
              ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: buffCheck.max_qty })
              : t("Temporarily unavailable right now. Please check back soon.")}
          </Alert>
        )}
        <Alert variant="error">{error}</Alert>
        <div className="flex gap-3">
          {onBack && (
            <SecondaryButton onClick={handleBackToSelection} className="flex-1">
              ← {t("Back")}
            </SecondaryButton>
          )}
          <PrimaryButton
            onClick={payWithBalance}
            disabled={busy || isPaymentBlocked || buffLoading}
            className={`${onBack ? "flex-1" : "w-full"} py-3 text-sm font-bold`}
          >
            {busy ? t("Redeeming Free Tokens…") : t("Claim Free Tokens Now ✨")}
          </PrimaryButton>
        </div>
      </div>
    );
  }

  if (!method) {
    const isChecking = buffLoading;

    return (
      <div className="space-y-3">
        {timeExpired && (
          <Alert variant="error">
            {t("This unpaid order expired after 30 minutes and has been deleted. Please start a new order.")}
          </Alert>
        )}
        {!timeExpired && (
          <div className="text-xs text-center text-muted">
            ⏱️ {t("Payment expires in {time}", { time: `${minutes}:${seconds.toString().padStart(2, "0")}` })}
          </div>
        )}

        {/* Warning is shown ONLY when user quantity > API balance capacity */}
        {!isChecking && isPaymentBlocked && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
            <span className="inline-block h-2 w-2 flex-shrink-0 rounded-full bg-red-500" />
            <span>
              {buffCheck.max_qty > 0
                ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: buffCheck.max_qty })
                : t("Temporarily unavailable right now. Please check back soon.")}
            </span>
          </div>
        )}

        {isChecking && (
          <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted">
            <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            <span>{t("Verifying availability…")}</span>
          </div>
        )}

        <p className="text-sm font-medium text-ink">{t("Choose how to pay")}</p>

        <div
          className={`space-y-3 transition-all duration-300 ${
            isChecking
              ? "pointer-events-none opacity-50 blur-[1.5px] select-none"
              : isPaymentBlocked || timeExpired
              ? "pointer-events-none opacity-40 blur-[1px] select-none cursor-not-allowed"
              : "opacity-100 blur-0"
          }`}
        >
          {walletLoginPrompt && !sessionUser && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2 text-xs text-ink">
              <div className="flex items-start gap-2">
                <span className="text-base">👛</span>
                <div>
                  <p className="font-semibold text-amber-700 dark:text-amber-300">
                    {t("Wallet payment requires an account")}
                  </p>
                  <p className="text-muted mt-0.5 leading-relaxed">
                    {t("Log in or create an account to use store wallet balance, or select 'Pay on-chain' below to checkout immediately as guest.")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Link
                  href={`/login?returnTo=/?product=${order.product_id}&buying=${encodeURIComponent(order.products?.title || 'product')}&price=${order.total}`}
                  className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover shadow-sm"
                >
                  {t("Log In")}
                </Link>
                <Link
                  href={`/signup?returnTo=/?product=${order.product_id}&buying=${encodeURIComponent(order.products?.title || 'product')}&price=${order.total}`}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brand-soft shadow-sm"
                >
                  {t("Sign Up")}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setWalletLoginPrompt(false);
                    setMethod("onchain");
                  }}
                  className="ms-auto text-xs font-semibold text-brand underline cursor-pointer"
                >
                  {t("Pay on-chain instead →")}
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (!sessionUser) {
                setWalletLoginPrompt((p) => !p);
              } else {
                setMethod("wallet");
              }
            }}
            className="flex w-full items-center justify-between rounded-lg border border-border bg-surface px-4 py-3 text-left text-sm hover:border-brand hover:bg-brand-soft transition-all"
            disabled={isChecking || isPaymentBlocked}
          >
            <div className="flex items-center gap-2">
              <span className="font-medium text-ink">{t("Pay with wallet")}</span>
              {!sessionUser && (
                <span className="rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  {t("Sign up required")}
                </span>
              )}
            </div>
            {sessionUser ? (
              <span className="font-mono text-sm" dir="ltr">{t("{amount} balance", { amount: `$${(balance ?? 0).toFixed(2)}` })}</span>
            ) : (
              <span className="text-xs text-muted font-normal">{t("Click to log in")}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMethod("onchain")}
            className="flex w-full items-center justify-between rounded-xl border border-brand/40 bg-brand-soft/20 px-4 py-3.5 text-left text-sm hover:border-brand hover:bg-brand-soft/40 transition-all shadow-xs"
            disabled={isChecking || isPaymentBlocked}
          >
            <div className="flex items-center gap-3">
              <div className="flex -space-x-1.5 overflow-hidden">
                <img src="/crypto/usdt.svg" alt="USDT" className="inline-block h-6 w-6 rounded-full ring-2 ring-surface" />
                <img src="/crypto/usdc.svg" alt="USDC" className="inline-block h-6 w-6 rounded-full ring-2 ring-surface" />
                <img src="/crypto/ltc.svg" alt="LTC" className="inline-block h-6 w-6 rounded-full ring-2 ring-surface" />
              </div>
              <div>
                <span className="font-bold text-ink block">{t("Crypto Pay (USDT · USDC · LTC)")}</span>
                <span className="text-xs text-muted">{t("BSC · Polygon · Base · Litecoin")}</span>
              </div>
            </div>
            <span className="text-brand font-semibold text-xs">{t("Pay on-chain →")}</span>
          </button>
        </div>

        {onBack && (
          <div className="pt-2">
            <SecondaryButton onClick={handleBackToSelection} className="w-full">
              ← {t("Back to quantity selection")}
            </SecondaryButton>
          </div>
        )}
      </div>
    );
  }

  if (method === "wallet") {
    return (
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex justify-between py-1">
            <span className="text-muted">{t("Available balance")}</span>
            <span className="font-mono text-ink" dir="ltr">${(balance ?? 0).toFixed(2)}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-muted">{t("Order amount")}</span>
            <span className="font-mono text-ink" dir="ltr">${Number(order.total).toFixed(2)}</span>
          </div>
        </div>
        {buffCheck?.is_buff && !buffCheck.affordable && (
          <Alert variant="error">
            {buffCheck.max_qty > 0
              ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: buffCheck.max_qty })
              : t("Temporarily unavailable right now. Please check back soon.")}
          </Alert>
        )}
        {!canPayWithBalance && (!buffCheck?.is_buff || buffCheck.affordable) && (
          <Alert variant="warning">{t("Insufficient wallet balance for this order.")}</Alert>
        )}
        <Alert variant="error">{error}</Alert>
        <div className="flex gap-3">
          <SecondaryButton onClick={handleBackFromWallet} className="flex-1">
            {t("Back")}
          </SecondaryButton>
          <PrimaryButton
            onClick={payWithBalance}
            disabled={busy || !canPayWithBalance || timeExpired}
            className="flex-1"
          >
            {busy ? t("Processing…") : t("Confirm")}
          </PrimaryButton>
        </div>
      </div>
    );
  }

  const usdExact = Number(order.total).toFixed(4);
  const exactAmount = isLtcSelected
    ? ltcQuote.ltc_amount
      ? Number(ltcQuote.ltc_amount).toFixed(6)
      : ""
    : usdExact;
  const currentNet = getNetworkConfig(selectedNetwork);

  const activeProduct = product || order?.product || order?.products || null;
  const productTitle = activeProduct?.title || order?.product_title || null;
  const productSubtitle =
    activeProduct?.short_description ||
    activeProduct?.description?.slice(0, 60) ||
    (order?.quantity ? t("{n} digital items ready for delivery", { n: order.quantity }) : null);
  const productIcon =
    activeProduct?.icon ||
    (productTitle?.toLowerCase().includes("elevenlabs")
      ? "🎙️"
      : productTitle?.toLowerCase().includes("tokens")
      ? "✨"
      : "🔥");
  const creditBadge =
    productTitle?.match(/\d+[KMB]?\s*(Credit|Tokens?)/i)?.[0] ||
    (order?.quantity > 1 ? `${order.quantity} ${t("Items")}` : null);

  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center justify-between">
        {!awaitingConf ? (
          <LinkButton onClick={handleBackFromOnchain}>{t("← Change payment method")}</LinkButton>
        ) : (
          <span className="text-xs font-semibold text-brand">{t("Blockchain confirmation in progress")}</span>
        )}
        {awaitingConf ? (
          <span className="text-xs font-semibold text-success">🛡️ {t("Order locked")}</span>
        ) : (
          !timeExpired && (
            <span className="text-xs font-mono text-muted">
              ⏱️ {minutes}:{seconds.toString().padStart(2, "0")}
            </span>
          )
        )}
      </div>

      {buffCheck?.is_buff && !buffCheck.affordable && (
        <Alert variant="error">
          {buffCheck.max_qty > 0
            ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: buffCheck.max_qty })
            : t("Temporarily unavailable right now. Please check back soon.")}
        </Alert>
      )}

      {/* Top Product Header Banner */}
      {productTitle && (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 p-3.5 sm:p-4 text-white shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-white/10 text-xl shadow-xs">
                {productIcon}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate font-bold text-sm sm:text-base text-white">{productTitle}</h3>
                {productSubtitle && (
                  <p className="truncate text-xs text-white/70">{productSubtitle}</p>
                )}
              </div>
            </div>
            {/* Equalizer Waveform Bars */}
            <div className="flex items-center gap-1 text-brand-light flex-shrink-0" aria-hidden="true">
              <span className="h-3 w-1 rounded-full bg-brand-light/80 animate-pulse" />
              <span className="h-6 w-1 rounded-full bg-brand" />
              <span className="h-4 w-1 rounded-full bg-brand-light" />
              <span className="h-5 w-1 rounded-full bg-brand/90 animate-pulse" />
              <span className="h-2 w-1 rounded-full bg-brand-light/70" />
            </div>
          </div>
        </div>
      )}

      {/* Unified 4-Step Checkout Card */}
      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-card space-y-5">
        {/* STEP 1: Choose Payment Method */}
        <div className="space-y-3">
          <div className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white mt-0.5">
              1
            </span>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-ink">{t("Choose Payment Option")}</h3>
              <p className="text-xs text-muted">{t("Select your preferred cryptocurrency and network")}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {Object.values(CRYPTO_NETWORKS).map((net) => {
              const active = selectedNetwork === net.id;
              const isRecommended = Boolean(net.isRecommended);
              return (
                <button
                  key={net.id}
                  type="button"
                  onClick={() => {
                    setSelectedNetwork(net.id);
                    setError("");
                  }}
                  className={`group relative flex min-h-[62px] items-center justify-between rounded-xl border p-3.5 text-left transition-all duration-150 ${
                    active
                      ? "border-brand bg-brand-soft/60 ring-1 ring-brand/40 shadow-card"
                      : "border-border bg-surface hover:border-brand/40 hover:bg-bg/80"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CryptoBadge networkId={net.id} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-xs sm:text-sm text-ink group-hover:text-brand-dark transition-colors">
                          {net.coinTitle}
                        </span>
                        <span className="text-border text-xs" aria-hidden="true">·</span>
                        <span className="text-[11px] font-semibold text-brand-dark tracking-wide">
                          {net.chainTitle}
                        </span>
                      </div>
                      <span className="block text-[11px] text-muted truncate mt-0.5">
                        {net.subtitle || net.networkName}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0 ms-2">
                    {isRecommended && (
                      <span className="rounded-full bg-brand px-2 py-0.5 text-[9px] font-bold text-white shadow-xs">
                        {t("Recommended")}
                      </span>
                    )}
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full border transition-all ${
                        active
                          ? "border-brand bg-brand text-white"
                          : "border-border bg-bg group-hover:border-brand/50"
                      }`}
                    >
                      {active && (
                        <svg className="h-2.5 w-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* STEP 2: Send exactly this amount */}
        <div className="border-t border-border/60 pt-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              2
            </span>
            <h3 className="font-bold text-sm sm:text-base text-ink">{t("Send exactly this amount")}</h3>
          </div>

          <div className="rounded-2xl border border-border bg-bg p-4 shadow-card">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
              <div className="flex items-center gap-3">
                <img
                  src={currentNet.coinIcon}
                  alt={currentNet.token}
                  className="h-10 w-10 sm:h-11 sm:w-11 rounded-full shadow-xs flex-shrink-0"
                />
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-ink" dir="ltr">
                      {isLtcSelected
                        ? ltcQuote.loading
                          ? t("Calculating…")
                          : exactAmount || "—"
                        : exactAmount}
                    </span>
                    <span className="text-xs sm:text-sm font-bold uppercase text-muted">
                      {currentNet.token}
                    </span>
                  </div>
                  {isLtcSelected && ltcQuote.ltc_amount && (
                    <div className="text-[11px] text-muted mt-0.5" dir="ltr">
                      ≈ ${usdExact} USD (@ ${Number(ltcQuote.ltc_rate_usd).toFixed(2)}/LTC · {ltcQuote.required_confirmations} {ltcQuote.required_confirmations === 1 ? t("confirmation") : t("confirmations")})
                    </div>
                  )}
                </div>
              </div>

              {creditBadge && (
                <>
                  <div className="h-8 w-px bg-border/80 hidden sm:block" />
                  <div className="flex items-center gap-1.5 rounded-full bg-surface/80 border border-border px-3 py-1 text-xs font-semibold text-ink">
                    <span className="text-amber-500 text-sm">✦</span>
                    <span>{creditBadge}</span>
                  </div>
                </>
              )}
            </div>

            {isLtcSelected && ltcQuote.error && (
              <div className="mt-2 text-xs text-danger text-center">
                {describeError(t, ltcQuote.error)}
              </div>
            )}

            {exactAmount && (
              <div className="mt-3 flex justify-center">
                <CopyButton value={exactAmount} label={t("Copy amount")} />
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-muted text-center">
              <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-brand text-white text-[9px] font-bold select-none">
                i
              </span>
              <span>
                {isLtcSelected
                  ? t("Send this exact LTC amount (network fees not deducted). Usually confirms in 1–5 minutes.")
                  : t("Send this exact figure, including every decimal. It is how we match your payment.")}
              </span>
            </div>
          </div>
        </div>

        {/* STEP 3: Scan QR Code or Send Payment */}
        <div className="border-t border-border/60 pt-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              3
            </span>
            <h3 className="font-bold text-sm sm:text-base text-ink">{t("Scan QR Code or Send Payment")}</h3>
          </div>

          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={t("QR code for the payout wallet address")}
                className="h-32 w-32 sm:h-36 sm:w-36 flex-shrink-0 rounded-2xl border border-border bg-white p-2 shadow-xs"
              />
            )}
            <div className="w-full flex-1 space-y-2">
              <p
                dir="ltr"
                className="break-all rounded-xl border border-border bg-bg/70 p-3 font-mono text-[11px] sm:text-xs text-ink leading-relaxed select-all"
              >
                {activeWalletAddress || "…"}
              </p>
              {activeWalletAddress && <CopyButton value={activeWalletAddress} label={t("Copy address")} />}
            </div>
          </div>

          {/* Selected Payment Option Pill */}
          <div className="flex items-center justify-between rounded-xl border border-blue-200/60 dark:border-blue-900/40 bg-blue-50/60 dark:bg-blue-950/20 px-3.5 py-2.5 text-xs">
            <span className="text-muted font-medium">{t("Selected Method:")}</span>
            <div className="flex items-center gap-2">
              <CryptoBadge networkId={currentNet.id} size="sm" />
              <span className="font-bold text-brand">{currentNet.fullPair || `${currentNet.token} | ${currentNet.shortNetwork}`}</span>
            </div>
          </div>

          {/* Warning Banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning-soft p-3 text-xs text-warning shadow-xs">
            <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-warning/15 font-bold text-warning text-[11px]" aria-hidden="true">
              !
            </span>
            <p className="leading-relaxed font-medium">
              {t("Send only {token} on {network}. Sending other coins may result in loss of funds.", {
                token: currentNet.token,
                network: currentNet.networkName,
              })}
            </p>
          </div>
        </div>

        {/* STEP 4: Paste your transaction hash */}
        <div className="border-t border-border/60 pt-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
              4
            </span>
            <div>
              <h3 className="font-bold text-sm sm:text-base text-ink">{t("Paste your transaction hash")}</h3>
              <p className="text-xs text-muted font-normal">
                {t("Transaction hash ({network})", { network: currentNet.shortNetwork })}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            {isDemo && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-ink shadow-xs mb-2">
                <div className="flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                  <span>💡</span>
                  <span>{t("Testing Mode")}</span>
                </div>
                <p className="text-muted leading-relaxed">
                  {t("Type anything in this box, it will be accepted because this is for testing purposes, not a real purchase.")}
                </p>
              </div>
            )}

            <div className="flex items-center rounded-xl border border-border bg-bg px-3 py-2.5 transition-all focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20">
              <svg className="h-4 w-4 text-muted pe-1.5 flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
              <input
                type="text"
                value={txHash}
                onChange={(e) => {
                  setTxHash(e.target.value.trim());
                  setError("");
                }}
                placeholder={isDemo ? t("Type anything in this box and click Confirm…") : isLtcSelected ? t("Paste 64-character Litecoin TxID…") : "0x…"}
                className="w-full bg-transparent font-mono text-xs font-medium text-ink outline-none placeholder:text-muted"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                disabled={busy || timeExpired || Boolean(awaitingConf)}
                aria-label={t("Transaction hash")}
              />
            </div>
            <p className="text-[11px] text-muted">
              {isDemo
                ? t("No real funds required. Any sample hash or text will complete the demo order.")
                : t("After sending, copy the transaction hash (TxID) from your wallet or exchange.")}
            </p>
          </div>

          {awaitingConf && (
            <div className="rounded-xl border border-brand/30 bg-brand-soft p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-brand">
                  <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand border-t-transparent flex-shrink-0" />
                  <span>{t("Litecoin transaction detected!")}</span>
                </div>
                <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono font-bold text-brand border border-brand/20" dir="ltr">
                  {awaitingConf.confirmations}/{awaitingConf.required_confirmations}
                </span>
              </div>
              <p className="text-ink/80 leading-relaxed">
                {t("Waiting for {req} blockchain confirmation(s) (~1–5 minutes). Checking automatically every 15s — your order is locked and will deliver as soon as confirmed.", {
                  req: awaitingConf.required_confirmations,
                })}
              </p>
            </div>
          )}

          {error && <Alert variant="error">{error}</Alert>}

          <button
            type="button"
            onClick={submitPayment}
            disabled={!txHash || busy || timeExpired || (isLtcSelected && !isDemo && !ltcQuote.ltc_amount)}
            className="w-full rounded-2xl bg-brand hover:bg-brand-hover text-white font-bold py-3.5 px-4 shadow-md shadow-brand/25 flex items-center justify-center gap-2 text-sm sm:text-base transition-all disabled:opacity-50 active:scale-[0.99]"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-white flex-shrink-0">
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <span>
              {busy
                ? isDemo
                  ? t("Verifying demo order…")
                  : t("Checking the blockchain…")
                : awaitingConf
                ? t("Check Confirmation Status Now")
                : isDemo
                ? t("Confirm Test Order")
                : t("Confirm Payment")}
            </span>
          </button>

          {/* Need help? Contact us on Telegram */}
          <div className="flex items-center justify-center gap-1.5 text-xs text-muted pt-1">
            <svg
              className="h-3.5 w-3.5 text-muted shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
            </svg>
            <span>{t("Need help?")}</span>
            <a
              href={telegramLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
            >
              <span>{t("Contact us on Telegram")}</span>
              <svg className="h-3.5 w-3.5 text-[#229ED9] shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M21.9 4.6 18.7 19.7c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.6 13.5 1.9 12c-1-.3-1-1 .2-1.5L20.4 3.4c.9-.3 1.6.2 1.5 1.2z" />
              </svg>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function describeError(t, code, data) {
  switch (code) {
    case "too_many_attempts":
      return t("Too many wrong transaction hashes. Please wait {n} minute(s) and double-check the hash before trying again.", {
        n: Math.max(1, Math.ceil(((data && data.retry_after) || 120) / 60)),
      });
    case "not_found_yet":
      return t("That transaction isn't visible on-chain yet — wait a bit and try again.");
    case "chain_lookup_failed":
      return t("Couldn't reach the blockchain right now — try again in a moment.");
    case "tx_failed":
      return t("That transaction failed on-chain — it never went through.");
    case "wrong_recipient":
      return t("That transaction wasn't a valid transfer to our wallet in the expected token or network.");
    case "amount_too_low":
      return t("The amount received doesn't match the order total.");
    case "awaiting_confirmations":
      return t("Payment seen, waiting for blockchain confirmations — we'll finish automatically.");
    case "ltc_not_configured":
    case "ltc_wallet_missing":
      return t("Litecoin payments are temporarily unavailable. Please choose USDT or USDC.");
    case "ltc_price_unavailable":
    case "ltc_quote_missing":
      return t("Couldn't lock Litecoin exchange rate right now — please try again.");
    case "invalid_tx_hash":
      return t("That transaction hash format looks invalid. Double-check and paste the full TxID.");
    case "tx_already_used":
      return t("That transaction hash was already used on another order.");
    case "insufficient_balance":
      return t("Not enough wallet balance for this order.");
    case "out_of_stock_refund_pending":
      return t("Sold out at the last moment — your payment will be refunded manually, sorry.");
    case "fulfillment_uncertain_pending_review":
      return t("Payment received — we're double-checking delivery, this may take a few minutes.");
    case "fulfillment_uncertain_pending_review_refunded":
      return t("Delivery could not be completed at this time — your wallet balance has been refunded automatically.");
    case "fulfillment_failed_refund_pending":
      return t("Order placed but delivery failed — your payment will be refunded. Please contact support.");
    case "fulfillment_failed_please_contact_support":
      return t("An unexpected error occurred. Your balance has been refunded automatically. Please contact support if it doesn't appear.");
    case "out_of_stock_refund_pending_refunded":
      return t("Sold out at the last moment — your wallet balance has been refunded automatically.");
    case "fulfillment_failed_refund_pending_refunded":
      return t("Delivery failed — your wallet balance has been refunded automatically.");
    case "order_not_available":
      return t("This order is no longer available for payment. Please refresh and try again.");
    case "stock_check_failed":
      return data?.message || t("Unable to verify supplier stock right now. Please try again shortly.");
    case "supplier_balance_limit":
      return data?.message || (data?.max_qty > 0
        ? t("You can order up to {n}B tokens right now. Please lower your quantity.", { n: data.max_qty })
        : t("This product is temporarily unavailable. Please try again later."));
    default:
      return code ? code.replaceAll("_", " ") : t("Something went wrong. Please try again.");
  }
}
