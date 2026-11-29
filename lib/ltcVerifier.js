// Litecoin (LTC) On-Chain Verifier & USD->LTC Quote Helper for DigiVerse.
// Queries free public Litecoin explorers (litecoinspace.org with BlockCypher fallback)
// with zero third-party fees. Supports 1 confirmation under $2 and 2 confirmations at $2+.

const PRICE_CACHE_MS = 60 * 1000;
let priceCache = { usd: null, expiresAt: 0 };

const LITOSHIS_PER_LTC = 1e8;

export function getLtcPayoutWallet() {
  return (process.env.LTC_PAYOUT_WALLET_ADDRESS || "").trim();
}

export function normalizeLtcTxHash(raw) {
  const s = String(raw || "").trim().replace(/^0x/i, "");
  if (!/^[a-fA-F0-9]{64}$/.test(s)) return null;
  return s.toLowerCase();
}

export function isLtcTxHashFormat(raw) {
  const s = String(raw || "").trim();
  return /^[a-fA-F0-9]{64}$/.test(s);
}

/**
 * Confirmation threshold policy:
 *  - Order / deposit < $2.00 USD -> 1 confirmation (~1–5 min)
 *  - Order / deposit >= $2.00 USD -> 2 confirmations (~2–10 min)
 */
export function requiredLtcConfirmations(usdAmount) {
  return Number(usdAmount) < 2 ? 1 : 2;
}

/**
 * Computes exact 6-decimal LTC amount for a USD total so micro-fingerprints
 * (e.g. $5.0003) remain distinguishable in Litecoin.
 */
export function usdToLtcAmount(usdAmount, ltcRateUsd) {
  const usd = Number(usdAmount);
  const rate = Number(ltcRateUsd);
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.max(0.00001, Number((usd / rate).toFixed(6)));
}

async function fetchJson(url, timeoutMs = 6000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * Fetches live LTC/USD spot rate using free public market endpoints (cached 60s).
 */
export async function getLtcPriceUsd({ force = false } = {}) {
  if (!force && priceCache.usd && Date.now() < priceCache.expiresAt) {
    return priceCache.usd;
  }

  const sources = [
    async () => {
      const d = await fetchJson("https://api.binance.com/api/v3/ticker/price?symbol=LTCUSDT", 4500);
      return Number(d?.price);
    },
    async () => {
      const d = await fetchJson("https://api.coinbase.com/v2/prices/LTC-USD/spot", 4500);
      return Number(d?.data?.amount);
    },
    async () => {
      const d = await fetchJson("https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=usd", 5000);
      return Number(d?.litecoin?.usd);
    },
  ];

  for (const getRate of sources) {
    try {
      const price = await getRate();
      if (Number.isFinite(price) && price > 1 && price < 100000) {
        priceCache = { usd: price, expiresAt: Date.now() + PRICE_CACHE_MS };
        return price;
      }
    } catch {
      // Try next fallback price feed
    }
  }

  if (priceCache.usd) return priceCache.usd;
  throw new Error("Unable to fetch live Litecoin price");
}

function addressMatches(addr, payout) {
  if (!addr || !payout) return false;
  // Bech32 (ltc1...) is case-insensitive; Base58 (L.../M...) is case-sensitive
  if (payout.toLowerCase().startsWith("ltc1")) {
    return addr.toLowerCase() === payout.toLowerCase();
  }
  return addr === payout;
}

async function lookupViaLitecoinSpace(txid, payout) {
  const tx = await fetchJson(`https://litecoinspace.org/api/tx/${txid}`, 7000);
  if (!tx || !tx.txid) return { found: false, reason: "not_found_yet" };

  let totalLitoshis = 0;
  for (const out of tx.vout || []) {
    if (addressMatches(out?.scriptpubkey_address, payout)) {
      totalLitoshis += Number(out?.value || 0);
    }
  }

  if (totalLitoshis <= 0) {
    return { found: true, reason: "wrong_recipient" };
  }

  let confirmations = 0;
  if (tx.status?.confirmed && Number.isFinite(Number(tx.status?.block_height))) {
    const tipHeight = Number(await fetchJson("https://litecoinspace.org/api/blocks/tip/height", 5000));
    if (Number.isFinite(tipHeight) && tipHeight >= tx.status.block_height) {
      confirmations = Math.max(1, tipHeight - tx.status.block_height + 1);
    } else {
      confirmations = 1;
    }
  }

  return {
    found: true,
    ok: true,
    network: "ltc",
    token: "LTC",
    networkName: "Litecoin Network",
    amount: totalLitoshis / LITOSHIS_PER_LTC,
    to: payout,
    confirmations,
    blockHeight: tx.status?.block_height || null,
  };
}

async function lookupViaBlockCypher(txid, payout) {
  const tx = await fetchJson(`https://api.blockcypher.com/v1/ltc/main/txs/${txid}`, 7000);
  if (!tx || !tx.hash) return { found: false, reason: "not_found_yet" };

  let totalLitoshis = 0;
  for (const out of tx.outputs || []) {
    const addrs = Array.isArray(out?.addresses) ? out.addresses : [];
    if (addrs.some((a) => addressMatches(a, payout))) {
      totalLitoshis += Number(out?.value || 0);
    }
  }

  if (totalLitoshis <= 0) {
    return { found: true, reason: "wrong_recipient" };
  }

  const confirmations = Math.max(0, Number(tx.confirmations || 0));
  return {
    found: true,
    ok: true,
    network: "ltc",
    token: "LTC",
    networkName: "Litecoin Network",
    amount: totalLitoshis / LITOSHIS_PER_LTC,
    to: payout,
    confirmations,
    blockHeight: tx.block_height > 0 ? tx.block_height : null,
  };
}

/**
 * Inspects a Litecoin transaction by TXID across free public explorers.
 */
export async function lookupLtcTransfer(txHash) {
  const payout = getLtcPayoutWallet();
  if (!payout) return { found: false, reason: "ltc_wallet_missing" };

  const txid = normalizeLtcTxHash(txHash);
  if (!txid) return { found: false, reason: "invalid_tx_hash" };

  const providers = [lookupViaLitecoinSpace, lookupViaBlockCypher];
  let lastErr = null;
  let allNotFound = true;

  for (const lookup of providers) {
    try {
      const res = await lookup(txid, payout);
      if (res.found) return res;
    } catch (err) {
      if (err?.status === 404) {
        continue;
      }
      allNotFound = false;
      lastErr = err;
    }
  }

  if (allNotFound) return { found: false, reason: "not_found_yet" };
  return {
    found: false,
    reason: "chain_lookup_failed",
    detail: lastErr?.message || "All Litecoin explorers unavailable",
  };
}

/**
 * Verifies an LTC transfer against an expected LTC amount and dynamic confirmation rule
 * (< $2 USD -> 1 confirmation; >= $2 USD -> 2 confirmations).
 */
export async function verifyLtcTransfer({ txHash, expectedLtcAmount, expectedUsdAmount }) {
  const required = requiredLtcConfirmations(expectedUsdAmount);
  const result = await lookupLtcTransfer(txHash);

  if (!result.found) return { ok: false, reason: result.reason, detail: result.detail };
  if (result.reason === "wrong_recipient" || result.reason === "tx_failed") {
    return { ok: false, reason: result.reason };
  }

  const expected = Number(expectedLtcAmount || 0);
  const tolerance = Math.max(0.00002, expected * 0.005);
  if (expected > 0 && result.amount + tolerance < expected) {
    return {
      ok: false,
      reason: "amount_too_low",
      amount: result.amount,
      expected,
    };
  }

  if (result.confirmations < required) {
    return {
      ok: false,
      reason: "awaiting_confirmations",
      amount: result.amount,
      confirmations: result.confirmations,
      required_confirmations: required,
      network: "ltc",
      token: "LTC",
      networkName: "Litecoin Network",
    };
  }

  return {
    ok: true,
    amount: result.amount,
    confirmations: result.confirmations,
    required_confirmations: required,
    network: "ltc",
    token: "LTC",
    networkName: "Litecoin Network",
  };
}

