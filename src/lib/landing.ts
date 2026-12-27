import restaurantData from "../../data/source/twiggy_genie_v1/restaurants.json";
import dishData from "../../data/source/twiggy_genie_v1/dishes.json";
import { cityCoordinates, foodImage } from "@/lib/catalog";
import { calculateEta, fees, haversineKm, isRestaurantOpen, safeDish, sanitizeText } from "@/lib/services/policy";
import type { CartView, DishMatch, Profile, Restaurant, Workspace } from "@/lib/types";

export function landingWorkspace(): Workspace {
  const profile: Profile = { name: "Ananya Sharma", city: "Bengaluru", ...cityCoordinates.Bengaluru, diet: "veg", allergens: ["peanut"], budget: 500 };
  const now = new Date();
  const restaurantMap = new Map(restaurantData.map(r => [r.id, r]));
  const restaurantView = (r: typeof restaurantData[number]): Restaurant => ({ id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band, image: foodImage("", r.cuisine) });
  const available: DishMatch[] = [];
  for (const d of dishData) {
    const r = restaurantMap.get(d.restaurant_id);
    if (!r || r.city !== profile.city) continue;
    const restaurant = restaurantView(r);
    const dish = { id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type as "veg" | "egg" | "nonveg", jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens, allergenDataKnown: true, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating, inStock: true, image: foodImage(d.name, r.cuisine, d.veg_type !== "veg") };
    if (!isRestaurantOpen(restaurant, now) || !safeDish(dish, profile) || d.rating < 4 || d.price > 350) continue;
    available.push({ ...dish, restaurantName: restaurant.name, etaMinutes: calculateEta(d.prep_minutes, haversineKm(r.lat, r.lng, profile.lat, profile.lng)) });
  }
  available.sort((a, b) => b.rating - a.rating);
  const chosen: DishMatch[] = [];
  for (const name of ["Paneer Tikka Salad", "Masala Dosa", "Sprouts Chaat"]) { const found = available.find(d => d.name === name && !chosen.some(c => c.restaurantId === d.restaurantId)); if (found) chosen.push(found); }
  for (const dish of available) if (chosen.length < 3 && !chosen.some(c => c.id === dish.id)) chosen.push(dish);
  const starter = chosen[0];
  const bill = starter ? fees(starter.price) : { deliveryFee: 0, platformFee: 0, taxes: 0 };
  const cart: CartView = { id: "preview", restaurantId: starter?.restaurantId ?? null, restaurantName: starter?.restaurantName ?? null, items: starter ? [{ id: `starter-${starter.id}`, dishId: starter.id, name: starter.name, quantity: 1, price: starter.price, image: starter.image, vegType: starter.vegType, allergens: starter.allergens ?? [], spiceLevel: starter.spiceLevel, prepMinutes: starter.prepMinutes }] : [], subtotal: starter?.price ?? 0, ...bill, total: (starter?.price ?? 0) + bill.deliveryFee + bill.platformFee + bill.taxes, etaMinutes: starter?.etaMinutes ?? null, warnings: [], blocked: false, itemCount: starter ? 1 : 0, starterCart: true };
  return { user: { id: "preview", name: profile.name, email: "", isGuest: true, profile }, cart, recommendations: chosen, orders: [], conversationId: "", messages: [], assistantMode: process.env.LLM_API_KEY && process.env.LLM_MODEL ? "connected" : "built-in" };
}
void sanitizeText;
