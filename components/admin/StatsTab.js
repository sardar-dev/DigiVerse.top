import { useEffect, useState } from "react";
import StatCard from "./StatCard";
import DataTable from "./DataTable";
import SectionHeading from "../ui/SectionHeading";
import { SecondaryButton } from "../ui/Button";
import BalanceMessage from "./BalanceMessage";
import UserLookup from "./UserLookup";
import { ErrorState, LoadingState } from "../ui/States";

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const pct = (part, total) => (total > 0 ? `${((part / total) * 100).toFixed(1)}%` : null);

function MetricCard({ label, value, sub, badge, accent = "neutral", icon }) {
  const styles =
    accent === "success"
      ? {
          card: "border-success/25 bg-gradient-to-b from-success-soft/40 to-surface hover:border-success/45",
          iconBox: "bg-success-soft text-success",
          value: "text-ink",
          badge: "bg-success-soft text-success",
        }
      : accent === "brand"
      ? {
          card: "border-brand/20 bg-gradient-to-b from-brand-soft/45 to-surface hover:border-brand/40",
          iconBox: "bg-brand-soft text-brand",
          value: "text-ink",
          badge: "bg-brand-soft text-brand-dark",
        }
      : {
          card: "border-border bg-surface hover:border-brand-light/70",
          iconBox: "bg-bg text-muted",
          value: "text-ink",
          badge: "bg-bg text-muted",
        };

  return (
    <div
      className={`group flex min-w-0 flex-col justify-between rounded-xl border p-3.5 shadow-card transition-colors sm:p-4 ${styles.card}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {icon && (
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${styles.iconBox}`}
              aria-hidden="true"
            >
              {icon}
            </span>
          )}
          <span className="truncate text-xs font-semibold text-muted">{label}</span>
        </div>
        {badge && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${styles.badge}`}
            dir="ltr"
          >
            {badge}
          </span>
        )}
      </div>

      <div
        className={`mt-2.5 font-mono text-xl font-bold tracking-tight sm:text-2xl ${styles.value}`}
        dir="ltr"
      >
        {value}
      </div>

      {sub && (
        <div className="mt-1 truncate text-[11px] font-medium text-muted" dir="ltr">
          {sub}
        </div>
      )}
    </div>
  );
}

// Loads only when this tab is opened (and on Refresh) — never polls.
export default function StatsTab() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  async function load() {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/admin/stats");
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "failed");
      setStats(data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (loading && !stats) return <LoadingState label="Loading statistics…" />;
  if (error && !stats)
    return <ErrorState title="Couldn't load statistics" onRetry={load} />;
  if (!stats) return null;

  const { users, orders, revenue, products, wallet } = stats;
  const statusRows = Object.entries(orders.byStatus).sort((a, b) => b[1] - a[1]);
  const monthly = orders.monthly || [];
  const maxMonthly = Math.max(1, ...monthly.map((m) => m.sales));
  const monthTotal = monthly.reduce(
    (t, m) => ({ orders: t.orders + m.orders, sales: t.sales + m.sales, profit: t.profit + m.profit }),
    { orders: 0, sales: 0, profit: 0 }
  );
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthLabel = (k) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;

  return (
    <div className="space-y-10">
      <SectionHeading
        title="Statistics"
        description={`Live from the database · updated ${new Date(
          stats.generatedAt
        ).toLocaleTimeString()}`}
        action={
          <SecondaryButton onClick={load} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </SecondaryButton>
        }
      />
      <UserLookup />
      {stats.truncated && (
        <p className="text-xs text-warning">
          Order stats are based on the most recent 10,000 orders only.
        </p>
      )}

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Users</h3>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Total users" value={users.total} />
          <StatCard label="New (7 days)" value={users.last7} />
          <StatCard label="New (30 days)" value={users.last30} />
          <StatCard
            label="Customers who bought"
            value={users.buyers}
            hint={
              users.total
                ? `${((users.buyers / users.total) * 100).toFixed(1)}% of users`
                : undefined
            }
          />
        </div>
      </div>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Orders &amp; profit</h3>
          <div className="flex items-center gap-2 text-[11px] font-medium text-muted">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-brand" /> Orders
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-success" /> Profit &amp; margin
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard
            label="Total orders"
            value={orders.total}
            sub="All time placed"
            accent="brand"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
            }
          />
          <MetricCard
            label="Delivered"
            value={orders.delivered}
            badge={pct(orders.delivered, orders.total)}
            sub={`of ${orders.total} total orders`}
            accent="neutral"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            }
          />
          <MetricCard
            label="Orders (7 days)"
            value={orders.last7}
            sub="Last 7 days"
            accent="neutral"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            }
          />
          <MetricCard
            label="Orders (30 days)"
            value={orders.last30}
            sub="Last 30 days"
            accent="neutral"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            }
          />

          <MetricCard
            label="Profit (all time)"
            value={money(revenue.profit)}
            badge={pct(revenue.profit, revenue.total)}
            sub={`${money(revenue.total)} sales`}
            accent="success"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
            }
          />
          <MetricCard
            label="Profit (7 days)"
            value={money(revenue.profit7)}
            badge={pct(revenue.profit7, revenue.last7)}
            sub={`${money(revenue.last7)} sales`}
            accent="success"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1" />
              </svg>
            }
          />
          <MetricCard
            label="Profit (30 days)"
            value={money(revenue.profit30)}
            badge={pct(revenue.profit30, revenue.last30)}
            sub={`${money(revenue.last30)} sales`}
            accent="success"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            }
          />
          <MetricCard
            label="Avg order value"
            value={money(orders.avgOrderValue)}
            sub="Per delivered order"
            accent="brand"
            icon={
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
              </svg>
            }
          />
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <h3 className="mb-3 text-sm font-semibold text-ink">Orders by status</h3>
          <DataTable minWidth="min-w-0">
            <tbody className="divide-y divide-border">
              {statusRows.length === 0 && (
                <tr>
                  <td className="px-4 py-3 text-muted">No orders yet.</td>
                </tr>
              )}
              {statusRows.map(([s, n]) => (
                <tr key={s}>
                  <td className="px-4 py-2.5 text-ink">{s.replaceAll("_", " ")}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{n}</td>
                </tr>
              ))}
              <tr>
                <td className="px-4 py-2.5 text-muted">Paid via on-chain USDT</td>
                <td className="px-4 py-2.5 text-right font-mono">{orders.byMethod.onchain || 0}</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-muted">Paid via wallet balance</td>
                <td className="px-4 py-2.5 text-right font-mono">
                  {orders.byMethod.wallet_balance || 0}
                </td>
              </tr>
            </tbody>
          </DataTable>
        </div>

        <div>
          <h3 className="mb-3 text-sm font-semibold text-ink">Last 12 months</h3>
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-card">
            {monthly.length === 0 && <p className="text-sm text-muted">No data yet.</p>}
            {monthly.map((m) => (
              <div key={m.month} className="space-y-1 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-mono font-semibold text-ink">{monthLabel(m.month)}</span>
                  <span className="font-mono text-muted">
                    Sales <span className="text-ink">{money(m.sales)}</span> · Profit{" "}
                    <span className="text-ink">{money(m.profit)}</span> · Orders{" "}
                    <span className="text-ink">{m.orders}</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-brand-soft">
                  <div
                    className="h-2 rounded-full bg-brand"
                    style={{ width: `${(m.sales / maxMonthly) * 100}%` }}
                  />
                </div>
              </div>
            ))}
            {monthly.length > 0 && (
              <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-xs">
                <span className="font-semibold text-ink">12-month total</span>
                <span className="font-mono text-ink">
                  {money(monthTotal.sales)} sales · {money(monthTotal.profit)} profit · {monthTotal.orders} orders
                </span>
              </div>
            )}
            <p className="pt-1 text-[11px] text-muted">
              Delivered orders only. Profit = sales minus our cost. Months follow UTC.
            </p>
          </div>
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Products</h3>
        <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Total products" value={products.total} />
          <StatCard label="Live on store" value={products.live} />
          <StatCard label="Manual products" value={products.manual} />
          <StatCard label="DigiTrust products" value={products.total - products.manual} />
        </div>
        <DataTable>
          <thead className="border-b border-border text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5">Best sellers</th>
              <th className="px-4 py-2.5 text-right">Units</th>
              <th className="px-4 py-2.5 text-right">Sales</th>
              <th className="px-4 py-2.5 text-right">Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {products.top.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-3 text-muted">
                  No delivered orders yet.
                </td>
              </tr>
            )}
            {products.top.map((p) => (
              <tr key={p.title}>
                <td className="px-4 py-2.5 text-ink">{p.title}</td>
                <td className="px-4 py-2.5 text-right font-mono">{p.units}</td>
                <td className="px-4 py-2.5 text-right font-mono text-muted">{money(p.revenue)}</td>
                <td className="px-4 py-2.5 text-right font-mono font-medium">{money(p.profit)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>

        <h3 className="mb-1 mt-8 text-sm font-semibold text-ink">Selling fast at your suppliers</h3>
        <p className="mb-3 text-xs text-muted">
          Counted from supplier stock dropping between syncs, so it includes buyers on other stores too.
          Products not on your store yet are flagged: add those.
        </p>
        {products.market === null ? (
          <p className="text-sm text-warning">Run supabase/migration_020_market_trends.sql to start tracking.</p>
        ) : (
          <DataTable minWidth="min-w-[720px]">
            <thead className="border-b border-border text-left text-xs text-muted">
              <tr>
                <th className="px-4 py-2.5">Supplier product</th>
                <th className="px-4 py-2.5">Supplier</th>
                <th className="px-4 py-2.5 text-right">Units sold</th>
                <th className="px-4 py-2.5 text-right">Restocked</th>
                <th className="px-4 py-2.5 text-right">Stock now</th>
                <th className="px-4 py-2.5 text-right">Cost</th>
                <th className="px-4 py-2.5">On your store?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.market.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-3 text-muted">
                    No stock movement recorded yet. It fills in as syncs run and supplier stock changes.
                  </td>
                </tr>
              )}
              {products.market.map((m, i) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 text-ink">{m.title}</td>
                  <td className="px-4 py-2.5 capitalize text-muted">{m.supplier}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-medium">{m.drops}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-muted">{m.ups}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{m.stock}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{money(m.cost)}</td>
                  <td className="px-4 py-2.5">
                    {m.onStore ? (
                      <span className="text-success">Yes</span>
                    ) : (
                      <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
                        Not listed, add it
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Wallet</h3>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <StatCard label="Top-ups credited" value={wallet.topups} />
          <StatCard label="Top-up volume" value={money(wallet.topupTotal)} />
          <StatCard label="Balances held" value={money(wallet.heldBalance)} hint="owed to users" />
          <StatCard label="Pending invoices" value={wallet.pendingInvoices} />
          <StatCard label="Manual adjustments" value={wallet.adjustments} />
        </div>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Newest users</h3>
        <DataTable minWidth="min-w-[720px]">
          <thead className="border-b border-border text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5">Email</th>
              <th className="px-4 py-2.5 text-right">Balance</th>
              <th className="px-4 py-2.5">Add / deduct funds</th>
              <th className="px-4 py-2.5 text-right">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(users.recent || []).map((u) => (
              <UserRow key={u.id || (u.email + u.created_at)} user={u} />
            ))}
          </tbody>
        </DataTable>
      </div>
    </div>
  );
}

// One "newest user" row with an inline balance editor. Updates its own
// balance from the API response, so no full stats reload is needed.
function UserRow({ user }) {
  const [balance, setBalance] = useState(Number(user.balance));
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function apply() {
    const value = Number(amount);
    if (!value) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/admin/wallet-adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          amount: value,
          reason: value > 0 ? "Manual top-up by admin" : "Manual adjustment by admin",
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "failed");
      setBalance(Number(data.balance));
      setResult({ email: user.email, amount: value, balance: Number(data.balance) });
      setAmount("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <tr>
        <td className="px-4 py-2.5 text-ink">{user.email}</td>
        <td className="px-4 py-2.5 text-right font-mono">{money(balance)}</td>
        <td className="px-4 py-2.5">
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="+5 or -2"
              aria-label={`Amount to add for ${user.email}`}
              className="w-28 rounded-md border border-border px-2 py-1.5 font-mono text-base focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 sm:text-sm"
            />
            <SecondaryButton onClick={apply} disabled={busy || !Number(amount)} className="px-3 py-1.5 text-xs">
              {busy ? "…" : "Apply"}
            </SecondaryButton>
          </div>
          {error && <div className="mt-1 text-xs text-danger">Failed: {error}</div>}
        </td>
        <td className="px-4 py-2.5 text-right text-muted">{new Date(user.created_at).toLocaleDateString()}</td>
      </tr>
      {result && (
        <tr>
          <td colSpan={4} className="bg-bg px-4 py-3">
            <div className="max-w-md">
              <BalanceMessage result={result} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
