// Muse AI invite codes are exactly 6 letters/numbers. Shared by the product
// page (instant feedback) and the order API (the real gate).
export const INVITE_CODE_RE = /^[A-Za-z0-9]{6}$/;

// Accepts a bare code or a pasted invite link; returns the candidate code.
export function extractInviteCode(input) {
  let raw = String(input || "").trim();
  if (raw.includes("http://") || raw.includes("https://") || raw.includes("/")) {
    try {
      const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
      const parts = u.pathname.split("/").filter(Boolean);
      const fromParam = u.searchParams.get("invite") || u.searchParams.get("ref") || u.searchParams.get("code");
      raw = (fromParam || parts[parts.length - 1] || raw).trim();
    } catch {
      const m = raw.match(/([A-Za-z0-9_-]{4,32})\s*$/);
      if (m) raw = m[1];
    }
  }
  return raw;
}

export function isValidInviteCode(code) {
  return INVITE_CODE_RE.test(String(code || ""));
}
