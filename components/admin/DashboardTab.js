import StatCard from "./StatCard";
import { FormInput } from "../ui/FormInput";
import { PrimaryButton } from "../ui/Button";
import SectionHeading from "../ui/SectionHeading";
import BalanceMessage from "./BalanceMessage";

const SUPPLIER_NAMES = {
  digitrust: "DigiTrust",
  xpro: "XPro",
  emstore: "EM Store",
  shotix: "Shotix",
  tunvn: "TunVN",
  ppure: "Ppure Store",
  satu: "Satu Digital",
};
function supplierName(id) {
  return (
    SUPPLIER_NAMES[id] ||
    (id.startsWith("c_")
      ? id.slice(2).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      : id)
  );
}

const SUPPLIER_ICONS = {
  digitrust: { icon: "🏛", tint: "bg-blue-500/10 text-blue-600" },
  xpro: { icon: "★", tint: "bg-purple-500/10 text-purple-600" },
  emstore: { icon: "🛒", tint: "bg-emerald-500/10 text-emerald-600" },
  shotix: { icon: "⚡", tint: "bg-amber-500/10 text-amber-600" },
  tunvn: { icon: "🛡", tint: "bg-teal-500/10 text-teal-600" },
  ppure: { icon: "💎", tint: "bg-rose-500/10 text-rose-600" },
  satu: { icon: "🌊", tint: "bg-orange-500/10 text-orange-600" },
};
const DEFAULT_ICON = { icon: "⚪", tint: "bg-brand-soft text-brand" };

function SyncAndBalancesPanel({
  dashboard,
  syncing,
  syncMessage,
  runManualSync,
  onRefresh,
  refreshing,
}) {
  const suppliers = dashboard
    ? [
        dashboard.digitrust && { id: "digitrust", ...dashboard.digitrust },
        dashboard.xpro && { id: "xpro", ...dashboard.xpro },
        dashboard.emstore && { id: "emstore", ...dashboard.emstore },
        dashboard.shotix && { id: "shotix", ...dashboard.shotix },
        dashboard.tunvn && { id: "tunvn", ...dashboard.tunvn },
        dashboard.ppure && { id: "ppure", ...dashboard.ppure },
        dashboard.satu && { id: "satu", ...dashboard.satu },
      ].filter(Boolean)
    : [];

  const totalBalance = suppliers.reduce(
    (sum, s) =>
      !s.error && s.balance !== null && s.balance !== undefined
        ? sum + Number(s.balance)
        : sum,
    0
  );
  const lowCount = suppliers.filter((s) => !s.error && s.low).length;
  const errCount = suppliers.filter((s) => Boolean(s.error)).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
      {/* Compact toolbar combining Sync + Supplier Balances header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-bg/60 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2 className="text-sm font-bold tracking-tight text-ink sm:text-base">
            Supplier Balances &amp; Sync
          </h2>
          {suppliers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-xs font-semibold text-ink"
                dir="ltr"
                title="Combined balance across configured suppliers"
              >
                <span className="font-sans text-[10px] font-medium uppercase text-muted">
                  Total
                </span>
                ${totalBalance.toFixed(2)}
              </span>
              {lowCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">
                  {lowCount} low
                </span>
              )}
              {errCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger">
                  {errCount} error
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          {suppliers.length > 0 && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink shadow-xs transition hover:border-brand-light hover:bg-brand-soft/50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px] sm:flex-none"
              title="Refresh supplier balances"
            >
              <span className={refreshing ? "animate-spin" : ""} aria-hidden="true">
                ↻
              </span>
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          )}
          <PrimaryButton
            onClick={runManualSync}
            disabled={syncing}
            className="min-h-[44px] flex-1 whitespace-nowrap px-3.5 py-1.5 text-xs sm:min-h-[36px] sm:flex-none sm:text-sm"
          >
            {syncing ? "Syncing…" : "Sync products"}
          </PrimaryButton>
        </div>
      </div>

      {syncMessage && (
        <div className="px-3.5 pt-3 sm:px-4">
          <SyncResult result={syncMessage} />
        </div>
      )}

      {suppliers.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-3 lg:grid-cols-4 sm:p-4">
          {suppliers.map((s) => {
            const ic = SUPPLIER_ICONS[s.id] || DEFAULT_ICON;
            const name = supplierName(s.id);
            const hasBalance = s.balance !== null && s.balance !== undefined;
            const cardTone = s.error
              ? "border-danger/35 bg-danger-soft/35"
              : s.low
              ? "border-warning/35 bg-warning-soft/35 hover:border-warning/60"
              : "border-border bg-surface hover:border-brand-light/70";

            return (
              <div
                key={s.id}
                className={`flex min-w-0 flex-col justify-between gap-2 rounded-xl border p-2.5 transition-colors sm:p-3 ${cardTone}`}
              >
                <div className="flex min-w-0 items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm ${ic.tint}`}
                      aria-hidden="true"
                    >
                      {ic.icon}
                    </span>
                    <p
                      className="truncate text-xs font-bold tracking-tight text-ink"
                      title={name}
                    >
                      {name}
                    </p>
                  </div>
                  {s.error ? (
                    <span className="shrink-0 rounded-full bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger">
                      Err
                    </span>
                  ) : hasBalance ? (
                    s.low ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning"
                        title="Low balance"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-warning" />
                        Low
                      </span>
                    ) : (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] font-semibold text-success"
                        title="Healthy balance"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                        OK
                      </span>
                    )
                  ) : null}
                </div>

                {s.error ? (
                  <p
                    className="truncate text-[11px] font-medium text-danger"
                    title={s.error}
                  >
                    {s.error}
                  </p>
                ) : hasBalance ? (
                  <div
                    className="flex items-baseline justify-between gap-1.5"
                    dir="ltr"
                  >
                    <span className="font-mono text-base font-bold tracking-tight text-ink sm:text-[17px]">
                      ${Number(s.balance).toFixed(2)}
                    </span>
                    <span className="text-[10px] font-semibold uppercase text-muted">
                      USDT
                    </span>
                  </div>
                ) : (
                  <p className="font-mono text-sm text-muted" dir="ltr">
                    —
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SyncResult({ result }) {
  if (!result) return null;
  if (!result.ok) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5">
        <span className="text-sm" aria-hidden="true">
          ❌
        </span>
        <p className="text-xs font-medium text-danger sm:text-sm">
          Sync failed: {result.error}
        </p>
      </div>
    );
  }
  const supplierEntries = Object.entries(result.suppliers || {});
  return (
    <div className="rounded-xl border border-success/25 bg-success-soft px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="text-sm" aria-hidden="true">
          ✅
        </span>
        <span className="text-xs font-semibold text-success sm:text-sm">
          {result.synced} products synced
        </span>
        <span className="text-xs text-success/80">
          {result.updated} updated
          {result.newProducts > 0 && (
            <>
              {" "}
              · <span className="font-semibold">{result.newProducts} new</span>
            </>
          )}
        </span>
      </div>
      {supplierEntries.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {supplierEntries.map(([id, v]) => (
            <span
              key={id}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                v.ok
                  ? "bg-surface/80 text-success ring-1 ring-success/20"
                  : "bg-danger-soft text-danger ring-1 ring-danger/20"
              }`}
            >
              {v.ok ? "✓" : "✗"} {supplierName(id)}: {v.ok ? v.count : v.error}
              {v.ok && v.hint && <span className="opacity-70"> ({v.hint})</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DashboardTab({
  dashboard,
  syncing,
  syncMessage,
  runManualSync,
  adjEmail,
  setAdjEmail,
  adjAmount,
  setAdjAmount,
  adjReason,
  setAdjReason,
  adjMessage,
  adjResult,
  submitAdjustment,
  onRefreshBalances,
  refreshingBalances,
}) {
  return (
    <div className="max-w-6xl space-y-6">
      <SyncAndBalancesPanel
        dashboard={dashboard}
        syncing={syncing}
        syncMessage={syncMessage}
        runManualSync={runManualSync}
        onRefresh={onRefreshBalances}
        refreshing={refreshingBalances}
      />

      {dashboard && (
        <section>
          <SectionHeading title="Sales" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard
              label="Orders delivered"
              value={dashboard.sales.ordersDelivered}
            />
            <StatCard
              label="Total sales"
              value={`$${dashboard.sales.totalSales.toFixed(2)}`}
            />
            <StatCard
              label="Supplier cost"
              value={`$${dashboard.sales.totalCost.toFixed(2)}`}
            />
            <StatCard
              label="Profit"
              value={`$${dashboard.sales.profit.toFixed(2)}`}
            />
          </div>
          <p className="mt-2 text-xs text-muted">
            Cost is the supplier price recorded when each order was placed, so it
            doesn&apos;t change when prices change later. Orders from before this
            was tracked use the price at the time of the update.
          </p>
        </section>
      )}

      <section>
        <SectionHeading title="Manual wallet credit / debit" />
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.4fr_auto] lg:items-center">
            <FormInput
              value={adjEmail}
              onChange={(e) => setAdjEmail(e.target.value)}
              placeholder="Customer email"
            />
            <FormInput
              value={adjAmount}
              onChange={(e) => setAdjAmount(e.target.value)}
              type="number"
              step="0.01"
              placeholder="Amount (negative to debit)"
              className="font-mono"
            />
            <FormInput
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Reason (required)"
            />
            <PrimaryButton
              onClick={submitAdjustment}
              disabled={!adjEmail || !adjAmount || !adjReason}
              className="min-h-[44px] w-full whitespace-nowrap px-5 lg:w-auto"
            >
              Apply
            </PrimaryButton>
          </div>
          {adjMessage && <p className="mt-2.5 text-sm text-muted">{adjMessage}</p>}
        </div>
        {adjResult && (
          <div className="mt-3 max-w-md">
            <BalanceMessage result={adjResult} />
          </div>
        )}
      </section>
    </div>
  );
}
