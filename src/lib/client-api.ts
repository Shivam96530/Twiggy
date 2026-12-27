export class ApiError extends Error { code: string; suggestion: string; constructor(message: string, code = "REQUEST_FAILED", suggestion = "Please try again.") { super(message); this.code = code; this.suggestion = suggestion; } }
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, { ...options, credentials: "include", headers: { "Content-Type": "application/json", ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.message ?? "Something went wrong.", data.code, data.suggestion);
  return data as T;
}
export function readableTool(name: string): string { return ({ view_cart: "Check your cart", search_restaurants: "Find safe dishes", get_menu: "Check the menu", add_to_cart: "Update your cart", preview_order: "Prepare order preview", place_order: "Confirm order", track_order: "Check order status", cancel_order: "Cancel order", recommend_dish: "Find the best match" } as Record<string, string>)[name] ?? name.replace(/_/g, " "); }
export function shortDate(value: string): string { return new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }); }
