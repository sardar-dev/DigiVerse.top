import { useState } from "react";

// A copy-ready prompt box used by the blog Markdown renderer ("> prompt text").
// The text is rendered on the server too, so search engines can read it.
export default function PromptCard({ text }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      /* clipboard blocked: user can still select the text */
    }
  }
  return (
    <div className="relative rounded-xl border border-border bg-brand-soft/40 p-4 pe-20">
      <p lang="en" dir="ltr" className="whitespace-pre-wrap text-sm leading-relaxed text-ink/90 sm:text-[15px]">{text}</p>
      <button
        type="button"
        onClick={copy}
        aria-label="Copy this prompt"
        className="absolute end-3 top-3 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-brand-soft"
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
