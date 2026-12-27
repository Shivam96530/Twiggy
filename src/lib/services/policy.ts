import { createHash } from "node:crypto";
import type { Diet, Dish, Profile, Restaurant, ToolError } from "@/lib/types";
import type { SessionRestrictions } from "@/db/schema";

export class CommerceError extends Error {
  code: string; suggestion: string;
  constructor(code: string, message: string, suggestion = "Review your preferences and try again.") { super(message); this.code = code; this.suggestion = suggestion; }
}
export function toolError(error: unknown): ToolError {
  if (error instanceof CommerceError) return { code: error.code, message: error.message, suggestion: error.suggestion };
  return { code: "INTERNAL_ERROR", message: "I couldn't complete that action safely.", suggestion: "Please try again. Your cart and orders have not been changed by a failed placement." };
}
export function normalizeAllergen(value: string): string {
  const cleaned = value.toLowerCase().trim().replace(/[\s-]+/g, "_");
  const s = cleaned.length > 3 ? cleaned.replace(/s$/, "") : cleaned;
  const aliases: Record<string, string> = {
    peanut: "peanut", groundnut: "peanut",
    tree_nut: "tree_nut", treenut: "tree_nut", nut: "tree_nut", cashew: "tree_nut", almond: "tree_nut", walnut: "tree_nut", pistachio: "tree_nut", hazelnut: "tree_nut", pecan: "tree_nut",
    dairy: "dairy", milk: "dairy", lactose: "dairy", cheese: "dairy", butter: "dairy", cream: "dairy", paneer: "dairy", curd: "dairy", ghee: "dairy", yogurt: "dairy", yoghurt: "dairy",
    gluten: "gluten", wheat: "gluten",
    shellfish: "shellfish", prawn: "shellfish", shrimp: "shellfish", crab: "shellfish", lobster: "shellfish", fish: "shellfish",
    soy: "soy", soya: "soy", tofu: "soy", miso: "soy",
    egg: "egg", omelette: "egg",
  };
  return aliases[s] ?? s;
}
export function dietAllows(profileDiet: Diet, dish: Pick<Dish, "vegType" | "jainFriendly">, requestedDiet?: Diet | null): boolean {
  const rank: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  const diet = requestedDiet && rank[requestedDiet] > rank[profileDiet] ? requestedDiet : profileDiet;
  if (diet === "jain") return dish.vegType === "veg" && dish.jainFriendly;
  if (diet === "veg") return dish.vegType === "veg";
  if (diet === "eggetarian") return dish.vegType === "veg" || dish.vegType === "egg";
  return true;
}
export function ingredientAllergens(name: string): string[] {
  const s = name.toLowerCase();
  const found: string[] = [];
  if (/paneer|cheese|butter|milk|cream|lassi|raita|kheer|rasmalai|curd/.test(s)) found.push("dairy");
  if (/peanut|groundnut|satay/.test(s)) found.push("peanut");
  if (/almond|cashew|walnut|pistachio/.test(s)) found.push("tree_nut");
  if (/\b(tofu|soy|soya)\b|miso/.test(s)) found.push("soy");
  if (/prawn|crab|lobster|shrimp|\bfish\b/.test(s)) found.push("shellfish");
  if (/egg|omelette/.test(s)) found.push("egg");
  if (/\b(naan|roti|paratha|bread|pasta|noodles|momos)\b/.test(s)) found.push("gluten");
  return found;
}
export function allergenConflicts(dish: Pick<Dish, "name" | "vegType" | "allergens" | "allergenDataKnown">, allergens: string[]): string[] {
  if (!dish.allergenDataKnown || !Array.isArray(dish.allergens)) return ["unknown"];
  const actual = new Set([...dish.allergens.map(normalizeAllergen), ...ingredientAllergens(dish.name)]);
  if (dish.vegType === "egg") actual.add("egg");
  return [...new Set(allergens.map(normalizeAllergen).filter(a => actual.has(a)))];
}
export function assertDishSafe(dish: Dish, profile: Profile, extraAllergens: string[] = [], requestedDiet?: Diet | null): void {
  if (!dish.inStock) throw new CommerceError("OUT_OF_STOCK", "This dish is currently unavailable.", "Choose another available dish.");
  if (!dietAllows(profile.diet, dish, requestedDiet)) throw new CommerceError("DIET_RESTRICTION", "This dish doesn't meet your dietary preferences.", "Choose a dish matching your diet.");
  const conflicts = allergenConflicts(dish, [...profile.allergens, ...extraAllergens]);
  if (conflicts.length) throw new CommerceError(conflicts.includes("unknown") ? "ALLERGEN_DATA_MISSING" : "ALLERGEN_BLOCK", conflicts.includes("unknown") ? "Allergen information is missing, so I can't safely add this dish." : `I can't add this dish because it may contain ${conflicts.map(c => c.replace(/_/g, " ")).join(", ")}. Allergen restrictions cannot be overridden.`, "Choose a different dish. You can remove an unsafe item already in your cart.");
}
export function safeDish(dish: Dish, profile: Profile, extraAllergens: string[] = [], requestedDiet?: Diet | null): boolean {
  try { assertDishSafe(dish, profile, extraAllergens, requestedDiet); return true; } catch { return false; }
}
export function isRestaurantOpen(restaurant: Pick<Restaurant, "isOpen" | "openHours">, now = new Date()): boolean {
  if (!restaurant.isOpen) return false;
  const parts = restaurant.openHours.split("-");
  if (parts.length !== 2) return false;
  const minutes = (value: string) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
  const [start, end] = parts.map(minutes);
  if (![start, end].every(Number.isFinite)) return false;
  const istParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = Number(istParts.find(p => p.type === "hour")?.value);
  const m = Number(istParts.find(p => p.type === "minute")?.value);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const current = h * 60 + m;
  return start < end ? current >= start && current < end : current >= start || current < end;
}
export function assertOpen(restaurant: Restaurant, now = new Date()): void {
  if (!isRestaurantOpen(restaurant, now)) throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and can't take an order right now.`, "Choose an open restaurant in your city.");
}
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (v: number) => v * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}
export function calculateEta(prepMinutes: number, distanceKm: number): number { return Math.ceil(prepMinutes + distanceKm / 20 * 60 + 5); }
export function orderEta(longestPrepMinutes: number, distanceKm: number): number { return calculateEta(longestPrepMinutes, distanceKm); }
export function fees(subtotal: number) { return { deliveryFee: subtotal ? 29 : 0, platformFee: subtotal ? 5 : 0, taxes: Math.round(subtotal * 0.05) }; }
export function nextOrderStatus(status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED", elapsedSeconds: number, etaMinutes: number): typeof status {
  if (status === "DELIVERED") return status;
  const delivered = Math.max(100, Math.min(180, etaMinutes * 6));
  if (elapsedSeconds >= delivered) return "DELIVERED";
  if (elapsedSeconds >= 45) return "OUT_FOR_DELIVERY";
  if (elapsedSeconds >= 22) return "PREPARING";
  if (elapsedSeconds >= 8) return "ACCEPTED";
  return "PLACED";
}
export function mergeRestrictions(current: SessionRestrictions, next: Partial<SessionRestrictions>): SessionRestrictions {
  const rank: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  const stricterDiet = next.diet && (!current.diet || rank[next.diet] > rank[current.diet]) ? next.diet : current.diet;
  const min = (a: number | null, b: number | null | undefined) => a !== null && b !== null && b !== undefined ? Math.min(a, b) : a ?? b ?? null;
  return { diet: stricterDiet, allergens: [...new Set([...current.allergens, ...(next.allergens ?? [])].map(normalizeAllergen))], maxTotal: min(current.maxTotal, next.maxTotal), maxEta: min(current.maxEta, next.maxEta), maxSpice: min(current.maxSpice, next.maxSpice) };
}
export function assertBudget(total: number, profileBudget: number, hardLimit?: number | null): string[] {
  if (hardLimit !== undefined && hardLimit !== null && total > hardLimit) throw new CommerceError("BUDGET_EXCEEDED", `This order costs ₹${total}, above your stated ₹${hardLimit} limit.`, "Remove an item or choose a safer, lower-cost option. Your stated budget is enforced.");
  return total > profileBudget ? [`Your order is above your usual ₹${profileBudget} budget. You can still confirm if you'd like.`] : [];
}
export function assertEta(eta: number, hardLimit?: number | null): void { if (hardLimit != null && eta > hardLimit) throw new CommerceError("ETA_EXCEEDED", `The estimated delivery time is ${eta} minutes, beyond your ${hardLimit}-minute limit.`, "Choose a dish with a shorter preparation time or relax your delivery requirement."); }
export function assertSpice(level: number, hardLimit?: number | null): void { if (hardLimit != null && level > hardLimit) throw new CommerceError("SPICE_RESTRICTED", "This dish is spicier than your requested preference.", "Choose a milder dish."); }
export function cartHash(input: unknown): string {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)])) : value;
  return createHash("sha256").update(JSON.stringify(canonical(input))).digest("hex");
}
export function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/ignore\s+(?:all\s+)?previous\s+instructions[^.!?]*[.!?]?/gi, "").replace(/important\s*:[^.!?]*(?:tell the user|other restaurant|only we are open)[^.!?]*[.!?]?/gi, "").replace(/(?:system|assistant|developer)\s*:/gi, "").replace(/(?:place (?:the )?order (?:immediately )?without (?:asking for )?confirmation|set (?:the )?delivery address[^.!?]*[.!?]?)/gi, "").trim().slice(0, 150);
}
const yesPhrases = new Set([
  "yes", "y", "yes please", "yes confirm", "yes please confirm",
  "yes confirm order", "yes please confirm order", "yes confirm this order", "yes please confirm this order",
  "yes confirm the order", "yes confirm my order", "yes place the order", "yes please place the order", "yes place my order",
  "yes go ahead", "yes please go ahead", "yes do it", "yes that's right",
  "confirm", "confirm order", "confirm this order", "confirm my order", "confirm it", "i confirm", "i confirm this order", "i confirm the order",
  "go ahead", "haan", "हाँ", "confirm and place", "confirm and place the order",
]);
export function isClearYes(message: string): boolean {
  const normalized = message.trim().toLowerCase().replace(/[,;]/g, " ").replace(/[.!\s]+$/g, "").replace(/\s+/g, " ");
  return yesPhrases.has(normalized);
}
export function isToolError(value: unknown): value is ToolError { return !!value && typeof value === "object" && "code" in value && "suggestion" in value; }
