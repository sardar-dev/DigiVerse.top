import { useState } from "react";
import { FormInput } from "../ui/FormInput";
import { PrimaryButton, SecondaryButton } from "../ui/Button";

// Shown in the Products tab when 2+ products are ticked. Merges them into ONE
// storefront product with a duration selector (e.g. Surfshark 1 Month /
// 2 Months). Each product stays a normal product underneath (own price, stock,
// supplier), so ordering and delivery are unchanged.
export default function MergeVariantsPanel({ products, onMerge, onClear }) {
  const first = products[0];
  const [group, setGroup] = useState(first?.variant_group || "");
  const [labels, setLabels] = useState(() =>
    Object.fromEntries(products.map((p) => [p.id, p.variant_label || ""]))
  );
  const [busy, setBusy] = useState(false);

  const ready = group.trim() && products.every((p) => (labels[p.id] || "").trim());

  async function run() {
    setBusy(true);
    await onMerge(
      products.map((p, i) => ({
        id: p.id,
        patch: { variant_group: group.trim(), variant_label: labels[p.id].trim(), variant_order: i + 1 },
      }))
    );
    setBusy(false);
  }

  return (
    <div className="mb-4 space-y-3 rounded-xl border border-brand/30 bg-brand-soft/30 p-4">
      <div className="text-sm font-bold text-ink">Merge {products.length} products into one (duration options)</div>
      <FormInput
        label="Product name shown to customers"
        value={group}
        onChange={(e) => setGroup(e.target.value)}
        placeholder="e.g. Surfshark VPN"
        maxLength={120}
        hint="Used on the homepage card. Customers then pick the option on the product page."
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {products.map((p) => (
          <FormInput
            key={p.id}
            label={`Option label for: ${p.title}`}
            value={labels[p.id] || ""}
            onChange={(e) => setLabels((prev) => ({ ...prev, [p.id]: e.target.value }))}
            placeholder="e.g. 1 Month"
            maxLength={60}
          />
        ))}
      </div>
      <p className="text-xs text-muted">
        Options appear in the order shown here. Each keeps its own price, stock and supplier. To undo, open a product&apos;s
        Edit panel and clear &quot;Merge group&quot;.
      </p>
      <div className="flex gap-3">
        <PrimaryButton onClick={run} disabled={!ready || busy} className="px-4 py-2 text-sm">
          {busy ? "Merging…" : "Merge as options"}
        </PrimaryButton>
        <SecondaryButton onClick={onClear} className="px-4 py-2 text-sm">
          Cancel
        </SecondaryButton>
      </div>
    </div>
  );
}
