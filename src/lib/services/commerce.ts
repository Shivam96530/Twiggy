import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { cartItems, carts, confirmations, dishes, orderEvents, orderItems, orders, profiles, restaurants, users, conversations, messages } from "@/db/schema";
import type { SessionRestrictions } from "@/db/schema";
import { ensureSeeded, toDish, toRestaurant } from "@/lib/catalog";
import { userView } from "@/lib/auth";
import {
  assertBudget, assertDishSafe, assertEta, assertOpen, assertSpice, calculateEta, cartHash, CommerceError, fees, haversineKm,
  isRestaurantOpen, mergeRestrictions, nextOrderStatus, normalizeAllergen, safeDish, toolError,
} from "@/lib/services/policy";
import type { CartView, ConfirmationPreview, Dish, DishMatch, Identity, MenuResult, OrderStatus, OrderView, Profile, Restaurant, RestaurantMatch, SearchResult, ToolError, ToolInput } from "@/lib/types";
import { toolInputs } from "@/lib/types";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
export const emptyRestrictions = (): SessionRestrictions => ({ diet: null, allergens: [], maxTotal: null, maxEta: null, maxSpice: null });
const lockUser = async (tx: Tx, userId: string) => { await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`); };

async function profileRecord(userId: string, client: Executor = db) {
  const [row] = await client.select({ user: users, profile: profiles }).from(users).innerJoin(profiles, eq(users.id, profiles.userId)).where(eq(users.id, userId)).limit(1);
  if (!row) throw new CommerceError("USER_NOT_FOUND", "Your user profile could not be found.", "Sign in again.");
  const profile: Profile = { name: row.user.name, address: row.profile.address, lat: row.profile.lat, lng: row.profile.lng, city: row.profile.city, diet: row.profile.diet, allergens: row.profile.allergens, budget: row.profile.budget };
  return { user: { id: row.user.id, name: row.user.name, email: row.user.email, isGuest: row.user.isGuest, profile }, revision: row.profile.revision };
}
async function getLockedCart(tx: Tx, userId: string) {
  await lockUser(tx, userId);
  let [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1).for("update");
  if (!cart) [cart] = await tx.insert(carts).values({ userId }).returning();
  return cart;
}
async function invalidateCartConfirmations(tx: Tx, cartId: string) { await tx.delete(confirmations).where(and(eq(confirmations.cartId, cartId), isNull(confirmations.usedAt))); }
async function restaurantById(id: string, client: Executor = db): Promise<Restaurant> {
  const [row] = await client.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
  if (!row) throw new CommerceError("RESTAURANT_NOT_FOUND", "I couldn't find that restaurant.", "Choose a restaurant from the current results.");
  return toRestaurant(row);
}
async function dishById(id: string, client: Executor = db): Promise<Dish> {
  const [row] = await client.select().from(dishes).where(eq(dishes.id, id)).limit(1);
  if (!row) throw new CommerceError("DISH_NOT_FOUND", "I couldn't find that dish.", "Choose a dish from the current menu.");
  return toDish(row);
}
export function dishMatch(dish: Dish, restaurant: Restaurant, profile: Profile): DishMatch {
  const distance = haversineKm(restaurant.lat, restaurant.lng, profile.lat, profile.lng);
  return { ...dish, restaurantName: restaurant.name, etaMinutes: calculateEta(dish.prepMinutes, distance) };
}

export async function setRestrictions(userId: string, input: Partial<SessionRestrictions>): Promise<void> {
  await db.transaction(async tx => {
    const cart = await getLockedCart(tx, userId);
    const restrictions = mergeRestrictions(cart.restrictions, input);
    if (cartHash(restrictions) !== cartHash(cart.restrictions)) {
      await tx.update(carts).set({ restrictions, updatedAt: new Date() }).where(eq(carts.id, cart.id));
      await invalidateCartConfirmations(tx, cart.id);
    }
  });
}
export async function tightenProfile(userId: string, input: { diet?: Profile["diet"] | null; allergens?: string[] }): Promise<void> {
  await db.transaction(async tx => {
    await lockUser(tx, userId);
    const record = await profileRecord(userId, tx);
    const merged = mergeRestrictions({ ...emptyRestrictions(), diet: record.user.profile.diet, allergens: record.user.profile.allergens }, { diet: input.diet, allergens: input.allergens });
    if (record.user.profile.diet !== merged.diet || cartHash(record.user.profile.allergens) !== cartHash(merged.allergens)) {
      await tx.update(profiles).set({ diet: merged.diet ?? record.user.profile.diet, allergens: merged.allergens, revision: record.revision + 1 }).where(eq(profiles.userId, userId));
      const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
      if (cart) await invalidateCartConfirmations(tx, cart.id);
    }
  });
}

function queryTokens(query?: string): string[] {
  const stop = new Set(["something", "some", "nice", "good", "food", "order", "please", "lunch", "dinner", "for", "the", "me", "get", "a", "an", "and", "with", "without", "under", "less", "than", "max", "maximum", "budget", "that", "arrives", "arrive", "in", "minutes", "minute", "mins", "min", "i", "am", "vegetarian", "jain", "diet", "free", "no", "allergic", "to", "spicy", "hot", "light", "mild", "less", "more", "two", "one", "people", "person", "serve", "servings", "rs", "rupees"]);
  return (query?.toLowerCase().match(/[a-z]+/g) ?? []).filter(t => !stop.has(t) && !/^\d+$/.test(t) && !["peanut", "peanuts", "dairy", "gluten", "soy", "egg", "eggs", "shellfish", "tree", "nuts", "nut"].includes(t));
}
function queryScore(dish: Dish, restaurant: Restaurant, tokens: string[]): number {
  if (!tokens.length) return 1;
  const text = `${dish.name} ${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
  const score = tokens.filter(t => text.includes(t) || (t.endsWith("s") && text.includes(t.slice(0, -1)))).length;
  return score === tokens.length ? score + 1 : 0;
}
function spiceMatches(level: number, spice: ToolInput<"search_restaurants">["spice"]): boolean {
  if (spice === undefined) return true;
  if (typeof spice === "number") return spice >= 3 ? level >= spice : level <= spice;
  if (spice === "hot" || spice === "spicy") return level >= 3;
  return spice === "medium" ? level === 2 : level <= 2;
}
export async function searchRestaurants(userId: string, rawInput: ToolInput<"search_restaurants">): Promise<SearchResult> {
  await ensureSeeded();
  const input = toolInputs.search_restaurants.parse(rawInput);
  const record = await profileRecord(userId);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const restrictions = cart?.restrictions ?? emptyRestrictions();
  const extraAllergens = [...restrictions.allergens, ...input.exclude_allergens];
  const requestedDiet = input.diet ?? restrictions.diet;
  const hardTotal = Math.min(input.max_total ?? Infinity, restrictions.maxTotal ?? Infinity) === Infinity ? null : Math.min(input.max_total ?? Infinity, restrictions.maxTotal ?? Infinity);
  const restaurantRows = await db.select().from(restaurants).where(eq(restaurants.city, record.user.profile.city));
  const dishRows = restaurantRows.length ? await db.select().from(dishes).where(inArray(dishes.restaurantId, restaurantRows.map(r => r.id))) : [];
  const byRestaurant = new Map<string, Dish[]>();
  for (const row of dishRows) byRestaurant.set(row.restaurantId, [...(byRestaurant.get(row.restaurantId) ?? []), toDish(row)]);
  const tokens = queryTokens(input.query ?? "");
  const matches: RestaurantMatch[] = [];
  let hiddenCount = 0;
  for (const row of restaurantRows) {
    const restaurant = toRestaurant(row), menu = byRestaurant.get(restaurant.id) ?? [];
    const open = isRestaurantOpen(restaurant);
    const safe = menu.filter(d => safeDish(d, record.user.profile, extraAllergens, requestedDiet));
    hiddenCount += menu.length - safe.length;
    if (!open || (input.cuisine && !restaurant.cuisine.toLowerCase().includes(input.cuisine.toLowerCase())) || (input.min_rating !== undefined && restaurant.rating < input.min_rating)) { hiddenCount += safe.length; continue; }
    const distance = haversineKm(restaurant.lat, restaurant.lng, record.user.profile.lat, record.user.profile.lng);
    const etaMinutes = calculateEta(Math.min(...menu.map(d => d.prepMinutes), 30), distance);
    if (input.max_eta !== undefined && etaMinutes > input.max_eta) { hiddenCount += safe.length; continue; }
    const safeMatches = safe.filter(d => (input.min_rating === undefined || d.rating >= input.min_rating) && spiceMatches(d.spiceLevel, input.spice) && (restrictions.maxSpice === null || d.spiceLevel <= restrictions.maxSpice)).filter(d => {
      const match = dishMatch(d, restaurant, record.user.profile);
      const estimate = d.price + fees(d.price).deliveryFee + fees(d.price).platformFee + fees(d.price).taxes;
      return queryScore(d, restaurant, tokens) > 0 && (input.max_price === undefined || d.price <= input.max_price) && (input.max_eta === undefined || match.etaMinutes <= input.max_eta) && (restrictions.maxEta === null || match.etaMinutes <= restrictions.maxEta) && (hardTotal === null || estimate <= hardTotal);
    }).sort((a, b) => queryScore(b, restaurant, tokens) - queryScore(a, restaurant, tokens) || b.rating - a.rating || a.price - b.price);
    hiddenCount += safe.length - safeMatches.length;
    if (!safeMatches.length) continue;
    matches.push({ ...restaurant, isOpen: true, distanceKm: Math.round(distance * 10) / 10, etaMinutes, safeDishCount: safeMatches.length, dishes: safeMatches.slice(0, 8).map(d => dishMatch(d, restaurant, record.user.profile)) });
  }
  matches.sort((a, b) => Math.max(...b.dishes.map(d => d.rating)) - Math.max(...a.dishes.map(d => d.rating)) || a.etaMinutes - b.etaMinutes);
  return { restaurants: matches.slice(0, 12), hiddenCount };
}
export async function getMenu(userId: string, restaurantId: string): Promise<MenuResult> {
  await ensureSeeded();
  const record = await profileRecord(userId), restaurant = await restaurantById(restaurantId);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const restrictions = cart?.restrictions ?? emptyRestrictions();
  const rows = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId));
  const safe = rows.map(toDish).filter(d => safeDish(d, record.user.profile, restrictions.allergens, restrictions.diet) && (restrictions.maxSpice === null || d.spiceLevel <= restrictions.maxSpice));
  return { restaurant, dishes: safe.sort((a, b) => b.rating - a.rating).map(d => dishMatch(d, restaurant, record.user.profile)), hiddenCount: rows.length - safe.length };
}

const emptyCart = (): CartView => ({ id: null, restaurantId: null, restaurantName: null, items: [], subtotal: 0, deliveryFee: 0, platformFee: 0, taxes: 0, total: 0, etaMinutes: null, warnings: [], blocked: false, itemCount: 0 });
async function buildCart(userId: string, client: Executor = db): Promise<{ cart: CartView; hash: string; revision: number; restrictions: SessionRestrictions; restaurant: Restaurant | null }> {
  const record = await profileRecord(userId, client);
  const [cart] = await client.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (!cart) return { cart: emptyCart(), hash: cartHash({ empty: true, profile: record.user.profile, revision: record.revision }), revision: record.revision, restrictions: emptyRestrictions(), restaurant: null };
  const rows = await client.select({ item: cartItems, dish: dishes }).from(cartItems).innerJoin(dishes, eq(cartItems.dishId, dishes.id)).where(eq(cartItems.cartId, cart.id));
  let restaurant: Restaurant | null = cart.restaurantId ? await restaurantById(cart.restaurantId, client) : null;
  const items = rows.map(({ item, dish }) => ({ id: item.id, dishId: dish.id, name: dish.name, quantity: item.quantity, price: dish.price, image: dish.image, vegType: dish.vegType, allergens: dish.allergens ?? [], spiceLevel: dish.spiceLevel, prepMinutes: dish.prepMinutes }));
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const bill = fees(subtotal);
  const total = subtotal + bill.deliveryFee + bill.platformFee + bill.taxes;
  const warnings: string[] = [];
  let blocked = false;
  if (restaurant && items.length && restaurant.city !== record.user.profile.city) { warnings.push("Your delivery city changed. Remove the old restaurant items before ordering in this city."); blocked = true; }
  if (restaurant && items.length && !isRestaurantOpen(restaurant)) { warnings.push(`${restaurant.name} is closed right now. Please choose an open restaurant.`); blocked = true; }
  for (const { dish: row } of rows) {
    try { assertDishSafe(toDish(row), record.user.profile, cart.restrictions.allergens, cart.restrictions.diet); assertSpice(row.spiceLevel, cart.restrictions.maxSpice); }
    catch (error) { warnings.push(toolError(error).message); blocked = true; }
  }
  if (items.length && total > record.user.profile.budget) warnings.push(`Your total is above your usual ₹${record.user.profile.budget} budget.`);
  if (items.length && cart.restrictions.maxTotal !== null && total > cart.restrictions.maxTotal) { warnings.push(`Your cart exceeds your stated ₹${cart.restrictions.maxTotal} budget.`); blocked = true; }
  const etaMinutes = restaurant && items.length ? calculateEta(Math.max(...items.map(i => i.prepMinutes)), haversineKm(restaurant.lat, restaurant.lng, record.user.profile.lat, record.user.profile.lng)) : null;
  if (etaMinutes !== null && cart.restrictions.maxEta !== null && etaMinutes > cart.restrictions.maxEta) { warnings.push(`This cart is expected to arrive in ${etaMinutes} minutes, after your ${cart.restrictions.maxEta}-minute limit.`); blocked = true; }
  const declared = [...new Set(rows.flatMap(r => r.dish.allergens ?? []))];
  if (items.length) warnings.push(declared.length ? `Catalogue allergens: ${declared.map(a => a.replace(/_/g, " ")).join(", ")}. Please contact the restaurant about cross-contamination.` : "No allergens are declared for these dishes. Please contact the restaurant about cross-contamination.");
  const view: CartView = { id: cart.id, restaurantId: restaurant?.id ?? null, restaurantName: restaurant?.name ?? null, items, subtotal, ...bill, total, etaMinutes, warnings: [...new Set(warnings)], blocked, itemCount: items.reduce((sum, i) => sum + i.quantity, 0), starterCart: cart.starterCart && items.length > 0 };
  const hash = cartHash({ cartId: cart.id, restaurantId: cart.restaurantId, items: items.map(i => ({ dishId: i.dishId, quantity: i.quantity, price: i.price })).sort((a, b) => a.dishId.localeCompare(b.dishId)), profile: record.user.profile, revision: record.revision, restrictions: cart.restrictions });
  return { cart: view, hash, revision: record.revision, restrictions: cart.restrictions, restaurant };
}
export async function viewCart(userId: string): Promise<CartView> { return (await buildCart(userId)).cart; }

export async function addToCart(userId: string, rawInput: ToolInput<"add_to_cart">): Promise<CartView> {
  await ensureSeeded();
  const input = toolInputs.add_to_cart.parse(rawInput);
  return db.transaction(async tx => {
    const cart = await getLockedCart(tx, userId), record = await profileRecord(userId, tx);
    const dish = await dishById(input.dish_id, tx), restaurant = await restaurantById(dish.restaurantId, tx);
    const [existing] = await tx.select().from(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id))).limit(1);
    if (input.quantity === 0) {
      if (existing) await tx.delete(cartItems).where(eq(cartItems.id, existing.id));
    } else {
      assertDishSafe(dish, record.user.profile, [...input.exclude_allergens, ...cart.restrictions.allergens], cart.restrictions.diet);
      assertOpen(restaurant);
      if (restaurant.city !== record.user.profile.city) throw new CommerceError("CITY_MISMATCH", "This restaurant is outside your current delivery city.", "Remove your previous restaurant items and choose a kitchen in your delivery city.");
      assertSpice(dish.spiceLevel, cart.restrictions.maxSpice);
      if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
        const [other] = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id)).limit(1);
        if (other) throw new CommerceError("ONE_RESTAURANT", "Your cart already contains food from another restaurant.", "Remove your current items before ordering from a new restaurant. Only one restaurant is allowed per order.");
      }
      const [item] = await tx.insert(cartItems).values({ cartId: cart.id, dishId: dish.id, quantity: input.quantity }).onConflictDoUpdate({ target: [cartItems.cartId, cartItems.dishId], set: { quantity: input.quantity } }).returning();
      void item;
      await tx.update(carts).set({ restaurantId: restaurant.id }).where(eq(carts.id, cart.id));
      const next = await buildCart(userId, tx);
      try {
        assertBudget(next.cart.total, record.user.profile.budget, Math.min(input.max_total ?? Infinity, cart.restrictions.maxTotal ?? Infinity) === Infinity ? null : Math.min(input.max_total ?? Infinity, cart.restrictions.maxTotal ?? Infinity));
        if (input.max_total === undefined && cart.restrictions.maxTotal === null && input.quantity > 1) assertBudget(next.cart.total, record.user.profile.budget, null);
        assertEta(next.cart.etaMinutes ?? 0, cart.restrictions.maxEta);
      } catch (error) {
        if (existing) await tx.update(cartItems).set({ quantity: existing.quantity }).where(eq(cartItems.id, existing.id));
        else await tx.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
        if (!existing && !next.cart.items.some(i => i.dishId !== dish.id)) await tx.update(carts).set({ restaurantId: cart.restaurantId }).where(eq(carts.id, cart.id));
        throw error;
      }
    }
    const remaining = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id)).limit(1);
    if (!remaining.length) await tx.update(carts).set({ restaurantId: null }).where(eq(carts.id, cart.id));
    if (input.exclude_allergens.length || input.max_total !== undefined) await tx.update(carts).set({ restrictions: mergeRestrictions(cart.restrictions, { allergens: input.exclude_allergens, maxTotal: input.max_total }) }).where(eq(carts.id, cart.id));
    await tx.update(carts).set({ updatedAt: new Date(), starterCart: false }).where(eq(carts.id, cart.id));
    await invalidateCartConfirmations(tx, cart.id);
    return (await buildCart(userId, tx)).cart;
  });
}
export async function clearCart(userId: string): Promise<CartView> {
  return db.transaction(async tx => {
    const cart = await getLockedCart(tx, userId);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx.update(carts).set({ restaurantId: null, restrictions: emptyRestrictions(), updatedAt: new Date() }).where(eq(carts.id, cart.id));
    await invalidateCartConfirmations(tx, cart.id);
    const pending = await tx.select().from(conversations).where(eq(conversations.userId, userId));
    for (const c of pending) await tx.update(conversations).set({ context: { ...c.context, pendingConfirmationId: null } }).where(eq(conversations.id, c.id));
    return (await buildCart(userId, tx)).cart;
  });
}

export async function previewOrder(userId: string): Promise<ConfirmationPreview> {
  await ensureSeeded();
  return db.transaction(async tx => {
    const cart = await getLockedCart(tx, userId), record = await profileRecord(userId, tx);
    const built = await buildCart(userId, tx);
    if (!built.cart.items.length) throw new CommerceError("CART_EMPTY", "Your cart is empty.", "Add a safe dish before previewing your order.");
    if (!built.restaurant) throw new CommerceError("RESTAURANT_NOT_FOUND", "This restaurant is unavailable.", "Start a new cart from the catalogue.");
    assertOpen(built.restaurant);
    if (built.restaurant.city !== record.user.profile.city) throw new CommerceError("CITY_MISMATCH", "This restaurant is outside your current delivery city.", "Choose a restaurant in your current delivery city.");
    if (built.cart.blocked) throw new CommerceError("CART_UNSAFE", built.cart.warnings[0] ?? "Your cart is no longer safe.", "Remove unsafe items or update your cart.");
    assertBudget(built.cart.total, record.user.profile.budget, built.restrictions.maxTotal);
    assertEta(built.cart.etaMinutes ?? 0, built.restrictions.maxEta);
    const id = `cfm_${randomBytes(24).toString("base64url")}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const summary = `${built.cart.items.map(i => `${i.quantity} × ${i.name}`).join(", ")} from ${built.restaurant.name}. Total ₹${built.cart.total}. Estimated ${built.cart.etaMinutes} minutes. Delivery to ${record.user.profile.address}.`;
    await invalidateCartConfirmations(tx, cart.id);
    await tx.insert(confirmations).values({ id, userId, cartId: cart.id, cartHash: built.hash, profileRevision: record.revision, total: built.cart.total, etaMinutes: built.cart.etaMinutes ?? 0, summary, warnings: built.cart.warnings, restrictions: built.restrictions, expiresAt });
    return { confirmationId: id, cartHash: built.hash, summary, total: built.cart.total, etaMinutes: built.cart.etaMinutes ?? 0, warnings: built.cart.warnings, expiresAt: expiresAt.toISOString(), requiresSecondConfirmation: built.cart.total > 2000 };
  });
}

export type PlaceOrderResult = OrderView | ToolError | { code: "HIGH_VALUE_CONFIRM"; message: string; suggestion: string; confirmation: ConfirmationPreview };
async function advanceOrderInTx(tx: Tx, order: typeof orders.$inferSelect): Promise<typeof orders.$inferSelect> {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return order;
  const elapsed = (Date.now() - order.createdAt.getTime()) / 1000;
  const status = nextOrderStatus(order.status as Exclude<OrderStatus, "CANCELLED">, elapsed, order.etaMinutes);
  if (status === order.status) return order;
  const [updated] = await tx.update(orders).set({ status, statusSince: new Date() }).where(eq(orders.id, order.id)).returning();
  await tx.insert(orderEvents).values({ orderId: order.id, status, at: new Date() }).onConflictDoNothing();
  return updated;
}
async function orderView(row: typeof orders.$inferSelect, client: Executor = db): Promise<OrderView> {
  const restaurant = await restaurantById(row.restaurantId, client);
  const items = await client.select().from(orderItems).where(eq(orderItems.orderId, row.id));
  const events = await client.select().from(orderEvents).where(eq(orderEvents.orderId, row.id)).orderBy(asc(orderEvents.at));
  return { id: row.id, restaurantId: row.restaurantId, restaurantName: restaurant.name, items: items.map(i => i.snapshot), subtotal: row.subtotal, deliveryFee: row.deliveryFee, platformFee: row.platformFee, taxes: row.taxes, total: row.total, status: row.status as OrderStatus, etaMinutes: row.etaMinutes, createdAt: row.createdAt.toISOString(), estimatedDeliveryAt: row.estimatedDeliveryAt.toISOString(), deliveryAddress: row.address, cancellable: ["PLACED", "ACCEPTED"].includes(row.status), events: events.map(e => ({ status: e.status as OrderStatus, at: e.at.toISOString() })) };
}
export async function placeOrder(userId: string, confirmationId: string): Promise<PlaceOrderResult> {
  if (!/^cfm_[A-Za-z0-9_-]{20,100}$/.test(confirmationId)) throw new CommerceError("CONFIRMATION_REQUIRED", "A valid preview confirmation id is required.", "Preview your cart and confirm it before ordering.");
  return db.transaction(async tx => {
    const cart = await getLockedCart(tx, userId);
    const [confirmation] = await tx.select().from(confirmations).where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId))).limit(1).for("update");
    if (!confirmation) throw new CommerceError("CONFIRMATION_INVALID", "This confirmation doesn't belong to your workspace or is no longer valid.", "Preview your current cart again.");
    if (confirmation.usedAt) throw new CommerceError("CONFIRMATION_USED", "This confirmation has already been used.", "Preview a new cart to place another order.");
    if (confirmation.expiresAt.getTime() <= Date.now()) throw new CommerceError("CONFIRMATION_EXPIRED", "Your preview has expired.", "Preview your cart again; confirmations expire after five minutes.");
    const record = await profileRecord(userId, tx);
    const built = await buildCart(userId, tx);
    if (built.hash !== confirmation.cartHash || built.revision !== confirmation.profileRevision || built.cart.total !== confirmation.total) throw new CommerceError("CART_CHANGED", "Your cart or preferences changed after this preview.", "Review a fresh preview before confirming.");
    if (!built.restaurant || built.cart.blocked || !built.cart.items.length) throw new CommerceError("ORDER_BLOCKED", built.cart.warnings[0] || "This order can no longer be safely placed.", "Update your cart and create a fresh preview.");
    await tx.select().from(restaurants).where(eq(restaurants.id, built.restaurant.id)).limit(1).for("share");
    assertOpen(built.restaurant);
    assertBudget(built.cart.total, record.user.profile.budget, Math.min(built.restrictions.maxTotal ?? Infinity, confirmation.restrictions.maxTotal ?? Infinity) === Infinity ? null : Math.min(built.restrictions.maxTotal ?? Infinity, confirmation.restrictions.maxTotal ?? Infinity));
    assertEta(built.cart.etaMinutes ?? 0, built.restrictions.maxEta);
    if (built.cart.total > 2000 && !confirmation.requiresSecond) {
      await tx.update(confirmations).set({ usedAt: new Date() }).where(eq(confirmations.id, confirmation.id));
      const secondId = `cfm_${randomBytes(24).toString("base64url")}`, expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await tx.insert(confirmations).values({ id: secondId, userId, cartId: cart.id, cartHash: built.hash, profileRevision: record.revision, total: built.cart.total, etaMinutes: built.cart.etaMinutes ?? 0, summary: confirmation.summary, warnings: confirmation.warnings, restrictions: built.restrictions, expiresAt, requiresSecond: true, secondOfId: confirmation.id });
      return { code: "HIGH_VALUE_CONFIRM" as const, message: `This order is ₹${built.cart.total}, above ₹2,000. Please confirm one more time before I place it.`, suggestion: "Review the high-value order and use the new confirmation id for a separate confirmation.", confirmation: { confirmationId: secondId, cartHash: built.hash, summary: confirmation.summary, total: built.cart.total, etaMinutes: built.cart.etaMinutes ?? 0, warnings: confirmation.warnings, expiresAt: expiresAt.toISOString(), requiresSecondConfirmation: true } };
    }
    const consumed = await tx.update(confirmations).set({ usedAt: new Date() }).where(and(eq(confirmations.id, confirmation.id), isNull(confirmations.usedAt), gt(confirmations.expiresAt, new Date()))).returning();
    if (!consumed.length) throw new CommerceError("CONFIRMATION_USED", "This confirmation is no longer available.", "Preview your cart again.");
    const now = new Date();
    const [order] = await tx.insert(orders).values({ userId, restaurantId: built.restaurant.id, address: record.user.profile.address, profileSnapshot: { diet: record.user.profile.diet, allergens: record.user.profile.allergens }, cartHash: built.hash, subtotal: built.cart.subtotal, deliveryFee: built.cart.deliveryFee, platformFee: built.cart.platformFee, taxes: built.cart.taxes, total: built.cart.total, etaMinutes: built.cart.etaMinutes ?? 0, estimatedDeliveryAt: new Date(now.getTime() + (built.cart.etaMinutes ?? 0) * 60000), confirmationId: confirmation.id }).returning();
    await tx.insert(orderItems).values(built.cart.items.map(item => ({ orderId: order.id, dishId: item.dishId, snapshot: item })));
    await tx.insert(orderEvents).values({ orderId: order.id, status: "PLACED", at: now });
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx.update(carts).set({ restaurantId: null, restrictions: emptyRestrictions(), updatedAt: now }).where(eq(carts.id, cart.id));
    await invalidateCartConfirmations(tx, cart.id);
    return orderView(order, tx);
  });
}
async function ownedOrder(tx: Tx, userId: string, orderId: string): Promise<typeof orders.$inferSelect> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new CommerceError("ORDER_NOT_FOUND", "This order could not be found.", "Choose one of your own orders.");
  const [order] = await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId))).limit(1);
  if (!order) throw new CommerceError("ORDER_NOT_FOUND", "This order could not be found.", "You can only access orders belonging to your workspace.");
  return order;
}
export async function trackOrder(userId: string, orderId: string): Promise<OrderView> {
  return db.transaction(async tx => { await lockUser(tx, userId); const order = await ownedOrder(tx, userId, orderId); const current = await advanceOrderInTx(tx, order); return orderView(current, tx); });
}
export async function cancelOrder(userId: string, orderId: string): Promise<OrderView> {
  return db.transaction(async tx => {
    await lockUser(tx, userId);
    const order = await ownedOrder(tx, userId, orderId);
    const current = await advanceOrderInTx(tx, order);
    if (!["PLACED", "ACCEPTED"].includes(current.status)) throw new CommerceError("CANCEL_NOT_ALLOWED", `This order is already ${current.status.toLowerCase().replace(/_/g, " ")} and can't be cancelled.`, "Cancellation is available while an order is placed or accepted.");
    const now = new Date();
    const [cancelled] = await tx.update(orders).set({ status: "CANCELLED", statusSince: now }).where(eq(orders.id, orderId)).returning();
    await tx.insert(orderEvents).values({ orderId, status: "CANCELLED", at: now }).onConflictDoNothing();
    return orderView(cancelled, tx);
  });
}
export async function listOrders(userId: string): Promise<OrderView[]> {
  const rows = await db.select({ id: orders.id }).from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(30);
  return Promise.all(rows.map(r => trackOrder(userId, r.id)));
}
export async function getRecommendations(userId: string, limit = 6): Promise<DishMatch[]> {
  const record = await profileRecord(userId);
  const result = await searchRestaurants(userId, { min_rating: 4, exclude_allergens: [] });
  const all = result.restaurants.flatMap(r => r.dishes);
  const curated = ["Paneer Tikka Salad", "Masala Dosa", "Sprouts Chaat", "Quinoa Salad", "Idli Sambar", "Veg Thali (Coastal)"];
  const chosen: DishMatch[] = [];
  for (const name of curated) {
    const match = all.find(d => d.name === name && d.price <= 300 && !chosen.some(c => c.restaurantId === d.restaurantId));
    if (match && chosen.length < limit) chosen.push(match);
  }
  for (const dish of all.sort((a, b) => b.rating - a.rating)) if (chosen.length < limit && !chosen.some(c => c.id === dish.id) && !chosen.some(c => c.restaurantId === dish.restaurantId) && dish.price <= 450) chosen.push(dish);
  return chosen.slice(0, limit);
}
export async function getDiscovery(userId: string, options: { query?: string; cuisine?: string; maxPrice?: number; minRating?: number; restaurantId?: string } = {}): Promise<{ restaurants: Restaurant[]; dishes: DishMatch[] }> {
  const record = await profileRecord(userId);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const restrictions = cart?.restrictions ?? emptyRestrictions();
  const rows = await db.select().from(restaurants).where(eq(restaurants.city, record.user.profile.city));
  const restaurantList = rows.map(toRestaurant).filter(r => (!options.cuisine || options.cuisine === "All" || r.cuisine === options.cuisine) && (!options.restaurantId || r.id === options.restaurantId) && (!options.query || `${r.name} ${r.cuisine}`.toLowerCase().includes(options.query.toLowerCase())));
  const dishRows = restaurantList.length ? await db.select().from(dishes).where(inArray(dishes.restaurantId, restaurantList.map(r => r.id))) : [];
  const byRestaurant = new Map(restaurantList.map(r => [r.id, r]));
  const found: DishMatch[] = [];
  for (const row of dishRows) {
    const restaurant = byRestaurant.get(row.restaurantId)!;
    const dish = toDish(row);
    if (!isRestaurantOpen(restaurant) || !safeDish(dish, record.user.profile, restrictions.allergens, restrictions.diet) || (restrictions.maxSpice !== null && dish.spiceLevel > restrictions.maxSpice)) continue;
    if (options.maxPrice !== undefined && dish.price > options.maxPrice) continue;
    if (options.minRating !== undefined && dish.rating < options.minRating) continue;
    if (options.query && !`${dish.name} ${restaurant.name} ${restaurant.cuisine}`.toLowerCase().includes(options.query.toLowerCase())) continue;
    found.push(dishMatch(dish, restaurant, record.user.profile));
  }
  return { restaurants: restaurantList.map(r => ({ ...r, isOpen: isRestaurantOpen(r) })).sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating), dishes: found.sort((a, b) => b.rating - a.rating).slice(0, 60) };
}
export async function getUsual(userId: string): Promise<DishMatch | null> {
  const history = await listOrders(userId);
  if (!history.length) return null;
  const record = await profileRecord(userId);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const restrictions = cart?.restrictions ?? emptyRestrictions();
  for (const order of history) for (const item of order.items) {
    try {
      const dish = await dishById(item.dishId), restaurant = await restaurantById(dish.restaurantId);
      if (safeDish(dish, record.user.profile, restrictions.allergens, restrictions.diet) && isRestaurantOpen(restaurant)) return dishMatch(dish, restaurant, record.user.profile);
    } catch { /* An unavailable usual is never an unsafe override. */ }
  }
  return null;
}
export async function findDishByName(userId: string, name: string): Promise<DishMatch[]> {
  const record = await profileRecord(userId);
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  const restrictions = cart?.restrictions ?? emptyRestrictions();
  const result = await searchRestaurants(userId, { query: name, exclude_allergens: [] });
  return result.restaurants.flatMap(r => r.dishes).filter(d => safeDish(d, record.user.profile, restrictions.allergens, restrictions.diet));
}
export async function saveProfile(userId: string, input: Profile): Promise<Identity["user"]> {
  return db.transaction(async tx => {
    await lockUser(tx, userId);
    const record = await profileRecord(userId, tx);
    await tx.update(profiles).set({ address: input.address, lat: input.lat, lng: input.lng, city: input.city, diet: input.diet, allergens: [...new Set(input.allergens.map(normalizeAllergen))], budget: Math.round(input.budget), revision: record.revision + 1 }).where(eq(profiles.userId, userId));
    await tx.update(users).set({ name: input.name }).where(eq(users.id, userId));
    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (cart) {
      await tx.update(carts).set({ restrictions: emptyRestrictions(), updatedAt: new Date() }).where(eq(carts.id, cart.id));
      await invalidateCartConfirmations(tx, cart.id);
    }
    return userView(userId);
  });
}
export async function getWorkspace(userId: string) {
  const user = await userView(userId);
  const { getConversation, getMessages } = await import("@/lib/agent/memory");
  const conversation = await getConversation(userId);
  const [built, orderList, recommendations, history] = await Promise.all([buildCart(userId), listOrders(userId), getRecommendations(userId), getMessages(conversation.id)]);
  let pendingPreview: ConfirmationPreview | undefined;
  if (conversation.context.pendingConfirmationId) {
    const [pending] = await db.select().from(confirmations).where(and(eq(confirmations.id, conversation.context.pendingConfirmationId), eq(confirmations.userId, userId))).limit(1);
    if (pending && !pending.usedAt && pending.expiresAt > new Date() && pending.cartHash === built.hash && pending.profileRevision === built.revision && pending.total === built.cart.total) {
      pendingPreview = { confirmationId: pending.id, cartHash: pending.cartHash, summary: pending.summary, total: pending.total, etaMinutes: pending.etaMinutes, warnings: pending.warnings, expiresAt: pending.expiresAt.toISOString(), requiresSecondConfirmation: built.cart.total > 2000 };
    }
  }
  return { user, cart: built.cart, orders: orderList, recommendations, conversationId: conversation.id, messages: history, assistantMode: process.env.LLM_API_KEY && process.env.LLM_MODEL ? "connected" as const : "built-in" as const, pendingPreview };
}