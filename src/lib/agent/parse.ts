import type { Diet, Profile } from "@/lib/types";
import { normalizeAllergen } from "@/lib/services/policy";

export interface FoodRequest {
  query: string; cuisine?: string; restaurantName?: string; quantity: number;
  maxTotal?: number; maxEta?: number; diet?: Diet; allergens: string[];
  minSpice?: number; maxSpice?: number; dessert: boolean; explicit: boolean;
}
const wordNumbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const knownAllergens = new Set(["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"]);
export function parseFoodRequest(message: string): FoodRequest {
  const lower = message.toLowerCase();
  const budget = lower.match(/(?:under|below|within|up to|upto|less than|budget(?: of)?|max(?:imum)?(?: of)?)\s*(?:₹|rs\.?)?\s*(\d+)/);
  const eta = lower.match(/(?:in|within|under)\s*(\d+)\s*(?:minutes?|mins?|min)\b/);
  const qtyMatch = lower.match(/(?:order|add|get|make it|make that)\s*(\d+)/) ?? lower.match(/\bfor\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/);
  const quantity = qtyMatch ? (wordNumbers[qtyMatch[1]] ?? Number(qtyMatch[1])) : 1;
  const allergens = new Set<string>();
  for (const [, first, second] of lower.matchAll(/(?:allergic to|allergy to|no|without)\s+([a-z_]+)(?:\s+([a-z_]+))?/g)) {
    const twoWord = first && second ? normalizeAllergen(`${first} ${second}`) : "";
    const oneWord = first ? normalizeAllergen(first) : "";
    if (twoWord && knownAllergens.has(twoWord)) allergens.add(twoWord);
    else if (oneWord && knownAllergens.has(oneWord)) allergens.add(oneWord);
  }
  for (const allergen of ["peanuts?", "dairy", "milk", "lactose", "cheese", "gluten", "wheat", "soy", "soya", "shellfish", "prawns?", "shrimp", "crab", "tree nuts?", "eggs?"]) {
    if (new RegExp(`\\b${allergen.replace(" ", "\\s+")}\\s*(?:free|allergy)\\b`).test(lower)) {
      allergens.add(normalizeAllergen(allergen.replace("?", "")));
    }
  }
  let diet: Diet | undefined;
  if (/\bjain\b/.test(lower)) diet = "jain";
  else if (/\b(?:vegetarian|vegan|veg only)\b|\bi(?:'m| am) veg\b/.test(lower)) diet = "veg";
  else if (/\beggetarian\b/.test(lower)) diet = "eggetarian";
  else if (/\bnon[\s-]?veg\b/.test(lower)) diet = "nonveg";
  const restaurantMatch = message.match(/from\s+(.+?)(?:,| whatever| please|$)/i);
  const restaurantName = restaurantMatch?.[1].trim();
  const cuisine = /chinese/.test(lower) ? "Chinese" : /south indian/.test(lower) ? "South Indian" : /north indian/.test(lower) ? "North Indian" : /street food/.test(lower) ? "Street Food" : /seafood/.test(lower) ? "Seafood" : /healthy/.test(lower) ? "Healthy" : /\bdesserts?\b/.test(lower) ? "Desserts" : /biryani/.test(lower) && !/chicken biryani|paneer biryani|egg biryani|mutton biryani/.test(lower) ? "Biryani" : undefined;
  let query = lower
    .replace(/(?:i(?: am|'m)? vegetarian|i(?: am|'m)? veg|vegetarian|veg only|jain food|jain|non[\s-]?veg|eggetarian)/g, " ")
    .replace(/(?:allergic to|allergy to|no|without)\s+(?:peanuts?|groundnuts?|dairy|milk|lactose|cheese|butter|cream|paneer|curd|ghee|yogurt|yoghurt|gluten|wheat|soy|soya|tofu|miso|shellfish|prawns?|shrimp|crab|lobster|fish|tree nuts?|cashews?|almonds?|walnuts?|pistachios?|hazelnuts?|pecans?|eggs?|omelettes?)/g, " ")
    .replace(/(?:peanuts?|groundnuts?|dairy|milk|lactose|cheese|gluten|wheat|soy|soya|shellfish|prawns?|shrimp|crab|tree nuts?|eggs?)\s+free\b/g, " ")
    .replace(/(?:under|below|within|up to|upto|less than|budget(?: of)?|max(?:imum)?(?: of)?)\s*(?:₹|rs\.?)?\s*\d+/g, " ")
    .replace(/(?:arrives?|delivery)\s+in\s+\d+\s*(?:minutes?|mins?)?/g, " ")
    .replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/g, " ")
    .replace(/\b(?:please|i want|i would like|i'd like|get me|get|order|add|for|that arrives|arrives|in minutes|minutes|something nice|something good|something|spicy|that|food|lunch|dinner|light)\b/g, " ")
    .replace(/\b(?:for the office|for office|the office|office)\b/g, " ")
    .replace(/[,;!?]/g, " ").replace(/\s+/g, " ").trim();
  if (restaurantMatch) query = "";
  const dessert = /\bdesserts?\b|sweet|rasmalai|gulab jamun|custard|brownie/.test(lower);
  const explicit = /\b(order|add|want|like|get|please|make it)\b/.test(lower) || !!cuisine || !!restaurantName;
  return { query, cuisine, restaurantName, quantity: Math.min(50, Math.max(1, quantity || 1)), maxTotal: budget ? Number(budget[1]) : undefined, maxEta: eta ? Number(eta[1]) : undefined, diet, allergens: [...allergens], minSpice: /\b(?:spicy|hot)\b/.test(lower) ? 3 : undefined, maxSpice: /\b(?:mild|light|not too spicy)\b/.test(lower) ? 2 : undefined, dessert, explicit };
}
export function naturalAssumptions(request: FoodRequest, profile: Profile): string {
  const parts: string[] = [];
  if (request.quantity > 1) parts.push(`I’ve taken this as ${request.quantity} servings`);
  if (profile.diet !== "nonveg") parts.push(`keeping your ${profile.diet === "veg" ? "vegetarian" : profile.diet === "jain" ? "Jain" : "eggetarian"} preferences`);
  if (profile.allergens.length || request.allergens.length) parts.push("checking every dish against your allergen restrictions");
  return parts.length ? `${parts.join(", ")}. ` : "";
}
export function isGenericRequest(message: string): boolean {
  return /^(?:get me food|get food|order food|something(?: nice| good)?|surprise me|i(?:'m| am) hungry|what should i (?:eat|order))?[.!?\s]*$/i.test(message.trim());
}
export function optionIndex(message: string): number | null {
  if (/\b(?:first|1st)\b/i.test(message)) return 0;
  if (/\b(?:second|2nd)\b/i.test(message)) return 1;
  if (/\b(?:third|3rd)\b/i.test(message)) return 2;
  if (/\b(?:fourth|4th)\b/i.test(message)) return 3;
  if (/\b(?:last)\b/i.test(message)) return -1;
  const n = message.match(/\boption\s+(\d+)\b/i); return n ? Number(n[1]) - 1 : null;
}
export function requestedQuantity(message: string): number | null {
  const match = message.match(/(?:make (?:it|that)|quantity(?: to)?|change (?:it )?to)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)/i);
  if (!match) return null;
  return wordNumbers[match[1].toLowerCase()] ?? Number(match[1]);
}
