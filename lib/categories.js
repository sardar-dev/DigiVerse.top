// The 15 storefront categories for digital subscriptions. The emoji is part
// of the stored value, so the homepage filter chips show it too.
export const PRODUCT_CATEGORIES = [
  "🤖 AI Tools",
  "🎬 Streaming & Video",
  "🎵 Music",
  "🎮 Gaming",
  "💼 Productivity & Office",
  "🎨 Design & Creative",
  "🎓 Education & Courses",
  "☁️ Cloud Storage",
  "🛡️ VPN & Security",
  "📱 Social Media",
  "💻 Developer Tools",
  "📈 Marketing & SEO",
  "💰 Finance & Trading",
  "📚 Books & Reading",
  "⚽ Sports & Live TV",
];

// Categories are free text in the DB, so the same category can be stored in
// several spellings ("AI Tools", "🤖 AI Tools", "ai tools "). Fold them to
// the canonical label so each category shows once with the right count.
const catKey = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
const CANONICAL = new Map(PRODUCT_CATEGORIES.map((c) => [catKey(c), c]));
// Short spellings that people type in admin for the same category.
const byName = (n) => PRODUCT_CATEGORIES.find((c) => c.includes(n));
const ALIASES = {
  design: byName("Design"),
  ai: byName("AI Tools"),
  aitool: byName("AI Tools"),
  vpn: byName("VPN"),
  security: byName("VPN"),
  education: byName("Education"),
  courses: byName("Education"),
  productivity: byName("Productivity"),
  office: byName("Productivity"),
  social: byName("Social Media"),
  streaming: byName("Streaming"),
  video: byName("Streaming"),
  cloud: byName("Cloud"),
  developer: byName("Developer"),
};
for (const [k, v] of Object.entries(ALIASES)) if (v && !CANONICAL.has(k)) CANONICAL.set(k, v);

export const AI_TOOLS_CATEGORY = PRODUCT_CATEGORIES[0];

export function canonicalCategory(raw) {
  const trimmed = String(raw || "").replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return CANONICAL.get(catKey(trimmed)) || trimmed;
}
