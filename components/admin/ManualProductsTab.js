import CategorySelect from "./CategorySelect";
import ImagePicker from "./ImagePicker";
import { useState } from "react";
import { FormInput, FormTextarea, FormSelect } from "../ui/FormInput";
import { PrimaryButton, SecondaryButton, LinkButton } from "../ui/Button";
import SectionHeading from "../ui/SectionHeading";
import DataTable from "./DataTable";
import BulkActionBar from "./BulkActionBar";
import StockBoxesManager from "./StockBoxesManager";
import { splitBoxes } from "../../lib/stockBoxes";
import { requestAiDraft } from "../../lib/aiRewriteClient";

export default function ManualProductsTab({
  manualForm,
  setManualForm,
  saveManualProduct,
  manualMessage,
  manualProducts,
  editManualProduct,
  archiveManualProduct,
  resetManualForm,
  bulkUpdateManualProducts,
  reloadManualProducts,
  boxesVersion,
  onToggleDeliveryBadge,
}) {
  const [selected, setSelected] = useState(() => new Set());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");

  async function handleRewriteDescription() {
    setAiBusy(true);
    setAiError("");
    const res = await requestAiDraft({
      id: manualForm.id || undefined,
      title: manualForm.title,
      description: manualForm.description,
    });
    setAiBusy(false);
    if (res.ok) {
      setManualForm((prev) => ({ ...prev, description: res.draft }));
    } else {
      setAiError(res.message);
    }
  }

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function runBulk(patch) {
    await bulkUpdateManualProducts(Array.from(selected), patch);
    clearSelection();
  }

  // "Same content for every order" product with a real stock number (not unlimited).
  const sharedLimited =
    Boolean(manualForm.auto_delivery) &&
    manualForm.delivery_mode === "shared" &&
    manualForm.shared_unlimited === false;

  return (
    <div className="max-w-3xl space-y-10">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <SectionHeading title={manualForm.id !== null ? "Edit product" : "Add a manual product"} />
          {manualForm.id === null && (
            <button
              type="button"
              onClick={() => {
                setManualForm({
                  ...manualForm,
                  title: "Muse AI Buff Tokens (Invite Code)",
                  short_description: "Top up Muse AI tokens on your account (1B - 30B). Automatically credited via invite code.",
                  description: "Top up Muse AI tokens directly to your own account via invite code. Credited automatically to your invite code (usually takes 10 to 15 minutes after payment).",
                  sell_price: "0.20",
                  cost_price: "0.10",
                  available_stock: "9999",
                  min_order_qty: "1",
                  max_order_qty: "30",
                  delivery: "Within 10-15 mins",
                  selected: true,
                  activation_field: "Invite code",
                  activation_placeholder: "Enter your Muse AI invite code (e.g. ABBADJ)",
                  tunvn_buff: true,
                  buff_provider: "tunvn",
                  auto_delivery: false,
                  category: "AI Tools",
                });
              }}
              className="rounded-lg border border-brand/30 bg-brand-soft px-3 py-1.5 text-xs font-semibold text-brand transition hover:bg-brand hover:text-white"
            >
              ✨ Pre-fill Muse AI Buff Token (TunVN)
            </button>
          )}
        </div>
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5 shadow-card">
          <FormInput
            label="Title"
            value={manualForm.title}
            onChange={(e) => setManualForm({ ...manualForm, title: e.target.value })}
          />
          <FormInput
            label="URL Slug (SEO friendly path — auto-prefixed with /product/)"
            value={manualForm.slug || ""}
            onChange={(e) =>
              setManualForm({
                ...manualForm,
                slug: e.target.value
                  .replace(/^\/?product\//i, "")
                  .toLowerCase()
                  .replace(/[^a-z0-9-]/g, ""),
              })
            }
            placeholder="Auto-generated from title if left blank (e.g. canva-pro-1-year)"
            maxLength={150}
            hint={`Direct product link: https://digiverse.top/product/${
              manualForm.slug ||
              (manualForm.title
                ? manualForm.title
                    .toLowerCase()
                    .replace(/[^\w\s-]/g, "")
                    .trim()
                    .replace(/\s+/g, "-")
                    .replace(/-+/g, "-")
                : "your-product-slug")
            }`}
          />
          <FormInput
            label="Warranty Policy"
            value={manualForm.warranty || ""}
            onChange={(e) => setManualForm({ ...manualForm, warranty: e.target.value })}
            placeholder="e.g. 1 Year, 30 Days, FW, NW (leave blank to default to 'Stated in product description')"
            maxLength={100}
            hint="Displayed on the product page. Leave blank to default to 'Stated in product description'."
          />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-medium text-ink">Description (full, shown in checkout)</label>
              <button
                type="button"
                disabled={aiBusy || (!manualForm.description?.trim() && !manualForm.title?.trim())}
                onClick={handleRewriteDescription}
                className="inline-flex items-center gap-1 rounded-lg border border-brand/30 bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand transition-colors hover:bg-brand hover:text-white disabled:opacity-50 cursor-pointer"
              >
                {aiBusy ? "Generating…" : "✨ Rewrite with AI"}
              </button>
            </div>
            <FormTextarea
              value={manualForm.description}
              onChange={(e) => setManualForm({ ...manualForm, description: e.target.value })}
              rows={3}
            />
            {aiError && <p className="text-xs text-danger">{aiError}</p>}
          </div>
          <FormTextarea
            label="Short description (storefront card, optional)"
            value={manualForm.short_description}
            onChange={(e) => setManualForm({ ...manualForm, short_description: e.target.value })}
            rows={2}
            hint="Shown on the product grid card. Falls back to the description above if left blank."
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormInput
              label="Sell price"
              value={manualForm.sell_price}
              onChange={(e) => setManualForm({ ...manualForm, sell_price: e.target.value })}
              type="number"
              step="0.01"
              className="font-mono"
            />
            <FormInput
              label="Your cost (admin-only)"
              value={manualForm.cost_price}
              onChange={(e) => setManualForm({ ...manualForm, cost_price: e.target.value })}
              type="number"
              step="0.01"
              className="font-mono"
            />
            <FormInput
              label="Stock"
              value={manualForm.auto_delivery && !sharedLimited ? "" : manualForm.available_stock}
              onChange={(e) => setManualForm({ ...manualForm, available_stock: e.target.value })}
              type="number"
              step="1"
              min="0"
              className="font-mono"
              disabled={manualForm.auto_delivery && !sharedLimited}
              placeholder={
                manualForm.auto_delivery
                  ? manualForm.delivery_mode === "shared"
                    ? sharedLimited
                      ? "How many can be sold"
                      : "Unlimited"
                    : "Counted from boxes"
                  : undefined
              }
            />
          </div>

          {/* Delivery badge selector for storefront card */}
          <div className="space-y-3 rounded-xl border border-border bg-bg p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Storefront Card Badge (Delivery Label)
                </label>
                <p className="text-xs text-muted mt-0.5">
                  Select which delivery badge appears on this product's card on the homepage
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">Preview:</span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
                    (manualForm.delivery_badge || "auto") === "auto"
                      ? "bg-success-soft text-success"
                      : "bg-warning-soft text-warning"
                  }`}
                >
                  {(manualForm.delivery_badge || "auto") === "auto"
                    ? "Automatic delivery"
                    : "Manual delivery"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setManualForm({ ...manualForm, delivery_badge: "auto" })}
                className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition cursor-pointer ${
                  (manualForm.delivery_badge || "auto") === "auto"
                    ? "border-success/60 bg-success-soft text-success shadow-sm ring-2 ring-success/20 font-bold"
                    : "border-border bg-surface text-muted hover:border-success/40 hover:text-ink"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-success" />
                <span>Automatic delivery (Green)</span>
              </button>

              <button
                type="button"
                onClick={() => setManualForm({ ...manualForm, delivery_badge: "manual" })}
                className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition cursor-pointer ${
                  manualForm.delivery_badge === "manual"
                    ? "border-warning/60 bg-warning-soft text-warning shadow-sm ring-2 ring-warning/20 font-bold"
                    : "border-border bg-surface text-muted hover:border-warning/40 hover:text-ink"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-warning" />
                <span>Manual delivery (Orange)</span>
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2 rounded-lg border border-border bg-bg p-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={Boolean(manualForm.auto_delivery)}
              onChange={(e) => setManualForm({ ...manualForm, auto_delivery: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            <span>
              <strong>Auto delivery</strong> — send stored text to the customer instantly after
              payment
              <span className="block text-xs text-muted">
                You add "boxes" of content (e.g. account details). Each buyer gets their own unique
                box, and stock is the number of unsold boxes.
              </span>
            </span>
          </label>

          {manualForm.auto_delivery && (
            <div className="space-y-3 rounded-xl border border-brand/30 bg-brand-soft/40 p-4">
              <FormSelect
                label="What does each buyer receive?"
                value={manualForm.delivery_mode || "unique"}
                onChange={(e) => setManualForm({ ...manualForm, delivery_mode: e.target.value })}
              >
                <option value="unique">A unique box per order (accounts, keys — each used once)</option>
                <option value="shared">The same content for every order (link, text, instructions)</option>
              </FormSelect>

              {manualForm.delivery_mode === "shared" ? (
                <>
                <FormTextarea
                  label="Content sent to every buyer"
                  value={manualForm.shared_delivery_text || ""}
                  onChange={(e) => setManualForm({ ...manualForm, shared_delivery_text: e.target.value })}
                  rows={6}
                  placeholder={"Download: https://example.com/your-file\nPassword: 1234\nSetup guide: https://example.com/guide"}
                  className="font-mono text-xs"
                  hint="Every order on this product receives exactly this text right after payment. Use unique boxes instead if each customer needs their own account or key. Keep it private: don't put it in the product description."
                />
                <label className="flex items-start gap-2 rounded-lg border border-border bg-bg p-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={manualForm.shared_unlimited !== false}
                    onChange={(e) =>
                      setManualForm({
                        ...manualForm,
                        shared_unlimited: e.target.checked,
                        // Unticking: don't leave the old "unlimited" 9999 in the box as if it were a real limit.
                        available_stock:
                          !e.target.checked && Number(manualForm.available_stock) >= 9999
                            ? ""
                            : manualForm.available_stock,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <span>
                    <strong>Unlimited stock</strong>
                    <span className="block text-xs text-muted">
                      Tick for a file or link that never runs out. Untick to set how many can be sold: type the
                      number in the Stock box above. Each order uses it up, and the product shows "Out of
                      stock" at 0. To add more later, edit the Stock number and save.
                    </span>
                  </span>
                </label>
                </>
              ) : (
              <>
              <FormTextarea
                label="Add stock (delivery boxes)"
                value={manualForm.new_boxes}
                onChange={(e) => setManualForm({ ...manualForm, new_boxes: e.target.value })}
                rows={6}
                placeholder={
                  manualForm.box_split === "line"
                    ? "user1@mail.com:pass1\nuser2@mail.com:pass2\nuser3@mail.com:pass3"
                    : "email: user1@mail.com\npassword: pass1\n---\nemail: user2@mail.com\npassword: pass2"
                }
                className="font-mono text-xs"
                hint={
                  manualForm.box_split === "line"
                    ? "Each line becomes one box. Each customer receives one line."
                    : "This exact text is sent to a customer after payment. For several boxes, put a line with only --- between them."
                }
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <FormSelect
                  value={manualForm.box_split}
                  onChange={(e) => setManualForm({ ...manualForm, box_split: e.target.value })}
                  aria-label="How to split pasted stock into boxes"
                >
                  <option value="separator">Split boxes with a --- line</option>
                  <option value="line">One box per line</option>
                </FormSelect>
                <span className="text-sm font-medium text-brand">
                  {splitBoxes(manualForm.new_boxes, manualForm.box_split).length} new box(es) ready —
                  saved when you click {manualForm.id !== null ? "Save changes" : "Create product"}
                </span>
              </div>
              {manualForm.id !== null && manualForm._hadAuto && manualForm._hadMode !== "shared" && (
                <StockBoxesManager
                  productId={manualForm.id}
                  onChanged={reloadManualProducts}
                  version={boxesVersion}
                />
              )}
              </>
              )}
            </div>
          )}

          <FormInput
            label="Estimated delivery"
            value={manualForm.delivery}
            onChange={(e) => setManualForm({ ...manualForm, delivery: e.target.value })}
            placeholder='e.g. "Within 1-6 hours"'
          />
          <div className="flex flex-wrap items-end gap-4">
            <FormInput
              label="Activation info label (optional)"
              value={manualForm.activation_field}
              onChange={(e) => setManualForm({ ...manualForm, activation_field: e.target.value })}
              placeholder='e.g. "Game ID" or "Discord Username"'
              className="flex-1 min-w-48"
              hint="Leave blank if no info is needed. This becomes the field label at checkout."
            />
            <FormInput
              label="Placeholder text (optional)"
              value={manualForm.activation_placeholder}
              onChange={(e) => setManualForm({ ...manualForm, activation_placeholder: e.target.value })}
              placeholder='e.g. "Enter your 9-digit Game ID"'
              className="flex-1 min-w-48"
              hint="Shown inside the input box as an example for the customer."
            />
          </div>

          {(() => {
            const activeApi = manualForm.buff_provider || (manualForm.tunvn_buff ? "tunvn" : "");
            const selectApi = (mode) => {
              setManualForm((prev) => ({
                ...prev,
                buff_provider: mode,
                tunvn_buff: Boolean(mode),
                ...(prev.auto_delivery ? {} : { delivery_badge: mode ? "auto" : "manual" }),
              }));
            };
            return (
              <div className="space-y-3 rounded-xl border border-border bg-bg p-4 shadow-sm">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Muse AI Boost API Auto-Fulfillment
                  </label>
                  <p className="mt-0.5 text-xs text-muted">
                    Switch an existing product (such as buy-muse-ai-tokens) between Manual Delivery and API auto-fulfillment without changing its price or quantity limits. Both paid and free referral gift orders follow your selected mode.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => selectApi("")}
                    className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      activeApi === ""
                        ? "border-brand bg-brand-soft text-ink ring-2 ring-brand/20 font-semibold"
                        : "border-border bg-surface text-muted hover:border-brand/40 hover:text-ink"
                    }`}
                  >
                    <div className="font-semibold text-ink">✋ Manual Delivery (Off)</div>
                    <div className="mt-0.5 text-[11px] text-muted">Admin delivers orders by hand</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectApi("tunvn")}
                    className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      activeApi === "tunvn"
                        ? "border-teal-500 bg-teal-50 text-teal-900 ring-2 ring-teal-500/20 dark:bg-teal-950/40 dark:text-teal-200"
                        : "border-border bg-surface text-muted hover:border-teal-400 hover:text-ink"
                    }`}
                  >
                    <div className="font-semibold">⚡ TunVN API</div>
                    <div className="mt-0.5 text-[11px] opacity-80">Legacy / backup buff API (`TUNVN_API_KEY`)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectApi("ppure")}
                    className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      activeApi === "ppure"
                        ? "border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20 dark:bg-rose-950/40 dark:text-rose-200"
                        : "border-border bg-surface text-muted hover:border-rose-400 hover:text-ink"
                    }`}
                  >
                    <div className="font-semibold">💎 Ppure Store API</div>
                    <div className="mt-0.5 text-[11px] opacity-80">Muse Token Invite Boost ($0.06/B · `PPURE_API_KEY`)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectApi("satu")}
                    className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                      activeApi === "satu"
                        ? "border-orange-500 bg-orange-50 text-orange-900 ring-2 ring-orange-500/20 dark:bg-orange-950/40 dark:text-orange-200"
                        : "border-border bg-surface text-muted hover:border-orange-400 hover:text-ink"
                    }`}
                  >
                    <div className="font-semibold">🌊 Satu Digital API</div>
                    <div className="mt-0.5 text-[11px] opacity-80">Muse Token Boost (`pakai.io` · `SATU_API_KEY`)</div>
                  </button>
                </div>

                {activeApi === "ppure" && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
                    Orders read the customer's invite code from Activation Info (up to 6 characters parsed from link or code) and auto-fulfill via Ppure Store (`Muse Token Invite Boost`). If Ppure balance is low, orders drop to Manual Queue with a one-click <strong>Send to API</strong> button after refill.
                  </p>
                )}
                {activeApi === "satu" && (
                  <p className="rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-2 text-xs text-orange-900 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-200">
                    Orders read the 6-character invite code (parsed from code or link) and fulfill via <strong>Satu Digital</strong> (`POST /muse-tokens/boost`, 1–30B, tier pricing ~$0.05–$0.08/B). If Satu Digital balance is low, orders drop to Manual Queue with a one-click <strong>Send to API</strong> button after refill.
                  </p>
                )}
                {activeApi === "tunvn" && (
                  <p className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900 dark:border-teal-900/50 dark:bg-teal-950/30 dark:text-teal-200">
                    Orders read the customer's invite code from Activation Info (1B–30B) and fulfill via TunVN (`TUNVN_API_KEY`). Drops to Manual Queue on clean refusal.
                  </p>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormInput
              label="Image/logo URL (optional)"
              value={manualForm.image_url}
              onChange={(e) => setManualForm({ ...manualForm, image_url: e.target.value })}
              placeholder="https://…"
              hint="Paste a link to an already-hosted image. Leave blank for the default letter icon."
            />
            <CategorySelect
              label="Category (optional)"
              value={manualForm.category}
              onChange={(v) => setManualForm({ ...manualForm, category: v })}
              hint="Shown as a filter on the homepage."
            />
          </div>
          <ImagePicker
            title={manualForm.title}
            onPick={(u) => setManualForm({ ...manualForm, image_url: u })}
          />
          {manualForm.image_url && (
            <img
              src={manualForm.image_url}
              alt="Preview"
              className="h-12 w-12 rounded-lg border border-border object-cover"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          )}

          <div className="flex flex-wrap items-end gap-4">
            <FormInput
              label="Min qty per order"
              type="number"
              min="1"
              step="1"
              value={manualForm.min_order_qty}
              onChange={(e) => setManualForm({ ...manualForm, min_order_qty: e.target.value })}
              placeholder="1 (default)"
              className="w-40"
              hint="Minimum a customer must buy."
            />
            <FormInput
              label="Max qty per order"
              type="number"
              min="1"
              step="1"
              value={manualForm.max_order_qty}
              onChange={(e) => setManualForm({ ...manualForm, max_order_qty: e.target.value })}
              placeholder="Unlimited"
              className="w-40"
              hint="Cap per order (blank = no limit)."
            />
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <FormInput
              label="Low-stock threshold (optional)"
              type="number"
              min="0"
              step="1"
              value={manualForm.low_stock_threshold}
              onChange={(e) => setManualForm({ ...manualForm, low_stock_threshold: e.target.value })}
              placeholder="3 (default)"
              className="w-44"
              hint="Shows a low-stock warning at or below this count."
            />
            <label className="flex items-center gap-2 pb-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={manualForm.featured}
                onChange={(e) => setManualForm({ ...manualForm, featured: e.target.checked })}
                className="h-4 w-4 accent-brand"
              />
              Featured (shown first on storefront)
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={manualForm.selected}
                onChange={(e) => setManualForm({ ...manualForm, selected: e.target.checked })}
                className="h-4 w-4 accent-brand"
              />
              Active (shown on storefront)
            </label>
            <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(manualForm.is_out_of_stock)}
                onChange={(e) => setManualForm({ ...manualForm, is_out_of_stock: e.target.checked })}
                className="h-4 w-4 accent-danger"
              />
              <span className="font-semibold text-danger">Force Out of Stock</span> (stays on site, orders stopped)
            </label>
          </div>
          <div className="flex gap-3">
            <PrimaryButton onClick={saveManualProduct}>
              {manualForm.id !== null ? "Save changes" : "Create product"}
            </PrimaryButton>
            {manualForm.id !== null && (
              <SecondaryButton onClick={resetManualForm}>Cancel edit</SecondaryButton>
            )}
          </div>
          {manualMessage && <p className="text-sm text-muted">{manualMessage}</p>}
        </div>
      </div>

      <div>
        <SectionHeading title="Your manual products" />
        <BulkActionBar
          count={selected.size}
          onShow={() => runBulk({ selected: true })}
          onHide={() => runBulk({ selected: false })}
          onMarkOutOfStock={() => runBulk({ is_out_of_stock: true })}
          onMarkInStock={() => runBulk({ is_out_of_stock: false })}
          onAdjustPercent={(pct) => runBulk({ sell_price_delta_percent: pct })}
          onClear={clearSelection}
        />
        <DataTable minWidth="min-w-[720px]">
          <thead>
            <tr className="text-left text-muted border-b border-border">
              <th className="py-3 px-4">
                <input
                  type="checkbox"
                  aria-label="Select all manual products"
                  checked={manualProducts.length > 0 && selected.size === manualProducts.length}
                  onChange={(e) =>
                    setSelected(e.target.checked ? new Set(manualProducts.map((p) => p.id)) : new Set())
                  }
                  className="h-4 w-4 accent-brand"
                />
              </th>
              <th className="py-3 px-4">Title</th>
              <th className="py-3 px-4">Card Badge</th>
              <th className="py-3 px-4">Stock</th>
              <th className="py-3 px-4">Sell price</th>
              <th className="py-3 px-4">Cost</th>
              <th className="py-3 px-4">Activation</th>
              <th className="py-3 px-4">Active</th>
              <th className="py-3 px-4 text-center">Out of stock</th>
              <th className="py-3 px-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {manualProducts.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0">
                <td className="py-3 px-4">
                  <input
                    type="checkbox"
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                    aria-label={`Select ${p.title}`}
                    className="h-4 w-4 accent-brand"
                  />
                </td>
                <td className="py-3 px-4 text-ink">
                  {p.title}
                  {p.featured && <span className="ml-1.5" title="Featured">⭐</span>}
                  {p.buff_provider === "satu" ? (
                    <span className="ml-1.5 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
                      🌊 Satu API
                    </span>
                  ) : p.buff_provider === "ppure" ? (
                    <span className="ml-1.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                      💎 Ppure API
                    </span>
                  ) : (p.buff_provider === "tunvn" || p.tunvn_buff) && (
                    <span className="ml-1.5 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
                      ⚡ TunVN API
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onToggleDeliveryBadge?.(p)}
                    title="Click to switch delivery badge on storefront card"
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer transition-all hover:scale-105 active:scale-95 ${
                      (p.delivery_badge === "auto" || (!p.delivery_badge && p.auto_delivery))
                        ? "bg-success-soft text-success border border-success/30"
                        : "bg-warning-soft text-warning border border-warning/30"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        (p.delivery_badge === "auto" || (!p.delivery_badge && p.auto_delivery))
                          ? "bg-success"
                          : "bg-warning"
                      }`}
                    />
                    <span>
                      {(p.delivery_badge === "auto" || (!p.delivery_badge && p.auto_delivery))
                        ? "Automatic"
                        : "Manual"}
                    </span>
                  </button>
                </td>
                <td className="py-3 px-4 font-mono text-muted">
                  {p.available_stock}
                  {p.auto_delivery && (
                    <span className="ml-1.5 rounded-full bg-success-soft px-2 py-0.5 font-sans text-[10px] font-medium text-success">
                      {p.delivery_mode === "shared"
                        ? p.shared_stock_limited
                          ? "auto · same for all · limited"
                          : "auto · same for all"
                        : "auto"}
                    </span>
                  )}
                </td>
                <td className="py-3 px-4 font-mono text-ink">${Number(p.sell_price).toFixed(2)}</td>
                <td className="py-3 px-4 font-mono text-muted">${Number(p.cost_price).toFixed(2)}</td>
                <td className="py-3 px-4 text-muted">{p.activation_field || "—"}</td>
                <td className="py-3 px-4 text-ink">{p.selected ? "Yes" : "No"}</td>
                <td className="py-3 px-4 text-center">
                  <input
                    type="checkbox"
                    checked={Boolean(p.is_out_of_stock)}
                    onChange={async (e) => {
                      await bulkUpdateManualProducts([p.id], { is_out_of_stock: e.target.checked });
                    }}
                    className="h-4 w-4 accent-danger"
                    title={p.is_out_of_stock ? "Marked as Out of stock (orders stopped)" : "Normal stock"}
                  />
                </td>
                <td className="py-3 px-4 space-x-3 whitespace-nowrap">
                  <LinkButton onClick={() => editManualProduct(p)}>Edit</LinkButton>
                  {p.selected && (
                    <LinkButton onClick={() => archiveManualProduct(p.id)} className="text-danger">
                      Archive
                    </LinkButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </div>
    </div>
  );
}
