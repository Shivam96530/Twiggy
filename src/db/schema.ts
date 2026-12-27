import { pgTable, uuid, text, integer, doublePrecision, boolean, timestamp, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import type { Diet, DishMatch, ToolTrace, OrderView, CartItemView } from "@/lib/types";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(), name: text("name").notNull(), email: text("email").notNull().unique(),
  passwordHash: text("password_hash"), isGuest: boolean("is_guest").notNull().default(false), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }), address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(), lng: doublePrecision("lng").notNull(), city: text("city").notNull(),
  diet: text("diet").$type<Diet>().notNull().default("veg"), allergens: jsonb("allergens").$type<string[]>().notNull().default([]),
  budget: integer("budget").notNull().default(500), revision: integer("revision").notNull().default(1),
});
export const apiTokens = pgTable("api_tokens", {
  hash: text("hash").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"session" | "api" | "eval">().notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(), name: text("name").notNull(), city: text("city").notNull(), cuisine: text("cuisine").notNull(),
  description: text("description").notNull().default(""), lat: doublePrecision("lat").notNull(), lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(), openHours: text("open_hours").notNull(), isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(), image: text("image").notNull(),
});
export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(), restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(), vegType: text("veg_type").$type<"veg" | "egg" | "nonveg">().notNull(),
  jainFriendly: boolean("jain_friendly").notNull(), spiceLevel: integer("spice_level").notNull(),
  allergens: jsonb("allergens").$type<string[] | null>(), allergenDataKnown: boolean("allergen_data_known").notNull().default(true),
  price: integer("price").notNull(), prepMinutes: integer("prep_minutes").notNull(), rating: doublePrecision("rating").notNull(),
  inStock: boolean("in_stock").notNull().default(true), image: text("image").notNull(),
});
export interface SessionRestrictions { diet: Diet | null; allergens: string[]; maxTotal: number | null; maxEta: number | null; maxSpice: number | null }
export interface ChatContext {
  shownDishes: DishMatch[]; pendingConfirmationId: string | null; lastOrderId: string | null;
  lastRequest: string; clarification: string | null; highValueAcknowledged: boolean;
}
export const carts = pgTable("carts", {
  id: uuid("id").defaultRandom().primaryKey(), userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id), starterCart: boolean("starter_cart").notNull().default(false), restrictions: jsonb("restrictions").$type<SessionRestrictions>().notNull().default({ diet: null, allergens: [], maxTotal: null, maxEta: null, maxSpice: null }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const cartItems = pgTable("cart_items", {
  id: uuid("id").defaultRandom().primaryKey(), cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id), quantity: integer("quantity").notNull(),
}, t => [uniqueIndex("cart_dish_unique").on(t.cartId, t.dishId)]);
export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  cartId: uuid("cart_id").notNull().references(() => carts.id, { onDelete: "cascade" }), cartHash: text("cart_hash").notNull(),
  profileRevision: integer("profile_revision").notNull(), total: integer("total").notNull(), etaMinutes: integer("eta_minutes").notNull(),
  summary: text("summary").notNull(), warnings: jsonb("warnings").$type<string[]>().notNull(),
  restrictions: jsonb("restrictions").$type<SessionRestrictions>().notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }), requiresSecond: boolean("requires_second").notNull().default(false),
  secondOfId: text("second_of_id"), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const orders = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id), status: text("status").$type<OrderView["status"]>().notNull().default("PLACED"),
  address: text("address").notNull(), profileSnapshot: jsonb("profile_snapshot").$type<{ diet: Diet; allergens: string[] }>().notNull(),
  cartHash: text("cart_hash").notNull(), subtotal: integer("subtotal").notNull(), deliveryFee: integer("delivery_fee").notNull(),
  platformFee: integer("platform_fee").notNull(), taxes: integer("taxes").notNull(), total: integer("total").notNull(),
  etaMinutes: integer("eta_minutes").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  statusSince: timestamp("status_since", { withTimezone: true }).notNull().defaultNow(), estimatedDeliveryAt: timestamp("estimated_delivery_at", { withTimezone: true }).notNull(),
  confirmationId: text("confirmation_id").notNull(),
});
export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull(), snapshot: jsonb("snapshot").$type<CartItemView>().notNull(),
});
export const orderEvents = pgTable("order_events", {
  id: uuid("id").defaultRandom().primaryKey(), orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: text("status").$type<OrderView["status"]>().notNull(), at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, t => [uniqueIndex("order_event_status_unique").on(t.orderId, t.status)]);
export const conversations = pgTable("conversations", {
  id: uuid("id").defaultRandom().primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  context: jsonb("context").$type<ChatContext>().notNull().default({ shownDishes: [], pendingConfirmationId: null, lastOrderId: null, lastRequest: "", clarification: null, highValueAcknowledged: false }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const messages = pgTable("messages", {
  id: uuid("id").defaultRandom().primaryKey(), conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role").$type<"user" | "assistant">().notNull(), content: text("content").notNull(),
  dishes: jsonb("dishes").$type<DishMatch[]>(), trace: jsonb("trace").$type<ToolTrace[]>(), order: jsonb("order").$type<OrderView>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const toolCalls = pgTable("tool_calls", {
  id: uuid("id").defaultRandom().primaryKey(), userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }), name: text("name").notNull(),
  input: jsonb("input").$type<Record<string, unknown>>().notNull(), output: jsonb("output").$type<unknown>(), isError: boolean("is_error").notNull().default(false),
  durationMs: integer("duration_ms").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const rateLimits = pgTable("rate_limits", { key: text("key").primaryKey(), count: integer("count").notNull(), resetsAt: timestamp("resets_at", { withTimezone: true }).notNull() });
