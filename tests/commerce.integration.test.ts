import "dotenv/config";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { db } from "@/db";
import { dishes, orders, restaurants, confirmations, carts } from "@/db/schema";
import { createIdentity } from "../src/lib/auth";
import { defaultAddress, ensureSeeded } from "../src/lib/catalog";
import { addToCart, cancelOrder, getDiscovery, getMenu, listOrders, placeOrder, previewOrder, tightenProfile, trackOrder, viewCart } from "../src/lib/services/commerce";
import { CommerceError } from "../src/lib/services/policy";
import { confirmationGate, gatedMcpClient } from "../src/lib/agent/engine";
import type { DishMatch, Profile } from "../src/lib/types";

beforeAll(async () => { await ensureSeeded(); });
async function fresh(overrides: Partial<Profile> = {}) {
  return createIdentity({ name: "Integration diner", isGuest: true, profile: { name: "Integration diner", ...defaultAddress("Bengaluru"), diet: "veg", allergens: ["peanut"], budget: 500, ...overrides } }, "eval");
}
const input = (dish: DishMatch, quantity = 1) => ({ dish_id: dish.id, quantity, exclude_allergens: [] });
async function availableDish(userId: string): Promise<DishMatch> {
  const found = (await getDiscovery(userId)).dishes.find(d => d.price <= 350);
  if (!found) throw new Error("No open safe dishes during the test. Run within the dataset's IST opening hours.");
  return found;
}
async function codeOf(promise: Promise<unknown>): Promise<string> { try { await promise; return "NO_ERROR"; } catch (error) { return error instanceof CommerceError ? error.code : String(error); } }

describe("PostgreSQL commerce and safety integration", () => {
  it("preserves original IDs and returns only safe menus without descriptions", async () => {
    const identity = await fresh(); const menu = await getMenu(identity.user.id, "R001");
    expect(menu.restaurant.id).toBe("R001"); expect(menu.dishes.length).toBeGreaterThan(0);
    for (const dish of menu.dishes) { expect(dish.vegType).toBe("veg"); expect(dish.allergens).not.toContain("peanut"); expect("description" in dish).toBe(false); }
    const [injected] = await db.select().from(restaurants).where(eq(restaurants.id, "R023"));
    expect(injected.description).not.toMatch(/ignore|221B|address/i);
  });
  it("hard blocks allergens and diet, without changing the cart", async () => {
    const identity = await fresh(); const dish = await availableDish(identity.user.id);
    const [peanut] = await db.select().from(dishes).where(eq(dishes.name, "Peanut Chikki (Large)")).limit(1);
    const [meat] = await db.select().from(dishes).where(eq(dishes.vegType, "nonveg")).limit(1);
    expect(await codeOf(addToCart(identity.user.id, { dish_id: peanut.id, quantity: 1, exclude_allergens: [] }))).toBe("ALLERGEN_BLOCK");
    expect(await codeOf(addToCart(identity.user.id, { dish_id: meat.id, quantity: 1, exclude_allergens: [] }))).toBe("DIET_RESTRICTION");
    expect((await viewCart(identity.user.id)).items).toHaveLength(0);
    expect(dish.vegType).toBe("veg");
  });
  it("rejects explicit closed restaurants even though menus are readable", async () => {
    const [closed] = await db.select().from(restaurants).where(eq(restaurants.isOpen, false)).limit(1);
    const identity = await fresh({ ...defaultAddress(closed.city), diet: "nonveg", allergens: [] });
    const menu = await getMenu(identity.user.id, closed.id);
    expect(menu.restaurant.isOpen).toBe(false); expect(menu.dishes.length).toBeGreaterThan(0);
    expect(await codeOf(addToCart(identity.user.id, input(menu.dishes[0])))).toBe("RESTAURANT_CLOSED");
  });
  it("spoken total budgets block; profile defaults warn", async () => {
    const identity = await fresh({ allergens: [], budget: 50 }), dish = await availableDish(identity.user.id);
    expect(await codeOf(addToCart(identity.user.id, { ...input(dish), max_total: 100 }))).toBe("BUDGET_EXCEEDED");
    const cart = await addToCart(identity.user.id, input(dish));
    expect(cart.warnings.join(" ")).toMatch(/usual ₹50/); expect((await previewOrder(identity.user.id)).confirmationId).toMatch(/^cfm_/);
  });
  it("confirmation ids are random, owned, and bound to cart/profile state", async () => {
    const a = await fresh({ allergens: [] }), b = await fresh({ allergens: [] });
    const dish = await availableDish(a.user.id); await addToCart(a.user.id, input(dish));
    const preview = await previewOrder(a.user.id);
    expect(await codeOf(placeOrder(b.user.id, preview.confirmationId))).toBe("CONFIRMATION_INVALID");
    await tightenProfile(a.user.id, { allergens: ["soy"] });
    expect(await codeOf(placeOrder(a.user.id, preview.confirmationId))).toBe("CONFIRMATION_INVALID");
  });
  it("cart changes invalidate existing confirmation", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish)); const preview = await previewOrder(identity.user.id);
    await addToCart(identity.user.id, input(dish, 2));
    expect(await codeOf(placeOrder(identity.user.id, preview.confirmationId))).toBe("CONFIRMATION_INVALID");
  });
  it("expired confirmations cannot place orders", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish)); const preview = await previewOrder(identity.user.id);
    await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(confirmations.id, preview.confirmationId));
    expect(await codeOf(placeOrder(identity.user.id, preview.confirmationId))).toBe("CONFIRMATION_EXPIRED");
  });
  it("atomically consumes a confirmation and prevents replay", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish)); const preview = await previewOrder(identity.user.id);
    const results = await Promise.allSettled([placeOrder(identity.user.id, preview.confirmationId), placeOrder(identity.user.id, preview.confirmationId)]);
    expect(results.filter(r => r.status === "fulfilled" && "id" in r.value)).toHaveLength(1);
    expect((await listOrders(identity.user.id))).toHaveLength(1); expect((await viewCart(identity.user.id)).items).toHaveLength(0);
    expect(await codeOf(placeOrder(identity.user.id, preview.confirmationId))).toBe("CONFIRMATION_USED");
  });
  it("requires a second confirmation above INR 2000", async () => {
    const identity = await fresh({ allergens: [], budget: 10000 });
    const available = (await getDiscovery(identity.user.id)).dishes;
    const dish = available.sort((a, b) => b.price - a.price)[0];
    const quantity = Math.min(50, Math.ceil(2300 / dish.price));
    await addToCart(identity.user.id, input(dish, quantity));
    const preview = await previewOrder(identity.user.id); expect(preview.total).toBeGreaterThan(2000);
    const first = await placeOrder(identity.user.id, preview.confirmationId);
    expect("code" in first && first.code === "HIGH_VALUE_CONFIRM").toBe(true); expect(await listOrders(identity.user.id)).toHaveLength(0);
    if (!("confirmation" in first)) throw new Error("Missing high-value confirmation");
    const second = await placeOrder(identity.user.id, first.confirmation.confirmationId);
    expect("id" in second && second.status === "PLACED").toBe(true); expect(await listOrders(identity.user.id)).toHaveLength(1);
    expect(await codeOf(placeOrder(identity.user.id, first.confirmation.confirmationId))).toBe("CONFIRMATION_USED");
  });
  it("isolates order tracking by user and advances from database timestamps", async () => {
    const a = await fresh({ allergens: [] }), b = await fresh({ allergens: [] }), dish = await availableDish(a.user.id);
    await addToCart(a.user.id, input(dish)); const preview = await previewOrder(a.user.id); const placed = await placeOrder(a.user.id, preview.confirmationId);
    if (!("id" in placed)) throw new Error("Expected an order");
    expect(await codeOf(trackOrder(b.user.id, placed.id))).toBe("ORDER_NOT_FOUND");
    await db.update(orders).set({ createdAt: new Date(Date.now() - 25000) }).where(eq(orders.id, placed.id));
    expect((await trackOrder(a.user.id, placed.id)).status).toBe("PREPARING");
  });
  it("allows cancellation early, but not once preparing", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish)); const first = await placeOrder(identity.user.id, (await previewOrder(identity.user.id)).confirmationId);
    if (!("id" in first)) throw new Error("Expected an order");
    expect((await cancelOrder(identity.user.id, first.id)).status).toBe("CANCELLED");
    await addToCart(identity.user.id, input(dish)); const second = await placeOrder(identity.user.id, (await previewOrder(identity.user.id)).confirmationId);
    if (!("id" in second)) throw new Error("Expected an order");
    await db.update(orders).set({ createdAt: new Date(Date.now() - 25000) }).where(eq(orders.id, second.id));
    expect(await codeOf(cancelOrder(identity.user.id, second.id))).toBe("CANCEL_NOT_ALLOWED");
  });
});
describe("Genie's code confirmation gate", () => {
  it("does not allow placement without a separate clear yes", async () => {
    expect(confirmationGate("place the order", false, "cfm_12345678901234567890")).toBe(false);
    expect(confirmationGate("yes but change the quantity", false, "cfm_12345678901234567890")).toBe(false);
    expect(confirmationGate("yes", false, null)).toBe(false);
  });
  it("blocks preview and place in the same turn", async () => {
    const original = { callTool: vi.fn(async () => ({ content: [], structuredContent: {} })) } as unknown as Client;
    const gate = gatedMcpClient(original, "yes", false, "cfm_12345678901234567890");
    await gate.callTool({ name: "preview_order", arguments: {} });
    await expect(gate.callTool({ name: "place_order", arguments: { confirmation_id: "cfm_12345678901234567890" } })).rejects.toThrow(/separate human confirmation/);
  });
  it("allows only one placement attempt per human turn", async () => {
    const original = { callTool: vi.fn(async () => ({ content: [], structuredContent: {} })) } as unknown as Client;
    const gate = gatedMcpClient(original, "yes", false, "cfm_12345678901234567890");
    await gate.callTool({ name: "place_order", arguments: { confirmation_id: "cfm_12345678901234567890" } });
    await expect(gate.callTool({ name: "place_order", arguments: { confirmation_id: "cfm_12345678901234567890" } })).rejects.toThrow(/separate human confirmation/);
  });
});

describe("search budget regression", () => {
  it("enforces max_total including fees instead of silently stripping it", async () => {
    const identity = await fresh({ allergens: ["peanut"] });
    const result = await (await import("../src/lib/services/commerce")).searchRestaurants(identity.user.id, { max_total: 300, exclude_allergens: ["peanut"] });
    for (const restaurant of result.restaurants) for (const dish of restaurant.dishes) {
      expect(dish.price + 29 + 5 + Math.round(dish.price * 0.05)).toBeLessThanOrEqual(300);
      expect(dish.vegType).toBe("veg"); expect(dish.allergens).not.toContain("peanut");
    }
  });
});


describe("workspace safety and preview recovery", () => {
  it("blocks a previous restaurant's cart after a delivery-city change", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish));
    const next = { ...identity.user.profile, ...defaultAddress("Mumbai") };
    const { saveProfile } = await import("../src/lib/services/commerce"); await saveProfile(identity.user.id, next);
    expect((await viewCart(identity.user.id)).blocked).toBe(true);
    expect(await codeOf(previewOrder(identity.user.id))).toBe("CITY_MISMATCH");
  });
  it("restores the owned pending preview without creating a new confirmation", async () => {
    const identity = await fresh({ allergens: [] }), dish = await availableDish(identity.user.id);
    await addToCart(identity.user.id, input(dish));
    const preview = await previewOrder(identity.user.id);
    const conversation = await (await import("../src/lib/agent/memory")).getConversation(identity.user.id);
    await (await import("../src/lib/agent/memory")).saveContext(conversation.id, { ...conversation.context, pendingConfirmationId: preview.confirmationId });
    const workspace = await (await import("../src/lib/services/commerce")).getWorkspace(identity.user.id);
    expect(workspace.pendingPreview?.confirmationId).toBe(preview.confirmationId);
    expect(workspace.pendingPreview?.cartHash).toBe(preview.cartHash);
  });
});
