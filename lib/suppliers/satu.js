// Satu Digital (pakai.io) Reseller API v1 client (server-side only).
// Base: https://pakai.io/api/v1   Auth: Authorization: Bearer <SATU_API_KEY>
// Used strictly for Muse Token Boost (`POST /muse-tokens/boost`).

const BASE = "https://pakai.io/api/v1";
const AUTH_COOLDOWN_MS = 5 * 60 * 1000;
const RATES_CACHE_MS = 5 * 60 * 1000;
let authFailedAt = 0;
let ratesCache = { data: null, expiresAt: 0 };

const key = () => (process.env.SATU_API_KEY || "").trim();
export const configured = () => Boolean(key());

const CLEAN_CODES = new Set([
  "INVALID_REQUEST",
  "UNAUTHENTICATED",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "INSUFFICIENT_FUNDS",
  "INSUFFICIENT_BALANCE",
  "NOT_FOUND",
  "OUT_OF_STOCK",
  "RATE_LIMITED",
  "VALIDATION_ERROR",
]);

async function call(path, { method = "GET", body, timeoutMs = 8500, mutating = false } = {}) {
  if (!configured()) {
    const err = new Error("SATU_API_KEY is not set");
    err.code = "not_configured";
    err.ambiguous = false;
    throw err;
  }
  if (authFailedAt && Date.now() - authFailedAt < AUTH_COOLDOWN_MS) {
    const err = new Error("Satu Digital rejected the API key — check SATU_API_KEY");
    err.code = "unauthorized";
    err.ambiguous = false;
    throw err;
  }

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${key()}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const msg =
      e?.name === "TimeoutError" || e?.name === "AbortError"
        ? "Satu Digital request timed out"
        : e?.message || "Network error";
    const err = new Error(msg);
    err.ambiguous = mutating;
    throw err;
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || json?.ok === false) {
    const errObj = json?.detail || json?.error || {};
    const errCode = String(errObj.code || "").toUpperCase();
    const errMsg = errObj.message || json?.message || `Satu Digital API error (${res.status})`;
    if (res.status === 401 || res.status === 403) {
      authFailedAt = Date.now();
    }
    const err = new Error(String(errMsg).slice(0, 200));
    err.status = res.status;
    err.code = errCode || (res.status === 402 ? "INSUFFICIENT_FUNDS" : `HTTP_${res.status}`);
    err.requestId = json?.requestId || null;
    if (mutating) {
      if (res.status >= 500 || errObj.retryable === true) {
        err.ambiguous = true;
      } else if (CLEAN_CODES.has(errCode) || res.status < 500) {
        err.ambiguous = false;
      } else {
        err.ambiguous = true;
      }
    } else {
      err.ambiguous = false;
    }
    throw err;
  }

  if (!json || typeof json !== "object") {
    const err = new Error(`Satu Digital returned an invalid response (${res.status})`);
    err.status = res.status;
    err.ambiguous = mutating;
    throw err;
  }
  return json.data !== undefined ? json.data : json;
}

export async function getBalance() {
  const data = await call("/account/balance", { timeoutMs: 7000 });
  let bal = data?.availableUsd !== undefined && data?.availableUsd !== null ? Number(data.availableUsd) : null;
  if ((bal === null || !Number.isFinite(bal)) && Number(data?.availableRp) >= 0 && Number(data?.idrPerUsd) > 0) {
    bal = Number(data.availableRp) / Number(data.idrPerUsd);
  }
  return {
    balance: Number.isFinite(bal) ? bal : null,
    currency: "USD",
    availableRp: data?.availableRp ?? null,
    idrPerUsd: data?.idrPerUsd ?? null,
    raw: data,
  };
}

export async function getRates({ force = false } = {}) {
  if (!force && ratesCache.data && Date.now() < ratesCache.expiresAt) {
    return ratesCache.data;
  }
  const data = await call("/rates", { timeoutMs: 3500 });
  const result = {
    idrPerUsd: Number(data?.idrPerUsd) || null,
    tokenTiers: Array.isArray(data?.tokenTiers) ? data.tokenTiers : [],
    raw: data,
  };
  ratesCache = { data: result, expiresAt: Date.now() + RATES_CACHE_MS };
  return result;
}

export function estimateBoostUnitUsd(rates, qty) {
  if (!rates?.idrPerUsd || !Array.isArray(rates?.tokenTiers)) return null;
  const q = Number(qty) || 1;
  const match = rates.tokenTiers.find(
    (t) => Array.isArray(t) && t.length >= 3 && q >= Number(t[0]) && q <= Number(t[1])
  );
  if (!match) return null;
  const rpPerB = Number(match[2]);
  if (!Number.isFinite(rpPerB) || rpPerB <= 0) return null;
  return Number((rpPerB / rates.idrPerUsd).toFixed(6));
}

function pickBoostId(obj) {
  if (!obj || typeof obj !== "object") return null;
  return obj.id || obj.jobId || obj.orderId || obj.boostId || obj.job_id || obj.order_id || obj.boost_id || null;
}

function extractBoostRecord(data) {
  if (!data || typeof data !== "object") return data;
  const candidates = [
    data.boost,
    data.order,
    data.result,
    data.job,
    data.data?.boost,
    data.data?.order,
    data.data,
    data,
  ];
  for (const c of candidates) {
    if (pickBoostId(c)) return c;
  }
  return data.boost || data.order || data;
}

export async function listOrders() {
  const data = await call("/orders", { timeoutMs: 7000 });
  return {
    orders: Array.isArray(data?.orders) ? data.orders : [],
    boosts: Array.isArray(data?.boosts) ? data.boosts : [],
  };
}

export async function boostTokens({ code, quantityB, idempotencyKey }) {
  const data = await call("/muse-tokens/boost", {
    method: "POST",
    mutating: true,
    timeoutMs: 20000,
    body: {
      code: String(code || "").trim(),
      quantityB: Number(quantityB),
      idempotencyKey: String(idempotencyKey),
    },
  });

  const ord = extractBoostRecord(data);
  const id = pickBoostId(ord);
  if (!id) {
    const keys = data && typeof data === "object" ? Object.keys(data).join(",") : typeof data;
    console.error("[satu] boostTokens missing id; keys:", keys, "preview:", JSON.stringify(data)?.slice(0, 400));
    const err = new Error(`Satu Digital did not return an order ID (keys: ${keys || "none"})`);
    err.ambiguous = true;
    throw err;
  }

  let amountUsd = null;
  const rawUsd = ord?.totalUsd ?? ord?.amountUsd ?? ord?.priceUsd ?? data?.totalUsd ?? data?.amountUsd;
  if (rawUsd !== undefined && rawUsd !== null && Number.isFinite(Number(rawUsd))) {
    amountUsd = Number(rawUsd);
  } else {
    const rawRp =
      ord?.totalRp ?? ord?.amountRp ?? ord?.chargedRp ?? ord?.reservedRp ??
      data?.totalRp ?? data?.amountRp ?? data?.reservedRp;
    const rate = Number(ord?.idrPerUsd ?? data?.idrPerUsd ?? ratesCache.data?.idrPerUsd);
    if (Number.isFinite(Number(rawRp)) && Number.isFinite(rate) && rate > 0) {
      amountUsd = Number(rawRp) / rate;
    }
  }

  return {
    id: String(id),
    status: String(ord?.status || ord?.state || "pending").toLowerCase(),
    amountUsd,
    items: Array.isArray(ord?.items) ? ord.items : [],
    raw: ord,
  };
}

export async function getOrder(orderId) {
  const data = await call(`/orders/${encodeURIComponent(orderId)}`, { timeoutMs: 7000 });
  const ord = extractBoostRecord(data);
  return {
    id: String(pickBoostId(ord) || orderId),
    status: String(ord?.status || ord?.state || "pending").toLowerCase(),
    items: Array.isArray(ord?.items) ? ord.items : [],
    detail: ord?.failureReason || ord?.error || ord?.message || null,
    raw: ord,
  };
}

