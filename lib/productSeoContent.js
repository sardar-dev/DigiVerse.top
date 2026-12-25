// Shared, factual SEO copy for product pages and "How to buy X with USDT"
// guides. Everything here is derived from real product data (price, stock,
// delivery, warranty). Qualifiers like "lifetime" or "1 device" are only used
// when the product title actually says so. No invented reviews or ratings.
import { SITE_NAME_PLAIN } from "./siteConfig";

export const cleanProductTitle = (title) =>
  String(title || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// "Buy {title} with USDT" without doubling the word "Buy".
export function h1For(product) {
  const base = cleanProductTitle(product.title).replace(/\s*\([^)]*\)\s*/g, " ").replace(/^buy\s+/i, "").trim();
  return `Buy ${base} with USDT`;
}

// Keyword landing blocks. `test` matches the product title; `text` must stay factual.
const KEYWORD_BLOCKS = [
  {
    id: "muse",
    test: (p) => p.topup || /muse/i.test(p.title),
    blocks: (p) => [
      {
        heading: "Buy Muse tokens without a credit card",
        text: `You do not need a credit or debit card. ${SITE_NAME_PLAIN} accepts USDT, USDC and Litecoin (LTC), or your on-site wallet balance. Paste your 6-character Muse invite code at checkout and the tokens are credited to that account.`,
        faq: ["Can I buy Muse tokens without a credit card?", `Yes. Pay with USDT, USDC or Litecoin, or from your ${SITE_NAME_PLAIN} wallet balance. No card is needed.`],
      },
      {
        heading: "Muse tokens with USDT (BEP20)",
        text: "Send USDT on BNB Smart Chain (BEP20), or use USDT/USDC on Polygon or Base. The checkout shows the exact coin, network, amount and address, so check all four before you send.",
        faq: ["Can I pay for Muse tokens with USDT BEP20?", "Yes. USDT on BNB Smart Chain (BEP20) is accepted, as are USDT and USDC on Polygon and Base, and Litecoin."],
      },
      {
        heading: "1 billion Muse tokens price",
        text: `1 billion (1B) Muse tokens currently cost ${money(p.price)}. Prices can change, and the price shown at checkout is the one you pay.`,
        faq: ["How much do 1 billion Muse tokens cost?", `1B Muse tokens currently cost ${money(p.price)} at ${SITE_NAME_PLAIN}. The final price is shown at checkout before you pay.`],
      },
    ],
  },
  {
    id: "capcut",
    test: (p) => /capcut/i.test(p.title),
    blocks: (p) => [
      {
        heading: "CapCut Pro without a card, pay with USDT",
        text: `Pay for ${cleanProductTitle(p.title)} with USDT, USDC or Litecoin. No bank card is needed.`,
        faq: ["Can I get CapCut Pro without a card?", "Yes. You can pay with USDT, USDC or Litecoin, or from your wallet balance, so no bank card is needed."],
      },
    ],
  },
  {
    id: "stars",
    test: (p) => /telegram/i.test(p.title) && /stars?/i.test(p.title),
    blocks: () => [
      {
        heading: "Buy Telegram Stars with USDT",
        text: "Pay with USDT, USDC or Litecoin and receive Telegram Stars after the payment is confirmed. Check the delivery time and the details required on this page before you order.",
        faq: ["Can I buy Telegram Stars with USDT?", "Yes. Pay in USDT, USDC or Litecoin, or from your wallet balance."],
      },
    ],
  },
  {
    id: "prompts",
    test: (p) => /prompts?/i.test(p.title),
    blocks: (p) => {
      const n = (String(p.title).match(/(\d[\d,]*)\s*\+?\s*(?:ai\s+)?prompts?/i) || [])[1];
      const label = n ? `${n} AI prompts collection` : "AI prompts collection";
      return [
        {
          heading: `${label}, pay with USDT`,
          text: `Get the ${label} after paying with USDT, USDC or Litecoin. The collection is a digital product: you receive it in your account after payment.`,
          faq: [`What is in the ${label}?`, "See the product description above for the exact contents and format."],
        },
      ];
    },
  },
  {
    id: "hotmail",
    test: (p) => /hotmail|outlook/i.test(p.title),
    blocks: (p) => [
      {
        heading: "Hotmail accounts in bulk",
        text: `Choose the quantity you need on the product page${p.maxOrderQty ? ` (up to ${p.maxOrderQty} per order)` : ""}. Price per account is ${money(p.price)}; the total is shown before you pay.`,
        faq: ["Can I order Hotmail accounts in bulk?", `Yes. Set the quantity on the product page${p.maxOrderQty ? `; the limit is ${p.maxOrderQty} per order` : ""}. The total is shown before you pay.`],
      },
    ],
  },
  {
    id: "canva",
    test: (p) => /canva/i.test(p.title),
    blocks: (p) => [
      {
        heading: /lifetime/i.test(p.title) ? "Canva Pro lifetime, pay with USDT" : "Canva Pro, pay with USDT",
        text: `Pay for ${cleanProductTitle(p.title)} with USDT, USDC or Litecoin. The plan length and warranty are listed on this page.`,
        faq: ["Can I pay for Canva Pro with USDT?", "Yes. USDT, USDC and Litecoin are accepted, as well as your wallet balance."],
      },
    ],
  },
  {
    id: "surfshark",
    test: (p) => /surfshark/i.test(p.title),
    blocks: (p) => [
      {
        heading: /1\s*device/i.test(p.title) ? "Surfshark 1 device, pay with USDT" : "Surfshark VPN, pay with USDT",
        text: `Pay for ${cleanProductTitle(p.title)} with USDT, USDC or Litecoin. Duration and warranty are listed on this page.`,
        faq: ["Can I buy Surfshark with USDT?", "Yes. USDT, USDC and Litecoin are accepted, as well as your wallet balance."],
      },
    ],
  },
];

export function keywordBlocksFor(product) {
  const out = [];
  for (const k of KEYWORD_BLOCKS) if (k.test(product)) out.push(...k.blocks(product));
  return out;
}

export function buildProductContent(product, { variants = null, soldCount = null } = {}) {
  const title = cleanProductTitle(product.title);
  const isManual = product.provider === "manual";
  const deliveryText = product.topup
    ? "Automatic, usually within 1 to 2 minutes"
    : isManual
    ? "Manual, within 1 to 6 hours"
    : "Automatic, delivered as soon as payment is confirmed";
  const warrantyText =
    product.warranty ||
    "Covered by our replacement policy. If something is wrong with your order, contact support and we will replace or fix it.";

  // Price table: duration options, Muse quantities, or the single price.
  let priceRows;
  let priceHead = ["Option", "Price", "Availability"];
  if (variants?.options?.length > 1) {
    priceRows = variants.options.map((o) => [o.label, money(o.price), o.inStock ? "In stock" : "Sold out"]);
  } else if (product.topup) {
    priceHead = ["Quantity", "Price", "Availability"];
    const max = product.maxOrderQty || 30;
    priceRows = [1, 5, 10, 30]
      .filter((n) => n <= max)
      .map((n) => [`${n}B tokens`, money(product.price * n), product.inStock ? "In stock" : "Sold out"]);
  } else {
    priceRows = [[title, money(product.price), product.inStock ? "In stock" : "Sold out"]];
  }

  const field = product.activationField;
  const steps = [
    `Open the ${title} page and pick the option and quantity you want.`,
    product.topup
      ? "Enter your 6-character Muse invite code (letters and numbers). Copy it from the Muse app."
      : field
      ? `Enter the required detail: ${field}.`
      : "Enter your email if the page asks for it.",
    "Choose how to pay: USDT or USDC (BNB Smart Chain BEP20, Polygon or Base), Litecoin (LTC), or your wallet balance.",
    "Send the exact amount to the address shown, on the same coin and network. Wrong-network transfers cannot be recovered.",
    product.topup
      ? "After the payment is confirmed the tokens are credited to your invite code, usually within 1 to 2 minutes."
      : isManual
      ? "After the payment is confirmed our team delivers your order within 1 to 6 hours. It appears in My Orders."
      : "After the payment is confirmed your order is delivered automatically and saved in My Orders.",
  ];

  const kwBlocks = keywordBlocksFor(product);
  const faqs = [
    [`How do I buy ${title} with USDT?`, `Open the product page, choose the option, pay with USDT (BEP20, Polygon or Base), USDC or Litecoin, and follow the steps shown. ${deliveryText}.`],
    [`How much does ${title} cost?`, `${title} currently costs ${money(product.price)}. The price shown at checkout is final.`],
    [`What warranty does ${title} have?`, warrantyText],
    ...kwBlocks.map((b) => b.faq),
  ];

  const facts = [
    ["Price", money(product.price)],
    ["Stock", product.inStock ? (product.topup ? "Available on demand" : `${product.availableStock} in stock`) : "Sold out"],
    ...(soldCount > 0 ? [["Delivered orders", String(soldCount)]] : []),
    ["Delivery", deliveryText],
    ["Warranty", warrantyText],
    ["Payment", "USDT, USDC (Polygon, Base, BSC), Litecoin or wallet balance"],
  ];

  return { title, deliveryText, warrantyText, priceHead, priceRows, steps, kwBlocks, faqs, facts };
}
