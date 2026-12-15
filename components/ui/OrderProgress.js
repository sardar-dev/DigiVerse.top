import { useT } from "../../lib/i18n";

// Three-step tracker for orders that are delivered by hand.
// Shows the customer what is happening: paid -> our team prepares it -> delivered.
export default function OrderProgress({ delivered = false }) {
  const { t } = useT();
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
      {!delivered && (
        <p className="mt-2.5 text-xs text-muted">
          {t("This product is prepared by hand. You do not need to do anything: it will show up in this page as soon as it is ready.")}
        </p>
      )}
    </div>
  );
}
