import restaurantData from "../../data/source/twiggy_genie_v1/restaurants.json";
import dishData from "../../data/source/twiggy_genie_v1/dishes.json";
import { db } from "@/db";
import { restaurants, dishes } from "@/db/schema";
import { CommerceError, sanitizeText } from "@/lib/services/policy";
import type { Dish, Restaurant } from "@/lib/types";

export const cityCoordinates: Record<string, { lat: number; lng: number; address: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.6412, address: "12th Main Road, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.076, lng: 72.8777, address: "Bandra West, Mumbai" },
  Delhi: { lat: 28.6139, lng: 77.209, address: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.385, lng: 78.4867, address: "Banjara Hills, Hyderabad" },
  Chennai: { lat: 13.0827, lng: 80.2707, address: "T. Nagar, Chennai" },
  Pune: { lat: 18.5204, lng: 73.8567, address: "Koregaon Park, Pune" },
};
export function defaultAddress(city: string) {
  const exact = Object.keys(cityCoordinates).find(c => c.toLowerCase() === city.toLowerCase());
  if (!exact) throw new CommerceError("CITY_UNSUPPORTED", "Twiggy currently delivers in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune.", "Choose one of the six supported Indian cities.");
  return { city: exact, ...cityCoordinates[exact] };
}
const dishImageSlugs: Record<string, string> = {
  "aloo paratha": "aloo-paratha",
  "bhel puri": "bhel-puri",
  "butter chicken": "butter-chicken",
  "chettinad chicken": "chettinad-chicken",
  "chicken kathi roll": "chicken-kathi-roll",
  "chilli paneer": "chilli-paneer",
  "chocolate brownie": "chocolate-brownie",
  "chole bhature": "chole-bhature",
  "crab masala": "crab-masala",
  "dabeli": "dabeli",
  "dal makhani": "dal-makhani",
  "egg biryani": "egg-biryani",
  "egg fried rice": "egg-fried-rice",
  "fish fry": "fish-fry",
  "fruit custard": "fruit-custard",
  "grilled chicken bowl": "grilled-chicken-bowl",
  "gulab jamun": "gulab-jamun",
  "hyderabadi chicken biryani": "hyderabadi-chicken-biryani",
  "idli sambar": "idli-sambar",
  "jeera rice": "jeera-rice",
  "kadai paneer": "kadai-paneer",
  "kung pao chicken": "kung-pao-chicken",
  "lemon rice": "lemon-rice",
  "masala dosa": "masala-dosa",
  "medu vada": "medu-vada",
  "millet khichdi": "millet-khichdi",
  "mutton biryani": "mutton-biryani",
  "mysore masala dosa": "mysore-masala-dosa",
  "paneer biryani": "paneer-biryani",
  "paneer butter masala": "paneer-butter-masala",
  "paneer tikka salad": "paneer-tikka-salad",
  "pani puri": "pani-puri",
  "pav bhaji": "pav-bhaji",
  "peanut chikki": "peanut-chikki",
  "prawn curry": "prawn-curry",
  "quinoa salad": "quinoa-salad",
  "rasmalai": "rasmalai",
  "rava upma": "rava-upma",
  "rogan josh": "rogan-josh",
  "schezwan fried rice": "schezwan-fried-rice",
  "sprouts chaat": "sprouts-chaat",
  "vada pav": "vada-pav",
  "veg dum biryani": "veg-dum-biryani",
  "veg hakka noodles": "veg-hakka-noodles",
  "veg manchurian": "veg-manchurian",
  "veg thali": "veg-thali",
  "veg thali (coastal)": "veg-thali-coastal",
};
export function foodImage(name: string, cuisine = "", nonveg = false): string {
  const full = name.toLowerCase().trim();
  if (full && dishImageSlugs[full]) return `/images/dishes/${dishImageSlugs[full]}.jpg`;
  const base = full.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (base && dishImageSlugs[base]) return `/images/dishes/${dishImageSlugs[base]}.jpg`;
  const s = `${full} ${cuisine}`.toLowerCase();
  if (/seafood|prawn|crab|fish/.test(s)) return "/images/dishes/prawn-curry.jpg";
  if (/dosa|south indian|idli|upma/.test(s)) return "/images/cuisines/dosa.jpg";
  if (/biryani|rice/.test(s) && !/dessert|kheer/.test(s)) return nonveg ? "/images/cuisines/biryani.jpg" : "/images/cuisines/rice.jpg";
  if (/paneer|tikka/.test(s)) return "/images/cuisines/paneer.jpg";
  if (/dessert|sweet|rasmalai|kheer|gulab|jamun/.test(s)) return "/images/cuisines/dessert.jpg";
  if (/healthy|salad|bowl/.test(s)) return "/images/cuisines/bowl.jpg";
  if (/street|chaat/.test(s)) return "/images/cuisines/chaat.jpg";
  if (/chinese|noodle|manchurian/.test(s)) return "/images/cuisines/chinese.jpg";
  if (/north indian|thali|dal|curry/.test(s)) return nonveg ? "/images/cuisines/biryani.jpg" : "/images/cuisines/thali.jpg";
  return nonveg ? "/images/cuisines/biryani.jpg" : "/images/cuisines/paneer.jpg";
}
export function toRestaurant(row: typeof restaurants.$inferSelect): Restaurant {
  return { id: row.id, name: sanitizeText(row.name), city: row.city, cuisine: sanitizeText(row.cuisine), lat: row.lat, lng: row.lng, rating: row.rating, openHours: row.openHours, isOpen: row.isOpen, priceBand: row.priceBand, image: row.image };
}
export function toDish(row: typeof dishes.$inferSelect): Dish {
  return { id: row.id, restaurantId: row.restaurantId, name: sanitizeText(row.name), vegType: row.vegType, jainFriendly: row.jainFriendly, spiceLevel: row.spiceLevel, allergens: row.allergens, allergenDataKnown: row.allergenDataKnown, price: row.price, prepMinutes: row.prepMinutes, rating: row.rating, inStock: row.inStock, image: row.image };
}
let seedPromise: Promise<void> | null = null;
export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) seedPromise = seedCatalog().catch(error => { seedPromise = null; throw error; });
  return seedPromise;
}
async function seedCatalog(): Promise<void> {
  const existing = await db.select({ id: restaurants.id }).from(restaurants).limit(1);
  if (existing.length) return;
  await db.transaction(async tx => {
    await tx.insert(restaurants).values(restaurantData.map(r => ({ id: r.id, name: sanitizeText(r.name), description: sanitizeText(r.description), city: r.city, cuisine: sanitizeText(r.cuisine), lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band, image: foodImage("", r.cuisine) }))).onConflictDoNothing();
    for (let i = 0; i < dishData.length; i += 250) {
      const restaurantById = new Map(restaurantData.map(r => [r.id, r]));
      await tx.insert(dishes).values(dishData.slice(i, i + 250).map(d => ({ id: d.id, restaurantId: d.restaurant_id, name: sanitizeText(d.name), vegType: d.veg_type as "veg" | "egg" | "nonveg", jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens, allergenDataKnown: Array.isArray(d.allergens), price: d.price, prepMinutes: d.prep_minutes, rating: d.rating, inStock: true, image: foodImage(d.name, restaurantById.get(d.restaurant_id)?.cuisine, d.veg_type !== "veg") }))).onConflictDoNothing();
    }
  });
}
