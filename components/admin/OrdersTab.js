import { useState } from "react";
import { FormInput } from "../ui/FormInput";
import { LinkButton, SecondaryButton } from "../ui/Button";
import { TouchCopy, copyToClipboard } from "../ui/CopyButton";
import StatusBadge from "../ui/StatusBadge";
import DataTable from "./DataTable";

// Tiny click-to-copy chip for ids used in support chats.
function CopyChip({ value, label, title }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title={title || "Click to copy"}
      onClick={async () => {
        await copyToClipboard(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded bg-bg px-1.5 py-0.5 font-mono text-[11px] text-ink hover:bg-brand-soft"
    >
      <span className="truncate">
        {label} {value}
      </span>
      <span aria-hidden="true">{done ? "✓" : "⧉"}</span>
    </button>
  );
}

// Parses and formats supplier errors (including translations for foreign API responses)
function formatSupplierNotice(reason) {
  if (!reason) return null;
  const raw = String(reason).trim();
  let summary = null;

  if (/thất bại/i.test(raw)) {
    summary = "Supplier Out of Stock / Rejected";
  } else if (/hết hàng/i.test(raw)) {
    summary = "Supplier Out of Stock";
  } else if (/balance too low|số dư không đủ/i.test(raw)) {
    summary = "Supplier Wallet Low Balance";
  } else if (/line_count_mismatch/i.test(raw)) {
    summary = "Supplier Item Count Mismatch";
  } else if (/returned no delivery items/i.test(raw)) {
    summary = "Supplier Delivered Empty Stock";
  } else if (/cannot_take_email/i.test(raw)) {
    summary = "Supplier Does Not Accept Email";
  } else if (/exceeds_paid/i.test(raw)) {
    summary = "Supplier Cost Exceeds Sale Price";
  }

  return { summary, raw };
}

// What the customer actually received (credentials / links / codes).
function DeliveredItems({ items }) {
  if (!items || (Array.isArray(items) && items.length === 0)) {
    return <span className="text-muted">—</span>;
  }
  const list = Array.isArray(items) ? items : [items];
  return (
    <div className="space-y-1">
      {list.map((it, i) => (
        <div
          key={i}
          className="max-h-24 overflow-y-auto whitespace-pre-wrap break-all rounded bg-bg px-2 py-1 font-mono text-ink"
        >
          {typeof it === "string" ? it : JSON.stringify(it)}
        </div>
      ))}
    </div>
  );
}

// 0x0e420f…3aed : the full value is still what gets copied.
const shortHash = (h) => {
  const s = String(h || "");
  return s.length > 14 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
};

const BUFF_SHORT = { tunvn: "TunVN", ppure: "Ppure", satu: "Satu" };
const BUFF_FULL = { tunvn: "TunVN", ppure: "Ppure Store", satu: "Satu Digital" };

export default function OrdersTab({
  orderSearch,
  setOrderSearch,
  digitrustOrders,
  setDigitrustOrders,
  visibleOrders,
  setOrderStatus,
  deleteOrder,
  onDeliverManual,
  onCheckDigitrust,
  onReconcileDelivered,
  onRetrySupplier,
  onRefund,
  onRefresh,
  onReload,
  refreshingOrders = false,
}) {
  const [statusFilter, setStatusFilter] = useState("all");

  const statusBuckets = {
    all: visibleOrders.length,
    manual: visibleOrders.filter((o) => o.status === "awaiting_manual_fulfillment").length,
    issues: visibleOrders.filter(
      (o) =>
        o.status === "failed" ||
        o.status === "needs_reconciliation" ||
        Boolean(o.failure_reason)
    ).length,
    fulfilling: visibleOrders.filter(
      (o) => o.status === "fulfilling" || o.status === "payment_submitted"
    ).length,
    completed: visibleOrders.filter((o) => o.status === "completed").length,
  };

  const filteredOrders =
    statusFilter === "all"
      ? visibleOrders
      : statusFilter === "manual"
      ? visibleOrders.filter((o) => o.status === "awaiting_manual_fulfillment")
      : statusFilter === "issues"
      ? visibleOrders.filter(
          (o) =>
            o.status === "failed" ||
            o.status === "needs_reconciliation" ||
            Boolean(o.failure_reason)
        )
      : statusFilter === "fulfilling"
      ? visibleOrders.filter(
          (o) => o.status === "fulfilling" || o.status === "payment_submitted"
        )
      : visibleOrders.filter((o) => o.status === "completed");

  const FILTER_PILLS = [
    { id: "all", label: "All", count: statusBuckets.all },
    { id: "manual", label: "Manual pending", count: statusBuckets.manual, tone: "warning" },
    { id: "issues", label: "Failed / issue", count: statusBuckets.issues, tone: "danger" },
    { id: "fulfilling", label: "Fulfilling", count: statusBuckets.fulfilling, tone: "brand" },
    { id: "completed", label: "Completed", count: statusBuckets.completed, tone: "success" },
  ];

  // ---- shared cell contents: used by both the wide table and the small-screen cards ----
  const orderCell = (o) => (
    <>
                <div className="font-mono text-sm text-ink">{o.order_number}</div>
                <div className="mt-1"><StatusBadge status={o.status} /></div>
                {o.failure_reason && (() => {
                  const notice = formatSupplierNotice(o.failure_reason);
                  return (
                    <div className="mt-2 max-w-full whitespace-normal rounded-lg border border-warning/30 bg-warning-soft p-2 text-left">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-warning">
                        <span aria-hidden="true">⚠️</span>
                        <span>{notice.summary || "API / Supplier Error"}</span>
                      </div>
                      <div className="mt-1 break-all font-mono text-[10px] leading-tight text-ink">
                        {notice.raw}
                      </div>
                    </div>
                  );
                })()}
    </>
  );
  const customerCell = (o) => (
    <>
                {o.user_email ? (
                  <TouchCopy value={o.user_email} />
                ) : o.user_username ? (
                  <TouchCopy value={`@${o.user_username}`} />
                ) : (
                  <span className="inline-flex items-center rounded-md border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-muted">
                    {!o.user_id || o.is_guest ? "Guest checkout" : `Account #${String(o.user_id).slice(0, 6)}`}
                  </span>
                )}
                {o.user_email && (!o.user_id || o.is_guest) && (
                  <div className="mt-1">
                    <span className="inline-flex items-center rounded bg-bg px-1.5 py-0.5 text-[10px] font-medium text-muted border border-border">
                      Guest
                    </span>
                  </div>
                )}
                {o.email && o.email !== o.user_email && (
                  <TouchCopy value={o.email} prefix="Delivery:" className="mt-1" />
                )}
                <div className="mt-1 text-xs text-muted">{o.paid_with || "onchain"}</div>
    </>
  );
  const productCell = (o) => (
    <>
                {o.products?.title}
                {o.supplier && <div className="text-xs text-muted">via {o.supplier_label || o.supplier}</div>}
                {(() => {
                  const sid = o.supplier_order_id || o.digitrust_order_id;
                  if (sid) return <CopyChip value={sid} label={`${o.supplier_label || "Supplier"} order #`} />;
                  if (o.can_retry) {
                    return (
                      <CopyChip
                        value={o.id}
                        label={`${o.supplier_label} ref`}
                        title="Our order id, sent to XPro as externalOrderId — use it to find this order there"
                      />
                    );
                  }
                  return null;
                })()}
    </>
  );
  const moneyCell = (o) => {
    const sale = Number(o.total);
    const cost = o.unit_cost != null ? Number(o.unit_cost) * Number(o.quantity) : null;
    const profit = cost != null ? sale - cost : null;
    return (
      <>
                <div className="text-ink">
                  {o.quantity}× ${Number(o.unit_price).toFixed(2)}
                  {" = "}
                  <span className="font-semibold">${sale.toFixed(2)}</span>
                </div>
                {cost != null && (
                  <div className="text-xs text-muted">Cost: ${cost.toFixed(2)}</div>
                )}
                {profit != null && (
                  <div className={`text-xs font-medium ${profit >= 0 ? "text-success" : "text-danger"}`}>
                    Profit: {profit >= 0 ? "+" : ""}${profit.toFixed(2)}
                  </div>
                )}
                {o.coupon_code && (
                  <div className="text-xs text-success">
                    🎟️ {o.coupon_code} (−${Number(o.discount_amount).toFixed(2)})
                  </div>
                )}
      </>
    );
  };
  const deliveryCell = (o) => (
    <>
                {o.activation_info && (
                  <TouchCopy value={o.activation_info} className="mb-1.5" mono />
                )}
                <DeliveredItems items={o.items} />
    </>
  );
  const txCell = (o) =>
    o.tx_hash ? <TouchCopy value={o.tx_hash} display={shortHash(o.tx_hash)} mono /> : <span className="text-muted">—</span>;
  const actionsCell = (o) => (
    <>
                {o.status === "pending_payment" && (
                  <LinkButton onClick={() => setOrderStatus(o.id, "cancelled")}>Cancel</LinkButton>
                )}
                {o.status === "awaiting_manual_fulfillment" && (
                  <>
                    {o.is_buff && (
                      <LinkButton
                        onClick={async () => {
                          const apiName = BUFF_FULL[o.buff_provider] || "TunVN";
                          if (!confirm(`Send order #${o.order_number} to ${apiName} API automatically?`)) return;
                          const res = await fetch("/api/admin/orders", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ id: o.id, action: "retry_buff" }),
                          });
                          const d = await res.json();
                          if (d.success) {
                            alert(d.message || `Order placed with ${apiName} successfully!`);
                            (onReload || onRefresh)?.();
                          } else {
                            alert(`Failed to place on ${apiName}: ${d.error || "unknown"}`);
                            (onReload || onRefresh)?.();
                          }
                        }}
                        title={`Place order directly via ${BUFF_FULL[o.buff_provider] || "TunVN"} API`}
                        className="font-semibold text-brand"
                      >
                        ⚡ Send to API ({BUFF_SHORT[o.buff_provider] || "TunVN"})
                      </LinkButton>
                    )}
                    <LinkButton onClick={() => onDeliverManual(o)} className="font-medium text-brand">
                      {o.is_buff ? "Manual Done" : "Deliver"}
                    </LinkButton>
                    <LinkButton
                      onClick={() => {
                        if (confirm(`Cancel order #${o.order_number} without refunding?`)) {
                          setOrderStatus(o.id, "cancelled");
                        }
                      }}
                      className="text-muted hover:text-danger"
                    >
                      Cancel
                    </LinkButton>
                    <LinkButton
                      onClick={() => onRefund(o)}
                      className="font-semibold text-danger hover:text-danger-hover"
                    >
                      Cancel & Refund
                    </LinkButton>
                  </>
                )}
                {o.status === "fulfilling" && o.is_buff && (
                  <LinkButton
                    onClick={async () => {
                      const res = await fetch("/api/admin/orders", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: o.id, action: "settle_buff" }),
                      });
                      const d = await res.json();
                      const apiName = BUFF_FULL[o.supplier] || BUFF_FULL[o.buff_provider] || "TunVN";
                      alert(`${apiName} status: ${d.state || "unknown"}`);
                      (onReload || onRefresh)?.();
                    }}
                    className="font-medium text-brand"
                  >
                    Check API Status
                  </LinkButton>
                )}
                {o.status === "failed" && (
                  <>
                    <LinkButton onClick={() => onRefund(o)} className="font-semibold text-success">
                      Refund ${Number(o.total).toFixed(2)}
                    </LinkButton>
                    <LinkButton
                      onClick={() => setOrderStatus(o.id, "refunded")}
                      title="Only marks it refunded — use if you already returned the money by hand"
                    >
                      Mark refunded
                    </LinkButton>
                  </>
                )}
                {o.status === "needs_reconciliation" && (
                  <>
                    {o.can_retry ? (
                      <LinkButton onClick={() => onRetrySupplier(o)}>Retry (safe)</LinkButton>
                    ) : (
                      (!o.supplier || o.supplier === "digitrust") && (
                        <LinkButton onClick={() => onCheckDigitrust(o)}>Check DigiTrust</LinkButton>
                      )
                    )}
                    <LinkButton onClick={() => onReconcileDelivered(o)}>Mark delivered</LinkButton>
                    <LinkButton onClick={() => onRefund(o)} className="font-semibold text-danger">
                      Cancel & Refund
                    </LinkButton>
                    <LinkButton onClick={() => setOrderStatus(o.id, "failed")} className="text-danger">
                      Mark failed
                    </LinkButton>
                  </>
                )}
                {["pending_payment", "payment_submitted", "failed", "cancelled"].includes(
                  o.status
                ) && (
                  <LinkButton onClick={() => deleteOrder(o.id)} className="text-danger">
                    Delete
                  </LinkButton>
                )}
    </>
  );
  const hasActions = (o) =>
    ["pending_payment", "payment_submitted", "awaiting_manual_fulfillment", "fulfilling", "failed", "needs_reconciliation", "cancelled"].includes(o.status);
  const hasDelivery = (o) => Boolean(o.activation_info) || (Array.isArray(o.items) ? o.items.length > 0 : Boolean(o.items));

  const Field = ({ label, children, className = "" }) => (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</div>
      {children}
    </div>
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FormInput
          value={orderSearch}
          onChange={(e) => setOrderSearch(e.target.value)}
          placeholder="Search by order #, customer email, product, status, tx hash or supplier order id…"
          className="min-w-[220px] flex-1"
          aria-label="Search orders"
        />
        {onRefresh && (
          <SecondaryButton
            onClick={onRefresh}
            disabled={refreshingOrders}
            title="Refresh orders and settle any fulfilling deliveries"
            className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap sm:min-h-[38px]"
          >
            <span className={refreshingOrders ? "inline-block animate-spin" : ""} aria-hidden="true">↻</span>
            <span>{refreshingOrders ? "Refreshing…" : "Refresh"}</span>
          </SecondaryButton>
        )}
      </div>

      {/* Quick status filter pills (client-side, zero extra API calls) */}
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filter orders by status">
        {FILTER_PILLS.map((p) => {
          const active = statusFilter === p.id;
          const badgeTone = active
            ? "bg-white/25 text-white"
            : p.count > 0 && p.tone === "danger"
            ? "bg-danger-soft text-danger"
            : p.count > 0 && p.tone === "warning"
            ? "bg-warning-soft text-warning"
            : p.count > 0 && p.tone === "success"
            ? "bg-success-soft text-success"
            : "bg-bg text-muted";
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(p.id)}
              className={`inline-flex min-h-[40px] flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[34px] ${
                active
                  ? "border-brand bg-brand text-white shadow-card"
                  : "border-border bg-surface text-ink hover:border-brand-light hover:bg-brand-soft/50"
              }`}
            >
              <span>{p.label}</span>
              <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${badgeTone}`} dir="ltr">
                {p.count}
              </span>
            </button>
          );
        })}
      </div>

      {digitrustOrders && (
        <div className="mb-4 rounded-xl border border-border bg-surface p-4 shadow-card">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">DigiTrust's recent orders</span>
            <LinkButton onClick={() => setDigitrustOrders(null)} className="text-xs">
              Close
            </LinkButton>
          </div>
          {digitrustOrders.check ? (
            <DigitrustCheck check={digitrustOrders.check} />
          ) : (
            <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-muted">
              {JSON.stringify(digitrustOrders, null, 2)}
            </pre>
          )}
        </div>
      )}


      {/* Wide screens: one dense table with fixed column widths (no more 1-letter-wide columns). */}
      <div className="hidden xl:block">
        <DataTable minWidth="min-w-[1190px] table-fixed">
          <colgroup>
            <col className="w-[170px]" />
            <col className="w-[190px]" />
            <col className="w-[170px]" />
            <col className="w-[150px]" />
            <col className="w-[190px]" />
            <col className="w-[160px]" />
            <col className="w-[160px]" />
          </colgroup>
          <thead>
            <tr className="border-b border-border text-left text-muted">
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Financials</th>
              <th className="px-4 py-3">Delivery</th>
              <th className="px-4 py-3">Tx hash</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-sm text-muted">
                  No orders match this filter.
                </td>
              </tr>
            )}
            {filteredOrders.map((o) => (
              <tr key={o.id} className="border-b border-border align-top last:border-0">
                <td className="px-4 py-3">{orderCell(o)}</td>
                <td className="break-words px-4 py-3 text-ink">{customerCell(o)}</td>
                <td className="break-words px-4 py-3 text-ink">{productCell(o)}</td>
                <td className="px-4 py-3 font-mono text-sm">{moneyCell(o)}</td>
                <td className="px-4 py-3 text-xs">{deliveryCell(o)}</td>
                <td className="px-4 py-3 text-xs text-muted">{txCell(o)}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-col items-start gap-1.5">{actionsCell(o)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>

      {/* Phones, tablets and small laptops: one card per order. */}
      <div className="space-y-3 xl:hidden">
        {filteredOrders.length === 0 && (
          <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted shadow-card">
            No orders match this filter.
          </p>
        )}
        {filteredOrders.map((o) => (
          <div key={o.id} className="space-y-4 rounded-xl border border-border bg-surface p-4 shadow-card">
            <div className="min-w-0">{orderCell(o)}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer">
                <div className="break-words text-sm text-ink">{customerCell(o)}</div>
              </Field>
              <Field label="Product">
                <div className="break-words text-sm text-ink">{productCell(o)}</div>
              </Field>
            </div>
            <Field label="Financials">
              <div className="font-mono text-sm">{moneyCell(o)}</div>
            </Field>
            {hasDelivery(o) && (
              <Field label="Delivery">
                <div className="text-xs">{deliveryCell(o)}</div>
              </Field>
            )}
            {o.tx_hash && (
              <Field label="Tx hash">
                <div className="text-xs text-muted">{txCell(o)}</div>
              </Field>
            )}
            {hasActions(o) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 text-sm">
                {actionsCell(o)}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// Short, readable result of "Check DigiTrust" for one order (no raw JSON).
function DigitrustCheck({ check }) {
  const { ours, match, how, nearby, verdict } = check;
  const tone =
    verdict.level === "ok"
      ? "border-success/40 bg-success/10 text-ink"
      : verdict.level === "bad"
      ? "border-danger/40 bg-danger/10 text-ink"
      : "border-amber-500/40 bg-amber-500/10 text-ink";
  const row = (label, value) => (
    <div className="flex justify-between gap-4 py-0.5">
      <span className="text-muted">{label}</span>
      <span className="text-right font-medium text-ink">{value ?? "—"}</span>
    </div>
  );
  return (
    <div className="text-sm">
      <div className={`mb-3 rounded-lg border p-3 ${tone}`}>{verdict.text}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Our order #{ours.order_number}</p>
          {row("Product", ours.product)}
          {row("Quantity bought", ours.quantity)}
          {row("Our status", ours.status)}
          {row("Items saved here", ours.items_saved)}
          {row("Reason", ours.reason)}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
            DigiTrust {match ? `(matched ${how})` : ""}
          </p>
          {match ? (
            <>
              {row("Order id", match.id)}
              {row("Status", match.status)}
              {row("Product", match.product)}
              {row("Quantity", match.quantity)}
              {row("Items delivered", match.items)}
              {row("Price", match.price)}
              {row("Time", match.created_at)}
            </>
          ) : (
            <p className="text-muted">No matching order found.</p>
          )}
        </div>
      </div>
      {!match && nearby?.length > 0 && (
        <div className="mt-3 text-xs text-muted">
          Nearby DigiTrust orders:{" "}
          {nearby.map((n) => `#${n.id} (${n.product || "?"}, qty ${n.quantity ?? "?"}, ${n.status})`).join(" · ")}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">Delivered logins/keys are not shown here, only counts.</p>
    </div>
  );
}
