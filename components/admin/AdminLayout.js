import SEO from "../SEO";

// Sidebar groups on desktop; the same items become a scrollable chip bar
// on phones. `id`s double as the URL hash (#orders) so refresh keeps
// the open page.
const GROUPS = [
  {
    label: "Overview",
    items: [
      { id: "dashboard", label: "Dashboard", icon: "📊" },
      { id: "stats", label: "Statistics", icon: "📈" },
    ],
  },
  {
    label: "Catalog",
    items: [
      { id: "products", label: "Products", icon: "🛍️" },
      { id: "manual", label: "Manual products", icon: "✍️" },
      { id: "suppliers", label: "Suppliers & APIs", icon: "🔗" },
      { id: "pricing", label: "Pricing & profit", icon: "💰" },
    ],
  },
  {
    label: "Sales",
    items: [
      { id: "orders", label: "Orders", icon: "📦" },
      { id: "deposits", label: "Deposits", icon: "💳" },
      { id: "coupons", label: "Coupons", icon: "🎟️" },
      { id: "referrals", label: "Referrals", icon: "🎁" },
      { id: "withdrawals", label: "Withdrawals", icon: "💸" },
    ],
  },
  {
    label: "Support & tools",
    items: [
      { id: "inbox", label: "Customer Inbox", icon: "🎧" },
      { id: "settings", label: "Settings", icon: "⚙️" },
    ],
  },
];

const ALL = GROUPS.flatMap((g) => g.items);
export const ADMIN_TAB_IDS = ALL.map((t) => t.id);

export default function AdminLayout({ tab, onTabChange, dashboard, pendingManualCount, children }) {
  const badge = (id) =>
    id === "orders" && pendingManualCount > 0
      ? pendingManualCount
      : id === "inbox" && dashboard?.openTickets > 0
      ? dashboard.openTickets
      : id === "withdrawals" && dashboard?.pendingWithdrawals > 0
      ? dashboard.pendingWithdrawals
      : 0;
  const supplierList = dashboard
    ? [
        dashboard.digitrust,
        dashboard.xpro,
        dashboard.emstore,
        dashboard.shotix,
        dashboard.tunvn,
        dashboard.ppure,
        dashboard.satu,
      ].filter(Boolean)
    : [];
  const totalBalance = supplierList.reduce(
    (sum, s) =>
      !s.error && s.balance !== null && s.balance !== undefined
        ? sum + Number(s.balance)
        : sum,
    0
  );
  const lowCount = supplierList.filter((s) => !s.error && s.low).length;
  const errCount = supplierList.filter((s) => Boolean(s.error)).length;
  const hasSupplierAlert = lowCount > 0 || errCount > 0;

  return (
    <div className="min-h-screen bg-bg font-body text-ink">
      <SEO title="Admin" path="/admin" noindex />

      <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="/" className="flex items-center gap-2.5" aria-label="Open storefront">
            <img
              src="/logo-mark.png"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 flex-none rounded-xl object-cover shadow-card"
              loading="eager"
              decoding="async"
            />
            <span className="text-base font-semibold tracking-tight text-ink">
              DigiVerse <span className="font-normal text-muted">Admin</span>
            </span>
          </a>
          {dashboard && supplierList.length > 0 && (
            <button
              type="button"
              onClick={() => onTabChange("dashboard")}
              title="Open Dashboard to view individual supplier balances"
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                errCount > 0
                  ? "border-danger/30 bg-danger-soft text-danger hover:border-danger/50"
                  : lowCount > 0
                  ? "border-warning/30 bg-warning-soft text-warning hover:border-warning/50"
                  : "border-border bg-brand-soft text-brand-dark hover:border-brand-light"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  errCount > 0 ? "bg-danger" : lowCount > 0 ? "bg-warning" : "bg-success"
                }`}
                aria-hidden="true"
              />
              <span className="font-mono" dir="ltr">
                ${totalBalance.toFixed(2)}
              </span>
              {errCount > 0 && (
                <span className="rounded-full bg-danger/15 px-1.5 py-0.5 text-[10px] font-bold">
                  {errCount} err
                </span>
              )}
              {lowCount > 0 && (
                <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold">
                  {lowCount} low
                </span>
              )}
              {!hasSupplierAlert && dashboard.lastSync && (
                <span className="hidden text-[11px] font-normal text-muted sm:inline">
                  · Synced {new Date(dashboard.lastSync).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Phones / small screens: one scrollable row of chips */}
        <nav className="flex gap-2 overflow-x-auto px-4 pb-3 lg:hidden" aria-label="Admin sections">
          {ALL.map((t) => (
            <button
              key={t.id}
              onClick={() => onTabChange(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`flex min-h-[44px] flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
                tab === t.id
                  ? "border-brand bg-brand text-white"
                  : "border-border bg-surface text-muted hover:text-ink"
              }`}
            >
              <span aria-hidden="true">{t.icon}</span>
              {t.label}
              {badge(t.id) > 0 && (
                <span className="rounded-full bg-danger px-1.5 text-xs text-white">{badge(t.id)}</span>
              )}
            </button>
          ))}
        </nav>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Desktop sidebar */}
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-5" aria-label="Admin sections">
            {GROUPS.map((g) => (
              <div key={g.label}>
                <div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {g.label}
                </div>
                <ul className="space-y-0.5">
                  {g.items.map((t) => (
                    <li key={t.id}>
                      <button
                        onClick={() => onTabChange(t.id)}
                        aria-current={tab === t.id ? "page" : undefined}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                          tab === t.id
                            ? "bg-brand text-white shadow-card"
                            : "text-ink hover:bg-brand-soft"
                        }`}
                      >
                        <span aria-hidden="true" className="w-5 text-center">
                          {t.icon}
                        </span>
                        <span className="flex-1">{t.label}</span>
                        {badge(t.id) > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-xs ${
                              tab === t.id ? "bg-white/25" : "bg-danger text-white"
                            }`}
                          >
                            {badge(t.id)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0">{children}</main>
      </div>
    </div>
  );
}
