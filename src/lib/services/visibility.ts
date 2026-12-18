import { digitalServiceFamily } from "./digital-service-category";

// Opt-in storefront switches. Showing a family never enables a payment route.
export const coreServices = {
  verification: "SMS OTP verification", numbers: "Virtual numbers & rentals", accounts: "Digital accounts",
  social: "Social media boosts", esim: "eSIM data plans", proxies: "Residential proxies",
  stars: "Telegram Stars", email: "Temporary email inbox",
};
export function visibilitySwitch(key: string) {
  return key.startsWith("show:") || key.startsWith("hide:");
}
export function published(key: string, enabled: boolean) {
  return key.startsWith("hide:") ? !enabled : enabled;
}
export const launchOptions = {
  "gift-cards": "Gift cards & vouchers", games: "Game keys & credits", topups: "Digital top-ups (excludes Telegram Stars)",
  prepaid: "Prepaid cards", subscriptions: "Digital subscriptions", data: "Mobile data & airtime",
  bulk: "Bulk orders", scheduled: "Scheduled orders",
};
// Ignore historical publish flags for discontinued supplier-only products.
export const retiredFamilies = new Set(["data", "stars", "games", "gift-cards", "subscriptions", "prepaid", "topups"]);
export function hiddenServices(flags: readonly string[]) {
  const hidden = Object.keys(launchOptions).filter(id => retiredFamilies.has(id) || !flags.includes(`show:${id}`));
  hidden.push(...Object.keys(coreServices).filter(id => retiredFamilies.has(id) || flags.includes(`hide:${id}`)));
  if (hidden.includes("bulk") && hidden.includes("scheduled")) hidden.push("tools");
  return hidden;
}
export function visibleItem(hidden: readonly string[], item: { category: string; id: string; tag?: string }) {
  if (item.id === "telegram-stars-featured") return !hidden.includes("stars");
  if (item.category === "numbers" && item.tag !== "Rental" && hidden.includes("verification")) return false;
  if (item.id === "bulk-orders") return !hidden.includes("bulk");
  if (item.id === "scheduled-orders") return !hidden.includes("scheduled");
  return !hidden.includes(item.category) && !(item.category === "tools" && hidden.length);
}
export function visibleDigital(hidden: readonly string[], name: string, kind?: "codes" | "topups" | "esims") {
  if (/\btelegram stars\b/i.test(name) && hidden.includes("stars")) return false;
  const family = digitalServiceFamily(name, kind);
  return family ? !hidden.includes(family) : !hidden.some(id => ["games","subscriptions","gift-cards","prepaid","topups"].includes(id));
}

const shelves = new Map(Object.entries({
  esim: "esim", games: "games", "gaming-services": "games", "game-currency": "games",
  topups: "topups", subscriptions: "subscriptions", "prepaid-finance": "prepaid",
  "gift-cards": "gift-cards", "app-stores": "gift-cards", rewarble: "gift-cards",
}));
export function visibleShelf(hidden: readonly string[], slug: string) {
  const family = shelves.get(slug.toLowerCase());
  return family ? !hidden.includes(family) : !hidden.some(id => [...shelves.values()].includes(id));
}
