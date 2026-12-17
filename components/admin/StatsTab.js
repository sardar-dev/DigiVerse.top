import { useEffect, useState } from "react";
import StatCard from "./StatCard";
import DataTable from "./DataTable";
import SectionHeading from "../ui/SectionHeading";
import { SecondaryButton } from "../ui/Button";
import BalanceMessage from "./BalanceMessage";
import UserLookup from "./UserLookup";
import { ErrorState, LoadingState } from "../ui/States";

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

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

      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink">Orders &amp; profit</h3>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Total orders" value={orders.total} />
          <StatCard label="Delivered" value={orders.delivered} />
          <StatCard label="Orders (7 days)" value={orders.last7} />
          <StatCard label="Orders (30 days)" value={orders.last30} />
          <StatCard label="Profit (all time)" value={money(revenue.profit)} hint={`${money(revenue.total)} sales`} />
          <StatCard label="Profit (7 days)" value={money(revenue.profit7)} hint={`${money(revenue.last7)} sales`} />
          <StatCard label="Profit (30 days)" value={money(revenue.profit30)} hint={`${money(revenue.last30)} sales`} />
          <StatCard label="Avg order value" value={money(orders.avgOrderValue)} />
        </div>
      </div>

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
