/**
 * CAFÉ MIRA — the demo's second business: a menu, a basket, and the question of checkout
 * (2026-09-25; `PROPOSAL.md` D5, ruled "a second demo business with a menu and a cart").
 *
 * ── WHY A SECOND BUSINESS ──────────────────────────────────────────────────────────────────────
 *
 * Studio Vela shows GUIDING: answer from the pages, open the right one, outline the thing, take a
 * lead. A café shows the same companion where a visitor is choosing between twenty things with
 * prices and allergies — "what's vegan?", "what goes with a flat white?" — which is where guiding is
 * worth most, and where a reader first asks "can it take my order?".
 *
 * ── WHAT THE BASKET SAYS ABOUT CHECKOUT, AND WHY IT SAYS IT ────────────────────────────────────
 *
 * The widget never clicks, fills or submits (the embed's own rule, `EmbedSection`'s "What it will not
 * do"), and commerce in the website chat — a basket in the chat, an order request, a payment link — is
 * planned, not built (the website-chat plan, P3). So the café is honest in the one place it could
 * overpromise: the MENU and the BASKET are the café's own website (the visitor presses Add, as on any
 * site), and "Send the order" is labelled as the demo's simulation of what P3 will do: the order goes
 * to the café's inbox as a request — which the Owner view shows — and the basket says in words that
 * paying from the chat is coming. Nothing here takes money or pretends to.
 *
 * ENGLISH, like Studio Vela's copy: it is the fictional café's own marketing, not the product speaking.
 * Prices are in euros and in integer cents, so a basket total is never a float.
 */

export const CAFE_NAME = "Café Mira";
export const CAFE_ROOT = "/demo/cafe";

export type CafePageId = "home" | "menu" | "visit";

export interface CafeRoute {
  id: CafePageId;
  path: string;
  label: string;
}

export const CAFE_ROUTES: CafeRoute[] = [
  { id: "home", path: "/demo/cafe", label: "Café" },
  { id: "menu", path: "/demo/cafe/menu", label: "Menu" },
  { id: "visit", path: "/demo/cafe/visit", label: "Visit" },
];

/** The café's knowledge file and its readable twin, like Studio Vela's (`knowledge.ts`). */
export const CAFE_KNOWLEDGE_PATH = "/demo/cafe/knowledge.md";
export const CAFE_KNOWLEDGE_PAGE = "/demo/cafe/knowledge";

/** Which café page a URL is. The knowledge page reads as the menu, where a person would have looked. */
export function cafePageFor(url: string): CafeRoute {
  let path: string;
  try {
    path = new URL(url, "https://0-0.chat").pathname.replace(/\/+$/, "") || "/";
  } catch {
    return CAFE_ROUTES[0]!;
  }
  if (path === CAFE_KNOWLEDGE_PAGE) return CAFE_ROUTES[1]!;
  return CAFE_ROUTES.find((r) => r.path === path) ?? CAFE_ROUTES[0]!;
}

export type Diet = "vegan" | "vegetarian" | "gluten-free";

export interface MenuItem {
  id: string;
  section: MenuSection;
  name: string;
  line: string;
  /** Integer cents. */
  price: number;
  diet: Diet[];
}

export const MENU_SECTIONS = ["Coffee", "Breakfast", "Bakery"] as const;
export type MenuSection = (typeof MENU_SECTIONS)[number];

export const MENU: MenuItem[] = [
  { id: "espresso", section: "Coffee", name: "Espresso", line: "A double, from this month's single origin.", price: 180, diet: ["vegan", "gluten-free"] },
  { id: "flat-white", section: "Coffee", name: "Flat white", line: "Double shot, whole milk. Oat for no extra charge.", price: 320, diet: ["vegetarian", "gluten-free"] },
  { id: "filter", section: "Coffee", name: "Batch filter", line: "Brewed every hour; refills are free.", price: 280, diet: ["vegan", "gluten-free"] },
  { id: "chai", section: "Coffee", name: "Oat chai", line: "Spiced in the house, made with oat milk.", price: 380, diet: ["vegan", "gluten-free"] },
  { id: "toast", section: "Breakfast", name: "Sourdough toast", line: "Two slices, cultured butter, the jam of the week.", price: 550, diet: ["vegetarian"] },
  { id: "eggs", section: "Breakfast", name: "Eggs on toast", line: "Soft scrambled, chives, sourdough.", price: 850, diet: ["vegetarian"] },
  { id: "bowl", section: "Breakfast", name: "Granola bowl", line: "Toasted oats, seasonal fruit, coconut yoghurt.", price: 750, diet: ["vegan"] },
  { id: "nata", section: "Bakery", name: "Pastel de nata", line: "Baked twice a morning. Best before eleven.", price: 190, diet: ["vegetarian"] },
  { id: "bun", section: "Bakery", name: "Cardamom bun", line: "Swedish-style, knotted by hand.", price: 380, diet: ["vegetarian"] },
  { id: "brownie", section: "Bakery", name: "Almond brownie", line: "Dark chocolate and ground almonds, no flour.", price: 400, diet: ["vegetarian", "gluten-free"] },
];

/** The café's standing facts, for the visit page and the knowledge file alike. */
export const CAFE_FACTS = {
  address: "14 Rua das Flores, by the tram stop",
  hours: [
    { days: "Monday to Friday", time: "7:30 to 17:00" },
    { days: "Saturday and Sunday", time: "8:30 to 16:00" },
  ],
  seats: "Twenty-two seats inside, six on the terrace. Dogs welcome on the terrace.",
  access: "Step-free entrance and an accessible toilet.",
} as const;

/** `€3.20`. Integer cents in, one currency out. */
export function euro(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.max(0, Math.round(cents)) : 0;
  return `€${Math.floor(safe / 100)}.${String(safe % 100).padStart(2, "0")}`;
}

export function itemsIn(section: MenuSection): MenuItem[] {
  return MENU.filter((item) => item.section === section);
}

export function menuItem(id: string): MenuItem | undefined {
  return MENU.find((item) => item.id === id);
}

// ── the basket: a map of item id → quantity, pure functions over it ──────────────────────────────

export type Basket = Record<string, number>;

/** The most of one thing a basket holds. A café order, not a catering quote. */
export const MAX_EACH = 9;

export function addToBasket(basket: Basket, id: string): Basket {
  if (!menuItem(id)) return basket;
  return { ...basket, [id]: Math.min(MAX_EACH, (basket[id] ?? 0) + 1) };
}

export function removeFromBasket(basket: Basket, id: string): Basket {
  const n = (basket[id] ?? 0) - 1;
  const next = { ...basket };
  if (n > 0) next[id] = n;
  else delete next[id];
  return next;
}

export interface BasketLine {
  item: MenuItem;
  qty: number;
  total: number;
}

/** In menu order, unknown ids dropped: a basket from an older menu cannot price a thing that is gone. */
export function basketLines(basket: Basket): BasketLine[] {
  return MENU.filter((item) => (basket[item.id] ?? 0) > 0).map((item) => {
    const qty = Math.min(MAX_EACH, Math.max(0, Math.floor(basket[item.id]!)));
    return { item, qty, total: qty * item.price };
  });
}

export function basketCount(basket: Basket): number {
  return basketLines(basket).reduce((n, line) => n + line.qty, 0);
}

export function basketTotal(basket: Basket): number {
  return basketLines(basket).reduce((n, line) => n + line.total, 0);
}

/** The order request as the café's inbox receives it: one line per item, and the total. */
export function orderText(basket: Basket): string {
  const lines = basketLines(basket).map((l) => `${l.qty} × ${l.item.name} (${euro(l.total)})`);
  return `Order request: ${lines.join(", ")}. Total ${euro(basketTotal(basket))}.`;
}

// ── the knowledge file ─────────────────────────────────────────────────────────────────────────

const DIET_WORD: Record<Diet, string> = { vegan: "vegan", vegetarian: "vegetarian", "gluten-free": "gluten-free" };

/** Everything the café's companion may read by name, built from the same arrays the pages render. */
export function cafeKnowledgeMarkdown(): string {
  const lines: string[] = [`# ${CAFE_NAME} — menu, hours and questions`, ""];
  lines.push(`${CAFE_FACTS.address}. ${CAFE_FACTS.seats} ${CAFE_FACTS.access}`, "");
  lines.push("## Opening hours", "");
  for (const h of CAFE_FACTS.hours) lines.push(`- ${h.days}: ${h.time}`);
  lines.push("");
  lines.push("## Menu", "");
  for (const section of MENU_SECTIONS) {
    lines.push(`### ${section}`, "");
    for (const item of itemsIn(section)) {
      const diet = item.diet.length ? ` (${item.diet.map((d) => DIET_WORD[d]).join(", ")})` : "";
      lines.push(`- ${item.name} — ${euro(item.price)}${diet}. ${item.line}`);
    }
    lines.push("");
  }
  lines.push("## Ordering", "");
  lines.push(
    "Add what you want to the basket on the menu page. Paying from the chat is coming; today the basket sends the café an order request.",
    "",
  );
  return lines.join("\n");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The same document as a page, for the crawler (which reads HTML only). */
export function cafeKnowledgeHtml(): string {
  const parts = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(CAFE_NAME)} — menu, hours and questions</title>`,
    "</head><body><main>",
    `<h1>${escapeHtml(CAFE_NAME)} — menu, hours and questions</h1>`,
    `<p>${escapeHtml(`${CAFE_FACTS.address}. ${CAFE_FACTS.seats} ${CAFE_FACTS.access}`)}</p>`,
    "<h2>Opening hours</h2><ul>",
    ...CAFE_FACTS.hours.map((h) => `<li>${escapeHtml(`${h.days}: ${h.time}`)}</li>`),
    "</ul><h2>Menu</h2>",
  ];
  for (const section of MENU_SECTIONS) {
    parts.push(`<h3>${escapeHtml(section)}</h3><ul>`);
    for (const item of itemsIn(section)) {
      const diet = item.diet.length ? ` (${item.diet.join(", ")})` : "";
      parts.push(`<li>${escapeHtml(`${item.name} — ${euro(item.price)}${diet}. ${item.line}`)}</li>`);
    }
    parts.push("</ul>");
  }
  parts.push("</main></body></html>");
  return parts.join("");
}

/** The café's sitemap: its three pages and its knowledge page. */
export function cafeSitemap(origin: string): string {
  const here = origin.replace(/\/+$/, "");
  const urls = [...CAFE_ROUTES.map((r) => r.path), CAFE_KNOWLEDGE_PAGE].map((p) => `<url><loc>${here}${p}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
