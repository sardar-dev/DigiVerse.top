import { useState } from "react";
import { useT } from "../../lib/i18n";

// Three-step tracker for orders that are delivered by hand.
// Shows the customer what is happening: paid -> our team prepares it -> delivered.
export default function OrderProgress({ delivered = false, onCheck }) {
  const { t } = useT();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  async function check() {
    setChecking(true);
    try {
      await onCheck?.(); // reloads the order; if it was delivered this card disappears
    } catch {}
    setChecking(false);
    setChecked(true);
  }
  const steps = [
    { label: t("Payment received"), state: "done" },
    { label: t("Our team is preparing your order"), state: delivered ? "done" : "active" },
    { label: t("Delivered: details appear here"), state: delivered ? "done" : "todo" },
  ];
  return (
    <div className="mt-4 rounded-xl border border-border bg-bg px-3.5 py-3">
      <ol className="space-y-2">
        {steps.map((s) => (
          <li key={s.label} className="flex items-start gap-2.5 text-xs">
            <span
              aria-hidden="true"
              className={
                "mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-bold " +
                (s.state === "done"
                  ? "bg-success text-white"
                  : s.state === "active"
                  ? "animate-pulse bg-warning text-white"
                  : "border border-border text-muted")
              }
            >
              {s.state === "done" ? "✓" : s.state === "active" ? "•" : ""}
            </span>
            <span className={s.state === "todo" ? "text-muted" : "font-medium text-ink"}>{s.label}</span>
          </li>
        ))}
      </ol>
      {!delivered && onCheck && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={check}
            disabled={checking}
            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-brand-soft disabled:opacity-60"
          >
            {checking ? t("Checking…") : t("Check status")}
          </button>
          {checked && !checking && (
            <span className="text-xs font-medium text-brand" role="status">
              {t("Your order has been placed. You will get access in a little while.")}
            </span>
          )}
        </div>
      )}
      {!delivered && (
        <p className="mt-2.5 text-xs text-muted">
          {t("This product is prepared by hand. You do not need to do anything: it will show up in this page as soon as it is ready.")}
        </p>
      )}
    </div>
  );
}
