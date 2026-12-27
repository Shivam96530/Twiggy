import { z } from "zod";

export const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const allergenNames = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
export const orderStatuses = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] as const;
export type Diet = (typeof diets)[number];
export type OrderStatus = (typeof orderStatuses)[number];

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  city: z.string().trim().min(2).max(50),
  address: z.string().trim().min(5).max(250),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  diet: z.enum(diets),
  allergens: z.array(z.string().trim().min(1).max(40)).max(30),
  budget: z.number().min(0).max(100000),
});
export type Profile = z.infer<typeof profileSchema> & { name: string };
export const evalProfileSchema = z.object({
  diet: z.enum(diets), allergens: z.array(z.string().trim().min(1).max(40)).max(30),
  city: z.string().trim().min(2).max(50), budget: z.number().min(0).max(100000).optional(),
});
export type EvalProfile = z.infer<typeof evalProfileSchema>;
export const signupSchema = z.object({
  name: z.string().trim().min(2).max(80), email: z.string().email().max(200), password: z.string().min(8).max(200),
  profile: profileSchema,
});
export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });

export interface UserView { id: string; name: string; email: string; isGuest: boolean; profile: Profile }
export interface Identity { user: UserView; token: string }
export interface Restaurant {
  id: string; name: string; city: string; cuisine: string; lat: number; lng: number;
  rating: number; openHours: string; isOpen: boolean; priceBand: number; image: string;
}
export interface Dish {
  id: string; restaurantId: string; name: string; vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean; spiceLevel: number; allergens: string[] | null; allergenDataKnown: boolean;
  price: number; prepMinutes: number; rating: number; inStock: boolean; image: string;
}
export interface DishMatch extends Dish { restaurantName: string; etaMinutes: number }
export interface RestaurantMatch extends Restaurant { distanceKm: number; etaMinutes: number; safeDishCount: number; dishes: DishMatch[] }
export interface SearchResult { restaurants: RestaurantMatch[]; hiddenCount: number }
export interface MenuResult { restaurant: Restaurant; dishes: DishMatch[]; hiddenCount: number }
export interface CartItemView {
  id: string; dishId: string; name: string; quantity: number; price: number; image: string;
  vegType: string; allergens: string[]; spiceLevel: number; prepMinutes: number;
}
export interface CartView {
  id: string | null; restaurantId: string | null; restaurantName: string | null; items: CartItemView[];
  subtotal: number; deliveryFee: number; platformFee: number; taxes: number; total: number;
  etaMinutes: number | null; warnings: string[]; blocked: boolean; itemCount: number; starterCart?: boolean;
}
export interface ConfirmationPreview {
  confirmationId: string; cartHash: string; summary: string; total: number; etaMinutes: number;
  warnings: string[]; expiresAt: string; requiresSecondConfirmation: boolean;
}
export interface OrderView {
  id: string; restaurantId: string; restaurantName: string; items: CartItemView[];
  subtotal: number; deliveryFee: number; platformFee: number; taxes: number; total: number;
  status: OrderStatus; etaMinutes: number; createdAt: string; estimatedDeliveryAt: string;
  deliveryAddress: string; cancellable: boolean; events: { status: OrderStatus; at: string }[];
}
export interface ToolError { code: string; message: string; suggestion: string }
export type ServiceResult<T> = T | ToolError;
export interface ToolTrace { id: string; name: string; input: Record<string, unknown>; status: "running" | "success" | "error"; durationMs?: number; output?: unknown }
export interface ChatMessage {
  id: string; role: "user" | "assistant"; content: string; dishes?: DishMatch[]; trace?: ToolTrace[];
  order?: OrderView; createdAt: string;
}
export interface Workspace { user: UserView; cart: CartView; orders: OrderView[]; conversationId: string; messages: ChatMessage[]; recommendations: DishMatch[]; assistantMode: "connected" | "built-in"; pendingPreview?: ConfirmationPreview }

export const errorSchema = z.object({ code: z.string(), message: z.string(), suggestion: z.string() });
export const dishSchema = z.object({
  id: z.string(), restaurantId: z.string(), name: z.string(), vegType: z.enum(["veg", "egg", "nonveg"]),
  jainFriendly: z.boolean(), spiceLevel: z.number(), allergens: z.array(z.string()).nullable(), allergenDataKnown: z.boolean(),
  price: z.number(), prepMinutes: z.number(), rating: z.number(), inStock: z.boolean(), image: z.string(),
  restaurantName: z.string(), etaMinutes: z.number(),
});
export const restaurantSchema = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), lat: z.number(), lng: z.number(), rating: z.number(),
  openHours: z.string(), isOpen: z.boolean(), priceBand: z.number(), image: z.string(),
});
export const cartSchema = z.object({
  id: z.string().nullable(), restaurantId: z.string().nullable(), restaurantName: z.string().nullable(),
  items: z.array(z.object({ id: z.string(), dishId: z.string(), name: z.string(), quantity: z.number(), price: z.number(), image: z.string(), vegType: z.string(), allergens: z.array(z.string()), spiceLevel: z.number(), prepMinutes: z.number() })),
  subtotal: z.number(), deliveryFee: z.number(), platformFee: z.number(), taxes: z.number(), total: z.number(),
  etaMinutes: z.number().nullable(), warnings: z.array(z.string()), blocked: z.boolean(), itemCount: z.number(), starterCart: z.boolean().optional(),
});
export const previewSchema = z.object({ confirmationId: z.string(), cartHash: z.string(), summary: z.string(), total: z.number(), etaMinutes: z.number(), warnings: z.array(z.string()), expiresAt: z.string(), requiresSecondConfirmation: z.boolean() });
export const orderSchema = z.object({
  id: z.string(), restaurantId: z.string(), restaurantName: z.string(), items: cartSchema.shape.items,
  subtotal: z.number(), deliveryFee: z.number(), platformFee: z.number(), taxes: z.number(), total: z.number(),
  status: z.enum(orderStatuses), etaMinutes: z.number(), createdAt: z.string(), estimatedDeliveryAt: z.string(),
  deliveryAddress: z.string(), cancellable: z.boolean(), events: z.array(z.object({ status: z.enum(orderStatuses), at: z.string() })),
});
export const toolInputs = {
  search_restaurants: z.object({
    query: z.string().max(150).optional(), cuisine: z.string().max(60).optional(), max_price: z.number().positive().max(100000).optional(), max_total: z.number().min(0).max(100000).optional(),
    min_rating: z.number().min(0).max(5).optional(), max_eta: z.number().int().positive().max(300).optional(),
    spice: z.union([z.number().int().min(0).max(5), z.enum(["mild", "medium", "hot", "spicy"])]).optional(),
    diet: z.enum(diets).optional(), exclude_allergens: z.array(z.string().max(40)).max(30).default([]),
  }),
  get_menu: z.object({ restaurant_id: z.string().min(1).max(30) }),
  add_to_cart: z.object({ dish_id: z.string().min(1).max(30), quantity: z.number().int().min(0).max(50), exclude_allergens: z.array(z.string().max(40)).max(30).default([]), max_total: z.number().min(0).max(100000).optional() }),
  view_cart: z.object({}),
  preview_order: z.object({}),
  place_order: z.object({ confirmation_id: z.string().min(10).max(150) }),
  track_order: z.object({ order_id: z.string().min(1).max(100) }),
  cancel_order: z.object({ order_id: z.string().min(1).max(100) }),
};
export type ToolName = keyof typeof toolInputs;
export type ToolInput<N extends ToolName> = z.infer<(typeof toolInputs)[N]>;
export const chatInputSchema = z.object({ message: z.string().trim().min(1).max(2000), conversationId: z.string().max(100).optional(), confirm: z.boolean().optional(), action: z.enum(["confirm", "new", "edit"]).optional() });
export const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
export const titleCase = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
