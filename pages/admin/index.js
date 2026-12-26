import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { supabase } from "../../lib/supabaseClient";
import AdminLayout, { ADMIN_TAB_IDS } from "../../components/admin/AdminLayout";
import { LoadingState } from "../../components/ui/States";

const TabLoading = () => <LoadingState label="Loading section…" />;

const DashboardTab = dynamic(() => import("../../components/admin/DashboardTab"), { ssr: false, loading: TabLoading });
const ProductsHub = dynamic(() => import("../../components/admin/ProductsHub"), { ssr: false, loading: TabLoading });
const ManualProductsTab = dynamic(() => import("../../components/admin/ManualProductsTab"), { ssr: false, loading: TabLoading });
const OrdersTab = dynamic(() => import("../../components/admin/OrdersTab"), { ssr: false, loading: TabLoading });
const DepositsTab = dynamic(() => import("../../components/admin/DepositsTab"), { ssr: false, loading: TabLoading });
const CouponsTab = dynamic(() => import("../../components/admin/CouponsTab"), { ssr: false, loading: TabLoading });
const ReferralsHub = dynamic(() => import("../../components/admin/ReferralsHub"), { ssr: false, loading: TabLoading });
const CustomerInboxHub = dynamic(() => import("../../components/admin/CustomerInboxHub"), { ssr: false, loading: TabLoading });
const WithdrawalsTab = dynamic(() => import("../../components/admin/WithdrawalsTab"), { ssr: false, loading: TabLoading });
const PricingTab = dynamic(() => import("../../components/admin/PricingTab"), { ssr: false, loading: TabLoading });
const SuppliersHub = dynamic(() => import("../../components/admin/SuppliersHub"), { ssr: false, loading: TabLoading });
const StatsTab = dynamic(() => import("../../components/admin/StatsTab"), { ssr: false, loading: TabLoading });
const SettingsTab = dynamic(() => import("../../components/admin/SettingsTab"), { ssr: false, loading: TabLoading });
const ManualDeliverModal = dynamic(() => import("../../components/admin/ManualDeliverModal"), { ssr: false });
const ReconcileModal = dynamic(() => import("../../components/admin/ReconcileModal"), { ssr: false });

// Preserve legacy direct hash links after merging sidebar tabs
const LEGACY_HASH_MAP = {
  "referral-costs": { tab: "referrals", sub: "costs" },
  apis: { tab: "suppliers", sub: "apis" },
  aitext: { tab: "products", sub: "aitext" },
  support: { tab: "inbox", sub: "support" },
  messages: { tab: "inbox", sub: "messages" },
  feedback: { tab: "inbox", sub: "feedback" },
  debug: { tab: "deposits", sub: "debug" },
};

function resolveHashTarget(rawHash) {
  const hash = (rawHash || "").replace(/^#/, "");
  if (LEGACY_HASH_MAP[hash]) return LEGACY_HASH_MAP[hash];
  if (ADMIN_TAB_IDS.includes(hash)) return { tab: hash, sub: null };
  return { tab: "dashboard", sub: null };
}

export default function Admin() {
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [refreshingOrders, setRefreshingOrders] = useState(false);
  const loadedRef = useRef({ products: false, orders: false, manual: false, settings: false });
  const [tab, setTabState] = useState("dashboard");
  const [subHint, setSubHint] = useState({ tab: null, sub: null, seq: 0 });
  // Keep the open section in the URL (#orders …) so a refresh — or a
  // shared/bookmarked link — returns to the same page, with no storage
  // or server involved.
  const setTab = (id) => {
    setTabState(id);
    setSubHint((prev) => ({ tab: id, sub: null, seq: prev.seq }));
    try {
      window.history.replaceState(null, "", `#${id}`);
    } catch {}
  };
  const [sortAvailableFirst, setSortAvailableFirst] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  // all | live | hidden
  const [productView, setProductView] = useState("all");
  // "all" | supplier id e.g. "digitrust" | "shotix"
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [dashboard, setDashboard] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [refreshingBalances, setRefreshingBalances] = useState(false);

  // Wallet adjustment form
  const [adjEmail, setAdjEmail] = useState("");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjMessage, setAdjMessage] = useState("");
  const [adjResult, setAdjResult] = useState(null);

  // DigiTrust reconciliation
  const [digitrustOrders, setDigitrustOrders] = useState(null);
  const [reconcileOrder, setReconcileOrder] = useState(null);

  // Manual products
  const [manualProducts, setManualProducts] = useState([]);
  const [manualForm, setManualForm] = useState(emptyManualForm());
  const [manualMessage, setManualMessage] = useState("");
  const [boxesVersion, setBoxesVersion] = useState(0); // bumps to refresh the boxes list

  // Manual delivery modal (replaces the old prompt())
  const [deliverOrder, setDeliverOrder] = useState(null);

  // Site settings
  const [whatsappLink, setWhatsappLink] = useState("");
  const [channelType, setChannelType] = useState("whatsapp");
  const [buyModalTicker, setBuyModalTicker] = useState("");
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [restrictEmailDomains, setRestrictEmailDomains] = useState(true);
  const [referralEnabled, setReferralEnabled] = useState(true);
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [telegramEnabled, setTelegramEnabled] = useState(true);
  const [notice, setNotice] = useState({ enabled: false, title: "", message: "", button_label: "", button_url: "" });
  const [settingsMessage, setSettingsMessage] = useState("");

  async function loadSettings() {
    loadedRef.current.settings = true;
    const res = await fetch("/api/admin/settings");
    const data = await res.json();
    if (data.success) {
      setWhatsappLink(data.whatsapp_link || "");
      setChannelType(data.channel_type === "telegram" ? "telegram" : "whatsapp");
      setBuyModalTicker(data.buy_modal_ticker || "");
      setGoogleAuthEnabled(Boolean(data.google_auth_enabled));
      setRestrictEmailDomains(data.restrict_email_domains !== false);
      setReferralEnabled(data.referral_enabled !== false);
      setTelegramBotToken(data.telegram_bot_token || "");
      setTelegramChatId(data.telegram_chat_id || "");
      setTelegramEnabled(data.telegram_notifications_enabled !== false);
      if (data.notice) setNotice(data.notice);
    }
  }

  async function saveSettings() {
    setSettingsMessage("");
    const res = await fetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        whatsapp_link: whatsappLink,
        channel_type: channelType,
        buy_modal_ticker: buyModalTicker,
        google_auth_enabled: googleAuthEnabled,
        restrict_email_domains: restrictEmailDomains,
        referral_enabled: referralEnabled,
        telegram_bot_token: telegramBotToken,
        telegram_chat_id: telegramChatId,
        telegram_notifications_enabled: telegramEnabled,
        notice,
      }),
    });
    const data = await res.json();
    setSettingsMessage(
      data.success
        ? "Saved."
        : {
            invalid_url: "Failed: that isn't a valid link (it must start with https://).",
            link_not_telegram: "Failed: this is not a Telegram link — use a t.me link, or switch the dropdown to WhatsApp.",
            invalid_notice_url: "Failed: the notice button link must start with https://",
            link_not_whatsapp: "Failed: this is not a WhatsApp link — use a chat.whatsapp.com / wa.me link, or switch the dropdown to Telegram.",
          }[data.error] || `Failed: ${data.error}`
    );
  }

  function emptyManualForm() {
    return {
      id: null,
      title: "",
      slug: "",
      warranty: "",
      description: "",
      short_description: "",
      sell_price: "",
      cost_price: "",
      available_stock: "",
      requires_email: false,
      delivery: "Within 1-6 hours",
      delivery_badge: "auto",
      selected: true,
      is_out_of_stock: false,
      activation_field: "",
      activation_placeholder: "",
      image_url: "",
      category: "",
      featured: false,
      low_stock_threshold: "",
      min_order_qty: "",
      max_order_qty: "",
      auto_delivery: false,
      tunvn_buff: false,
      buff_provider: "",
      new_boxes: "",
      box_split: "separator",
      delivery_mode: "unique",
      shared_delivery_text: "",
      shared_unlimited: true,
    };
  }

  async function loadManualProducts() {
    loadedRef.current.manual = true;
    const res = await fetch("/api/admin/manual-products");
    const data = await res.json();
    if (data.success) setManualProducts(data.products);
  }

  async function saveManualProduct() {
    setManualMessage("");
    if (
      manualForm.auto_delivery &&
      manualForm.delivery_mode === "shared" &&
      manualForm.shared_unlimited === false &&
      (String(manualForm.available_stock).trim() === "" || !(Number(manualForm.available_stock) >= 0))
    ) {
      setManualMessage("Type the stock number, or tick Unlimited stock.");
      return;
    }
    const body = {
      ...(manualForm.id !== null ? { id: manualForm.id } : {}),
      title: manualForm.title,
      slug: manualForm.slug ? manualForm.slug.trim() : null,
      warranty: manualForm.warranty ? manualForm.warranty.trim() : null,
      description: manualForm.description,
      short_description: manualForm.short_description || null,
      sell_price: Number(manualForm.sell_price),
      cost_price: Number(manualForm.cost_price || 0),
      available_stock: Number(manualForm.available_stock),
      requires_email: manualForm.requires_email,
      delivery: manualForm.delivery,
      delivery_badge: manualForm.delivery_badge || "auto",
      selected: manualForm.selected,
      is_out_of_stock: Boolean(manualForm.is_out_of_stock),
      activation_field: manualForm.activation_field || null,
      activation_placeholder: manualForm.activation_placeholder || null,
      image_url: manualForm.image_url || null,
      category: manualForm.category || null,
      featured: Boolean(manualForm.featured),
      low_stock_threshold:
        manualForm.low_stock_threshold === "" ? null : Number(manualForm.low_stock_threshold),
      min_order_qty:
        manualForm.min_order_qty === "" ? null : Math.max(1, Math.floor(Number(manualForm.min_order_qty))),
      max_order_qty:
        manualForm.max_order_qty === "" ? null : Math.max(1, Math.floor(Number(manualForm.max_order_qty))),
      // Only sent when on (or when editing a product that has it), so
      // saving ordinary products works before migration_012 is run.
      // Same idea: only sent when on / was on, so saving works before migration 034 / 054.
      ...((manualForm.buff_provider || manualForm.tunvn_buff || manualForm._hadBuff)
        ? { tunvn_buff: Boolean(manualForm.buff_provider || manualForm.tunvn_buff) }
        : {}),
      ...((manualForm.buff_provider || manualForm._hadBuffProvider)
        ? { buff_provider: manualForm.buff_provider || null }
        : {}),
      ...(manualForm.auto_delivery || manualForm._hadAuto
        ? {
            auto_delivery: Boolean(manualForm.auto_delivery),
            new_boxes: manualForm.new_boxes,
            box_split: manualForm.box_split,
            // Only sent when "shared" (or switching away from it), so saving works before migration 053.
            ...(manualForm.delivery_mode === "shared" || manualForm._hadMode === "shared"
              ? {
                  delivery_mode: manualForm.delivery_mode || "unique",
                  shared_delivery_text: manualForm.shared_delivery_text || "",
                  // Only matters for "shared"; the stock number itself is sent as available_stock.
                  shared_unlimited: manualForm.shared_unlimited !== false,
                }
              : {}),
          }
        : {}),
    };
    const res = await fetch("/api/admin/manual-products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (data.success) {
      const isNew = manualForm.id === null;
      loadManualProducts();
      const added = data.added_boxes || 0;
      const boxNote = added ? ` Added ${added} box${added === 1 ? "" : "es"}.` : "";
      if (manualForm.auto_delivery && data.product) {
        // Stay in edit mode so more stock can be pasted in straight away.
        setManualMessage((isNew ? "Created." : "Saved.") + boxNote);
        setBoxesVersion((v) => v + 1);
        editManualProduct({ ...data.product, shared_delivery_text: manualForm.shared_delivery_text });
      } else {
        setManualMessage(isNew ? "Created." : "Updated.");
        setManualForm(emptyManualForm());
      }
    } else {
      setManualMessage(`Failed: ${data.error}`);
    }
  }

  function editManualProduct(p) {
    setManualForm({
      id: p.id,
      title: p.title,
      slug: p.slug || "",
      warranty: p.warranty || "",
      description: p.description || "",
      short_description: p.short_description || "",
      sell_price: p.sell_price,
      cost_price: p.cost_price,
      available_stock: p.available_stock,
      requires_email: p.requires_email,
      delivery: p.delivery || "",
      delivery_badge: p.delivery_badge || (p.auto_delivery ? "auto" : "manual"),
      selected: p.selected,
      is_out_of_stock: Boolean(p.is_out_of_stock),
      activation_field: p.activation_field || "",
      activation_placeholder: p.activation_placeholder || "",
      image_url: p.image_url || "",
      category: p.category || "",
      featured: Boolean(p.featured),
      low_stock_threshold: p.low_stock_threshold ?? "",
      min_order_qty: p.min_order_qty ?? "",
      max_order_qty: p.max_order_qty ?? "",
      auto_delivery: Boolean(p.auto_delivery),
      _hadAuto: Boolean(p.auto_delivery),
      tunvn_buff: Boolean(p.tunvn_buff || p.buff_provider),
      _hadBuff: Boolean(p.tunvn_buff || p.buff_provider),
      buff_provider: p.buff_provider || (p.tunvn_buff ? "tunvn" : ""),
      _hadBuffProvider: p.buff_provider || "",
      new_boxes: "",
      box_split: "separator",
      delivery_mode: p.delivery_mode === "shared" ? "shared" : "unique",
      _hadMode: p.delivery_mode === "shared" ? "shared" : "unique",
      shared_delivery_text: p.shared_delivery_text || "",
      shared_unlimited: p.shared_stock_limited !== true,
    });
  }

  async function bulkUpdateProducts(ids, patch) {
    await fetch("/api/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, ...patch }),
    });
    loadProducts();
  }

  async function bulkUpdateManualProducts(ids, patch) {
    await fetch("/api/admin/manual-products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, ...patch }),
    });
    loadManualProducts();
  }

  async function toggleManualDeliveryBadge(p) {
    const current = p.delivery_badge || (p.auto_delivery ? "auto" : "manual");
    const next = current === "auto" ? "manual" : "auto";
    await fetch("/api/admin/manual-products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, delivery_badge: next }),
    });
    loadManualProducts();
  }

  async function archiveManualProduct(id) {
    if (!confirm("Archive this product? It will stop showing on the storefront (existing orders are kept.)")) return;
    await fetch("/api/admin/manual-products", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    loadManualProducts();
  }

  async function deliverManualOrder() {
    loadOrders();
    setDeliverOrder(null);
  }

  function ensureTabData(targetTab) {
    if (targetTab === "products" && !loadedRef.current.products) loadProducts();
    else if (targetTab === "manual" && !loadedRef.current.manual) loadManualProducts();
    else if (targetTab === "orders" && !loadedRef.current.orders) loadOrders();
    else if (targetTab === "settings" && !loadedRef.current.settings) loadSettings();
    else if (targetTab === "coupons") {
      if (!loadedRef.current.products) loadProducts();
      if (!loadedRef.current.manual) loadManualProducts();
    }
  }

  useEffect(() => {
    const initial = resolveHashTarget(window.location.hash);
    const initialTab = initial.tab;
    setTabState(initialTab);
    if (initial.sub) {
      setSubHint((prev) => ({ tab: initialTab, sub: initial.sub, seq: prev.seq + 1 }));
    }
    const onHash = () => {
      const next = resolveHashTarget(window.location.hash);
      setTabState(next.tab);
      if (next.sub) {
        setSubHint((prev) => ({ tab: next.tab, sub: next.sub, seq: prev.seq + 1 }));
      }
    };
    window.addEventListener("hashchange", onHash);

    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        window.location.href = "/login";
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("is_admin")
        .eq("id", session.user.id)
        .single();
      if (!profile?.is_admin) {
        setChecking(false);
        return;
      }
      setAllowed(true);
      setChecking(false);
      // Load cached summary header + ONLY the currently active tab's data
      loadDashboard();
      ensureTabData(initialTab);
    })();

    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (allowed) ensureTabData(tab);
  }, [allowed, tab]);

  async function loadDashboard() {
    const res = await fetch("/api/admin/dashboard");
    const data = await res.json();
    if (data.success) setDashboard(data);
  }

  async function refreshBalances() {
    setRefreshingBalances(true);
    try {
      const res = await fetch("/api/admin/dashboard?fresh=1");
      const data = await res.json();
      if (data.success) setDashboard(data);
    } finally {
      setRefreshingBalances(false);
    }
  }

  async function runManualSync() {
    setSyncing(true);
    setSyncMessage("");
    const res = await fetch("/api/admin/manual-sync", { method: "POST" });
    const data = await res.json();
    setSyncing(false);
    if (data.success) {
      setSyncMessage({
        ok: true,
        synced: data.synced,
        updated: data.updated ?? data.synced,
        newProducts: data.newProducts ?? 0,
        suppliers: data.suppliers || {},
      });
      loadProducts();
      loadDashboard();
    } else {
      setSyncMessage({ ok: false, error: data.error });
    }
  }

  async function submitAdjustment() {
    setAdjMessage("");
    setAdjResult(null);
    const res = await fetch("/api/admin/wallet-adjust", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: adjEmail,
        amount: Number(adjAmount),
        reason: adjReason,
      }),
    });
    const data = await res.json();
    if (data.success) {
      setAdjMessage("");
      setAdjResult({ email: adjEmail, amount: Number(adjAmount), balance: Number(data.balance) });
      setAdjEmail("");
      setAdjAmount("");
      setAdjReason("");
    } else {
      setAdjMessage(`Failed: ${data.error}`);
    }
  }

  async function loadDigitrustOrders(order) {
    // With an order: a short verdict for that order. Without: the raw recent list.
    const qs = order?.id ? `?order_id=${encodeURIComponent(order.id)}` : "";
    const res = await fetch(`/api/admin/digitrust-orders${qs}`);
    const data = await res.json();
    if (data.success) setDigitrustOrders(order?.id ? { check: data } : data.orders);
    else alert(`DigiTrust check failed: ${data.error || "unknown error"}`);
  }

  async function retrySupplierOrder(order) {
    const res = await fetch("/api/admin/suppliers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "retry_order", order_id: order.id }),
    });
    const data = await res.json();
    if (data.success) {
      alert(data.duplicate ? "Order was already placed at the supplier — delivery recovered." : "Delivered.");
    } else {
      alert(`Retry result: ${data.message || data.error}`);
    }
    loadOrders();
  }

  async function loadProducts() {
    loadedRef.current.products = true;
    const res = await fetch("/api/admin/products");
    const data = await res.json();
    if (data.success) setProducts(data.products);
  }

  async function loadOrders({ sync = false } = {}) {
    loadedRef.current.orders = true;
    if (sync) setRefreshingOrders(true);
    try {
      const res = await fetch(sync ? "/api/admin/orders?sync=1" : "/api/admin/orders");
      const data = await res.json();
      if (data.success) {
        setOrders(data.orders);
        setOrdersLoaded(true);
      }
    } finally {
      if (sync) setRefreshingOrders(false);
    }
  }

  async function updateProduct(id, patch) {
    const res = await fetch("/api/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    const data = await res.json().catch(() => ({ success: false, error: "bad_response" }));
    if (!data.success) {
      alert(`Failed to save: ${data.error || res.status}`);
    }
    loadProducts();
    return data;
  }

  async function setOrderStatus(id, status) {
    await fetch("/api/admin/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    loadOrders();
  }

  async function refundOrder(order) {
    const who = order.user_email || "the customer";
    const amount = Number(order.total || 0);
    const confirmPrompt =
      amount > 0
        ? `Cancel & refund $${amount.toFixed(2)} to ${who}'s wallet balance and mark order #${order.order_number} as refunded?`
        : `Cancel order #${order.order_number} and return redeemed gift box to ${who}?`;
    if (!confirm(confirmPrompt)) return;
    const res = await fetch("/api/admin/refund-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: order.id }),
    });
    const data = await res.json();
    alert(
      data.success
        ? `Refunded $${Number(data.refunded).toFixed(2)} to ${data.email || who}. New balance: $${Number(data.balance).toFixed(2)}.`
        : `Refund failed: ${
            {
              no_confirmed_payment: "no confirmed payment found for this order (nothing to return).",
              already_processed: "this order was already refunded.",
            }[data.error] || data.error
          }`
    );
    loadOrders();
  }

  async function deleteOrder(id) {
    if (!confirm("Permanently delete this order? This can't be undone.")) return;
    await fetch("/api/admin/orders", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    loadOrders();
  }

  // Unique suppliers from loaded products (for dynamic filter tabs)
  const supplierList = useMemo(() => {
    const seen = new Set();
    for (const p of products) {
      const id = p.active_supplier || p.provider;
      if (id && id !== "manual") seen.add(id);
      if (p.sources) for (const s of p.sources) seen.add(s.supplier);
    }
    return Array.from(seen).sort();
  }, [products]);

  const visibleProducts = useMemo(() => {
    let list = sortAvailableFirst
      ? [...products].sort((a, b) => b.available_stock - a.available_stock)
      : products;
    const q = productSearch.trim().toLowerCase();
    if (productView === "live") list = list.filter((p) => p.selected);
    if (productView === "hidden") list = list.filter((p) => !p.selected);
    if (supplierFilter !== "all") {
      list = list.filter((p) => {
        const id = p.active_supplier || p.provider;
        if (id === supplierFilter) return true;
        if (p.sources?.some((s) => s.supplier === supplierFilter)) return true;
        return false;
      });
    }
    if (q) list = list.filter((p) => p.title.toLowerCase().includes(q));
    return list;
  }, [products, sortAvailableFirst, productSearch, productView, supplierFilter]);

  const allAdminProducts = useMemo(() => {
    const map = new Map();
    for (const p of products || []) {
      if (p?.id != null) map.set(Number(p.id), p);
    }
    for (const p of manualProducts || []) {
      if (p?.id != null) map.set(Number(p.id), p);
    }
    return Array.from(map.values());
  }, [products, manualProducts]);

  const visibleOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        (o.products?.title || "").toLowerCase().includes(q) ||
        (o.user_email || "").toLowerCase().includes(q) ||
        (o.email || "").toLowerCase().includes(q) ||
        (o.activation_info || "").toLowerCase().includes(q) ||
        (o.tx_hash || "").toLowerCase().includes(q) ||
        String(o.failure_reason || "").toLowerCase().includes(q) ||
        String(o.supplier_order_id || o.digitrust_order_id || "").toLowerCase().includes(q) ||
        String(o.id || "").toLowerCase().includes(q) ||
        JSON.stringify(o.items || "").toLowerCase().includes(q) ||
        String(o.order_number || "").includes(q) ||
        o.status.toLowerCase().includes(q)
    );
  }, [orders, orderSearch]);

  const pendingManualCount = useMemo(
    () =>
      ordersLoaded
        ? orders.filter((o) => o.status === "awaiting_manual_fulfillment").length
        : (dashboard?.pendingManual ?? 0),
    [ordersLoaded, orders, dashboard?.pendingManual]
  );

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <LoadingState label="Checking access…" />
      </div>
    );
  }
  if (!allowed)
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-6">
        <p className="text-sm text-muted">This account doesn't have admin access.</p>
      </div>
    );

  return (
    <AdminLayout
      tab={tab}
      onTabChange={setTab}
      dashboard={dashboard}
      pendingManualCount={pendingManualCount}
    >
      {tab === "dashboard" && (
        <DashboardTab
          dashboard={dashboard}
          syncing={syncing}
          syncMessage={syncMessage}
          runManualSync={runManualSync}
          adjEmail={adjEmail}
          setAdjEmail={setAdjEmail}
          adjAmount={adjAmount}
          setAdjAmount={setAdjAmount}
          adjReason={adjReason}
          setAdjReason={setAdjReason}
          adjMessage={adjMessage}
          adjResult={adjResult}
          submitAdjustment={submitAdjustment}
          onRefreshBalances={refreshBalances}
          refreshingBalances={refreshingBalances}
        />
      )}

      {tab === "stats" && <StatsTab />}

      {tab === "deposits" && <DepositsTab subHint={subHint} />}

      {tab === "inbox" && (
        <CustomerInboxHub openTickets={dashboard?.openTickets || 0} subHint={subHint} />
      )}

      {tab === "withdrawals" && <WithdrawalsTab />}

      {tab === "pricing" && <PricingTab onChanged={loadProducts} />}

      {tab === "coupons" && (
        <CouponsTab products={allAdminProducts} />
      )}

      {tab === "referrals" && <ReferralsHub subHint={subHint} />}

      {tab === "products" && (
        <ProductsHub
          subHint={subHint}
          productSearch={productSearch}
          setProductSearch={setProductSearch}
          productView={productView}
          setProductView={setProductView}
          supplierFilter={supplierFilter}
          setSupplierFilter={setSupplierFilter}
          supplierList={supplierList}
          sortAvailableFirst={sortAvailableFirst}
          setSortAvailableFirst={setSortAvailableFirst}
          visibleProducts={visibleProducts}
          updateProduct={updateProduct}
          bulkUpdateProducts={bulkUpdateProducts}
        />
      )}

      {tab === "manual" && (
        <ManualProductsTab
          manualForm={manualForm}
          setManualForm={setManualForm}
          saveManualProduct={saveManualProduct}
          manualMessage={manualMessage}
          manualProducts={manualProducts}
          editManualProduct={editManualProduct}
          archiveManualProduct={archiveManualProduct}
          resetManualForm={() => setManualForm(emptyManualForm())}
          bulkUpdateManualProducts={bulkUpdateManualProducts}
          reloadManualProducts={loadManualProducts}
          boxesVersion={boxesVersion}
          onToggleDeliveryBadge={toggleManualDeliveryBadge}
        />
      )}

      {tab === "suppliers" && <SuppliersHub onChanged={loadProducts} subHint={subHint} />}

      {tab === "orders" && (
        <OrdersTab
          orderSearch={orderSearch}
          setOrderSearch={setOrderSearch}
          digitrustOrders={digitrustOrders}
          setDigitrustOrders={setDigitrustOrders}
          visibleOrders={visibleOrders}
          setOrderStatus={setOrderStatus}
          deleteOrder={deleteOrder}
          onRefund={refundOrder}
          onDeliverManual={(order) => setDeliverOrder(order)}
          onCheckDigitrust={loadDigitrustOrders}
          onReconcileDelivered={(order) => setReconcileOrder(order)}
          onRetrySupplier={retrySupplierOrder}
          onRefresh={() => loadOrders({ sync: true })}
          onReload={() => loadOrders()}
          refreshingOrders={refreshingOrders}
        />
      )}

      {tab === "settings" && (
        <SettingsTab
          whatsappLink={whatsappLink}
          channelType={channelType}
          setChannelType={setChannelType}
          setWhatsappLink={setWhatsappLink}
          buyModalTicker={buyModalTicker}
          setBuyModalTicker={setBuyModalTicker}
          notice={notice}
          setNotice={setNotice}
          googleAuthEnabled={googleAuthEnabled}
          setGoogleAuthEnabled={setGoogleAuthEnabled}
          restrictEmailDomains={restrictEmailDomains}
          setRestrictEmailDomains={setRestrictEmailDomains}
          referralEnabled={referralEnabled}
          setReferralEnabled={setReferralEnabled}
          telegramBotToken={telegramBotToken}
          setTelegramBotToken={setTelegramBotToken}
          telegramChatId={telegramChatId}
          setTelegramChatId={setTelegramChatId}
          telegramEnabled={telegramEnabled}
          setTelegramEnabled={setTelegramEnabled}
          saveSettings={saveSettings}
          settingsMessage={settingsMessage}
        />
      )}

      {deliverOrder && (
        <ManualDeliverModal
          order={deliverOrder}
          onClose={() => setDeliverOrder(null)}
          onDelivered={deliverManualOrder}
        />
      )}

      {reconcileOrder && (
        <ReconcileModal
          order={reconcileOrder}
          onClose={() => setReconcileOrder(null)}
          onResolved={() => {
            setReconcileOrder(null);
            loadOrders();
          }}
        />
      )}
    </AdminLayout>
  );
}
