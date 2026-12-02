import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { useT } from "../lib/i18n";

// Pops up an unread admin message (direct or broadcast) in front of a
// logged-in user on any page. Uses the same /api/messages/inbox endpoint as
// the homepage banner. "Got it" marks it read; the user may also reply once.
// Checks on load, on login, when the tab regains focus, and every 60 s.
const POLL_MS = 60000;

export default function AdminMessagePopup() {
  const { t } = useT();
  const [session, setSession] = useState(null);
  const [queue, setQueue] = useState([]);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);
  const okRef = useRef(null);
  const msg = queue[0];

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const load = useCallback(() => {
    fetch("/api/messages/inbox")
      .then((r) => r.json())
      .then((d) => {
        if (d && d.success) setQueue(d.messages || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!session) {
      setQueue([]);
      return;
    }
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [session, load]);

  useEffect(() => {
    setReply("");
    setErr("");
    setSent(false);
    if (msg) okRef.current?.focus();
  }, [msg?.id]);

  async function post(body) {
    const res = await fetch("/api/messages/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.json().catch(() => ({ success: false }));
  }

  async function dismiss() {
    if (!msg) return;
    await post({ id: msg.id }).catch(() => {});
    setQueue((q) => q.filter((m) => m.id !== msg.id));
  }

  async function sendReply() {
    const text = reply.trim();
    if (!text || !msg) return;
    setBusy(true);
    setErr("");
    const d = await post({ id: msg.id, reply: text }).catch(() => ({ success: false }));
    setBusy(false);
    if (!d.success) {
      setErr(d.error === "already_replied" ? t("You've already replied to this message.") : t("Failed to send reply. Please try again."));
      return;
    }
    setSent(true);
    setTimeout(() => setQueue((q) => q.filter((m) => m.id !== msg.id)), 1200);
  }

  if (!msg) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={msg.subject}
        className="relative w-full max-w-md overflow-hidden rounded-2xl bg-surface shadow-card-hover"
      >
        <div className="h-1.5 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400" />
        <div className="px-6 pb-6 pt-6">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-2xl" aria-hidden="true">
            ✉️
          </div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("Message from DigiVerse support")}</p>
          <h2 className="mt-1 text-xl font-semibold text-ink">{msg.subject}</h2>
          <p className="mt-2 max-h-[40vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-ink/80">{msg.body}</p>

          {!msg.reply_body && (
            <div className="mt-4">
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value.slice(0, 2000))}
                rows={3}
                placeholder={t("Type a reply… (optional)")}
                className="w-full rounded-lg border border-border bg-bg p-3 text-sm text-ink outline-none focus:border-brand"
              />
              {err && <p className="mt-1 text-xs text-red-500">{err}</p>}
              {sent && <p className="mt-1 text-xs text-green-600">{t("Reply sent.")}</p>}
            </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              ref={okRef}
              onClick={dismiss}
              className="rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-brand-soft"
            >
              {t("Got it")}
            </button>
            {!msg.reply_body && (
              <button
                onClick={sendReply}
                disabled={busy || sent || !reply.trim()}
                className="rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-dark disabled:opacity-50"
              >
                {busy ? t("Sending…") : t("Send reply")}
              </button>
            )}
          </div>
          {queue.length > 1 && (
            <p className="mt-3 text-center text-xs text-muted">+{queue.length - 1} {t("more")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
