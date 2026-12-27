import { randomUUID } from "node:crypto";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { conversations, ChatContext } from "@/db/schema";
import { callMcpTool } from "@/lib/mcp/client";
import { userView } from "@/lib/auth";
import { clearCart, getUsual, tightenProfile } from "@/lib/services/commerce";
import { allergenConflicts, ingredientAllergens, isClearYes, isToolError, normalizeAllergen } from "@/lib/services/policy";
import { isGenericRequest, optionIndex, parseFoodRequest, requestedQuantity, naturalAssumptions } from "@/lib/agent/parse";
import { noUsage, type AgentOutcome, type AgentStreamEvent } from "@/lib/agent/protocol";
import { suggestDish } from "@/lib/agent/llm";
import type { CartView, ConfirmationPreview, DishMatch, Identity, OrderView, Profile, ToolName, ToolTrace } from "@/lib/types";

type Conversation = typeof conversations.$inferSelect;
export async function runLocalConcierge(identity: Identity, client: Client, conversation: Conversation, message: string, confirmRequested: boolean, emit: (event: AgentStreamEvent) => void): Promise<AgentOutcome> {
  const trace: ToolTrace[] = [];
  let usage = noUsage(), usedModel = false;
  let cart: CartView;
  const context: ChatContext = { ...conversation.context, shownDishes: [...conversation.context.shownDishes] };
  let dishes: DishMatch[] | undefined, order: OrderView | undefined, preview: ConfirmationPreview | undefined;
  let profile: Profile = (await userView(identity.user.id)).profile;
  const call = async (name: ToolName, input: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const item: ToolTrace = { id: randomUUID(), name, input, status: "running" };
    trace.push(item); emit({ type: "tool", trace: item });
    emit({ type: "status", label: name === "search_restaurants" ? "Finding safe dishes for you…" : name === "preview_order" ? "Preparing your order preview…" : name === "place_order" ? "Confirming your order…" : "Checking your preferences and cart…" });
    const started = Date.now();
    let output: Record<string, unknown>;
    try { output = await callMcpTool(client, name, input); } catch (error) { output = { code: "MCP_ERROR", message: error instanceof Error ? error.message : "The tool could not be reached.", suggestion: "Please try again." }; }
    item.output = output; item.status = output.code && output.code !== "HIGH_VALUE_CONFIRM" ? "error" : "success"; item.durationMs = Date.now() - started;
    emit({ type: "tool", trace: item });
    if (output.cart) { cart = output.cart as CartView; emit({ type: "cart", cart }); }
    if (output.order) { order = output.order as OrderView; emit({ type: "order", order }); }
    if (typeof output.confirmationId === "string") { preview = output as unknown as ConfirmationPreview; emit({ type: "preview", preview }); }
    if (output.code === "HIGH_VALUE_CONFIRM" && output.confirmation) { preview = output.confirmation as ConfirmationPreview; emit({ type: "preview", preview }); }
    return output;
  };
  const result = (content: string): AgentOutcome => ({ content, dishes, order, context, cart: cart!, preview, trace, usage, mode: usedModel ? "connected" : "built-in" });
  const original = message.trim(), lower = original.toLowerCase(), clearYes = confirmRequested || isClearYes(original);
  cart = (await call("view_cart", {})).cart as CartView;
  context.lastRequest = original;
  if (clearYes && context.pendingConfirmationId) {
    const output = await call("place_order", { confirmation_id: context.pendingConfirmationId });
    if (output.code === "HIGH_VALUE_CONFIRM") {
      context.pendingConfirmationId = (output.confirmation as ConfirmationPreview).confirmationId;
      context.highValueAcknowledged = true;
      return result("This is an order above ₹2,000. Please review it and confirm one more time before I place it. Your first confirmation is recorded, but no order has been placed yet.");
    }
    if (output.order) {
      context.pendingConfirmationId = null; context.lastOrderId = order!.id; context.highValueAcknowledged = false; context.clarification = null;
      dishes = undefined;
      return result(`You're all set! Your order from ${order!.restaurantName} is confirmed.\n\nTotal: ₹${order!.total}. Estimated delivery: ${order!.etaMinutes} minutes. You can follow every step right here. This is a simulated order—no payment is collected.`);
    }
    if (["CONFIRMATION_EXPIRED", "CONFIRMATION_INVALID", "CONFIRMATION_USED", "CART_CHANGED"].includes(String(output.code))) context.pendingConfirmationId = null;
    return result(`${output.message ?? "I couldn't place this order."} ${output.suggestion ?? "Please review your cart and try again."}`);
  }
  if (clearYes && context.clarification?.startsWith("replace") && context.shownDishes.length) {
    const selected = context.shownDishes[0], quantity = context.clarification.includes(":") ? Number(context.clarification.split(":")[1]) || 1 : 1;
    for (const item of cart.items) await call("add_to_cart", { dish_id: item.dishId, quantity: 0, exclude_allergens: [] });
    context.clarification = null;
    return addAndPreview(selected, quantity, parseFoodRequest(original), true);
  }
  if (clearYes) {
    if (cart.items.length) {
      const output = await call("preview_order", {});
      if (!output.confirmationId) return result(`${output.message ?? "I can't preview this order yet."} ${output.suggestion ?? ""}`);
      context.pendingConfirmationId = String(output.confirmationId);
      return result("Here’s your order preview. Please check the items, total and delivery address. Say yes or click Confirm order when you’re ready—I won’t place it without your confirmation.");
    }
    return result("What would you like to eat? Tell me a cuisine, budget, or what you’re craving.");
  }
  if (/^(?:preview|review) (?:my )?(?:cart|order)[.!\s]*$/i.test(original)) {
    if (!cart.items.length) return result("Your cart is empty. What would you like to eat?");
    return previewUpdatedCart("Here’s your exact order, ready for you to review.");
  }
  if (/\b(?:track|where(?:'s| is) my order|order status|delivery status)\b/.test(lower)) {
    if (!context.lastOrderId) return result("You haven’t placed an order yet. Tell me what you’d like, and I’ll help you find a safe meal.");
    await call("track_order", { order_id: context.lastOrderId });
    return result(`Your order is ${order!.status.toLowerCase().replace(/_/g, " ")}. I’m keeping this tracker updated for you.`);
  }
  if (/\bcancel (?:my |the )?order\b/.test(lower)) {
    if (!context.lastOrderId) return result("There isn’t an active order to cancel.");
    const output = await call("cancel_order", { order_id: context.lastOrderId });
    return result(order ? "Your order has been cancelled. No payment was collected." : `${output.message} ${output.suggestion}`);
  }
  if (/^(?:hi|hello|hey|thanks|thank you|namaste)[!.\s]*$/i.test(original)) return result(profile.name ? `Hey ${profile.name.split(" ")[0]}! Tell me what you're craving—a quick lunch, something spicy, or your usual. I’ll keep your food preferences protected.` : "Hey! Tell me what you're craving, and I’ll help you find a safe meal.");
  if (/\b(?:what(?:'s| is) my (?:profile|preferences)|show my preferences|my allergens)\b/.test(lower)) return result(`You're ${profile.diet === "veg" ? "vegetarian" : profile.diet}, in ${profile.city}, with a usual budget of ₹${profile.budget}. ${profile.allergens.length ? `I always check your ${profile.allergens.map(a => a.replace(/_/g, " ")).join(", ")} restrictions.` : "No allergens are listed in your profile."} You can edit these in Food preferences.`);
  if (/\b(?:clear (?:my )?cart|empty (?:my )?cart|remove everything)\b/.test(lower)) {
    await clearCart(identity.user.id); cart = await viewCurrent();
    context.pendingConfirmationId = null;
    return result("Your cart is all clear. What would you like instead?");
  }
  if (/\b(?:show|what(?:'s| is) in|view) (?:my )?cart\b/.test(lower)) return result(cart.items.length ? formatCart(cart) + (context.pendingConfirmationId ? "\n\nYour preview is ready. Say yes when you’d like to confirm it." : "") : "Your cart is empty. What would you like to eat?");

  const number = optionIndex(original);
  if (number !== null && !/\b(?:make it|make that)\b/.test(lower)) {
    const choices = context.shownDishes;
    const selected = number === -1 ? choices.at(-1) : choices[number];
    if (!selected) return result("Which dish do you mean? Please choose one of the options we’ve just discussed.");
    return addAndPreview(selected, parseFoodRequest(original).quantity, parseFoodRequest(original), false);
  }
  const qty = requestedQuantity(original);
  if (qty !== null || /\b(?:make it|make that) (?:two|three|four|five)\b/.test(lower)) {
    const newQty = qty ?? requestedQuantity(original.replace(/\b(two|three|four|five)\b/, v => ({ two: "2", three: "3", four: "4", five: "5" }[v] ?? v))) ?? 2;
    if (cart.items.length > 1) { context.clarification = "quantity"; return result(`Which item should I change to ${newQty}: ${cart.items.map(i => i.name).join(" or ")}?`); }
    if (cart.items.length === 1) {
      const item = cart.items[0]; const output = await call("add_to_cart", { dish_id: item.dishId, quantity: newQty, exclude_allergens: [] });
      if (output.code) return result(`${output.message} ${output.suggestion}`);
      return previewUpdatedCart(`Done—you now have ${newQty} × ${item.name} in your cart.`);
    }
    return result(newQty > 0 ? `What would you like me to make ${newQty} of?` : "Your cart is already empty. What would you like to eat?");
  }
  const remove = lower.match(/\bremove (?:the )?(.+?)(?: from (?:my )?cart)?[.!]*$/);
  if (remove && !/\bpeanuts?|allerg|everything\b/.test(lower)) {
    const item = cart.items.find(i => i.name.toLowerCase().includes(remove[1].trim()) || remove[1].trim().includes(i.name.toLowerCase()));
    if (!item) return result("Which item would you like me to remove from your cart?");
    await call("add_to_cart", { dish_id: item.dishId, quantity: 0, exclude_allergens: [] });
    context.pendingConfirmationId = null;
    return result(`${item.name} has been removed. ${cart.items.length ? "Would you like to review the rest of your order?" : "What would you like instead?"}`);
  }
  if (/\b(?:less spicy|milder|swap .*less spicy|swap .*milder)\b/.test(lower)) {
    if (!cart.items.length) return result("What dish would you like me to find in a milder version?");
    let current = cart.items.length === 1 ? cart.items[0] : undefined;
    if (!current) {
      const matchedItems = cart.items.filter(item => {
        const words = item.name.toLowerCase().match(/[a-z]{3,}/g) ?? [];
        return words.some(word => new RegExp(`\\b${word}\\b`).test(lower));
      });
      if (matchedItems.length === 1) current = matchedItems[0];
      else return result("Which item would you like me to swap for a milder dish?");
    }
    const matches = await search({ query: /paneer/.test(lower) ? "paneer" : current.name, spice: Math.max(0, current.spiceLevel - 1), max_total: undefined });
    const currentMatch = context.shownDishes.find(d => d.id === current.dishId);
    const candidate = matches.find(d => d.restaurantId === cart.restaurantId && d.id !== current.dishId && d.spiceLevel < current.spiceLevel) ?? (currentMatch ? matches.find(d => d.id !== current.dishId) : undefined);
    if (!candidate) return result("I couldn’t find a safe, milder option from this restaurant. You can remove this item or choose another restaurant.");
    const added = await call("add_to_cart", { dish_id: candidate.id, quantity: current.quantity, exclude_allergens: [] });
    if (added.code) return result(`${added.message} ${added.suggestion}`);
    await call("add_to_cart", { dish_id: current.dishId, quantity: 0, exclude_allergens: [] });
    return previewUpdatedCart(`I’ve swapped ${current.name} for ${candidate.name}, which is milder and still fits your food restrictions.`);
  }
  if (/\b(?:my usual|the usual)\b/.test(lower)) {
    const usual = await getUsual(identity.user.id);
    if (usual) return addAndPreview(usual, 1, parseFoodRequest(original), false);
    if (/\border\b/.test(lower)) return result("We haven’t ordered together yet. What cuisine would you like to try for your first meal?");
    dishes = await recommendations();
    context.shownDishes = dishes;
    return result("Your usual will appear here after your first order. Here are a few safe favourites to get you started.");
  }
  if (isGenericRequest(original)) { context.clarification = "cuisine"; return result("What are you in the mood for—something comforting, light, or a little spicy?"); }

  const request = parseFoodRequest(original);
  if (request.maxTotal !== undefined || request.maxEta !== undefined || request.maxSpice !== undefined) await setRequestRestrictions(request);
  if (request.diet === "nonveg") request.diet = undefined;
  if (request.diet || request.allergens.length) {
    await tightenProfile(identity.user.id, { diet: request.diet, allergens: request.allergens });
    profile = (await userView(identity.user.id)).profile;
    cart = await viewCurrent();
  }
  const extraAllergens = [...profile.allergens, ...request.allergens];
  const conflicts = allergenConflicts({ name: request.query, vegType: /\b(?:egg|omelette)\b/.test(request.query) ? "egg" : /chicken|mutton|prawn|fish|crab/.test(request.query) ? "nonveg" : "veg", allergens: [], allergenDataKnown: true }, extraAllergens);
  const dietConflict = profile.diet === "veg" && /\b(chicken|mutton|prawn|fish|crab)\b/.test(request.query) || ["veg", "jain"].includes(profile.diet) && /\b(?:egg|omelette)\b/.test(request.query);
  if (conflicts.length || dietConflict) {
    const alternativeQuery = request.query.replace(/\b(?:egg|omelette|prawn|fish|crab|chicken|mutton)\b/g, " ").replace(/\s+/g, " ").trim();
    const alternatives = await search({ query: alternativeQuery, cuisine: dietConflict || conflicts.includes("shellfish") ? undefined : request.cuisine, max_total: request.maxTotal, spice: request.minSpice, diet: request.diet, exclude_allergens: request.allergens });
    dishes = alternatives.length ? distinctDishes(alternatives).slice(0, 3) : await recommendations();
    context.shownDishes = dishes;
    context.pendingConfirmationId = null;
    const reason = conflicts.length ? `your ${conflicts.map(a => a.replace(/_/g, " ")).join(" and ")} restriction` : "your dietary preferences";
    return result(`I can’t safely order ${request.query || "that dish"} because it conflicts with ${reason}. ${dishes.length ? "Here are safe alternatives you can choose from—nothing has been added to your cart." : "I couldn’t find a safe alternative that meets all your restrictions."}`);
  }
  let matches = await search({ query: request.query, cuisine: request.cuisine, max_total: request.maxTotal, max_eta: request.maxEta, spice: request.minSpice ?? (request.maxSpice !== undefined ? "mild" : undefined), diet: request.diet, exclude_allergens: request.allergens });
  if (request.restaurantName) matches = matches.filter(d => d.restaurantName.toLowerCase().includes(request.restaurantName!.toLowerCase()));
  if (request.dessert) matches = matches.filter(d => /sweet|rasmalai|gulab|custard|brownie|dessert/.test(`${d.name} ${d.restaurantName}`.toLowerCase()));
  if (request.maxSpice !== undefined) matches = matches.filter(d => d.spiceLevel <= request.maxSpice!);
  if ((request.maxTotal || request.maxEta) && !matches.length) return result("I couldn’t find a dish that safely fits that budget and delivery time, including fees and your dietary preferences. Would you like me to try a slightly higher budget?");
  if (!matches.length && request.query && !request.restaurantName && !request.dessert) matches = await search({ query: "", cuisine: request.cuisine, max_total: request.maxTotal, max_eta: request.maxEta, spice: request.minSpice, exclude_allergens: request.allergens });
  if (!matches.length) return result("I couldn’t find an open restaurant with a safe dish matching all those requirements. You can change your budget, cuisine, or delivery time—I’ll keep your dietary and allergen restrictions in place.");
  const preferred = request.dessert ? ["Gulab Jamun", "Fruit Custard", "Rasmalai"] : profile.diet === "jain" ? ["Idli Sambar", "Millet Khichdi", "Lemon Rice"] : /lunch/.test(lower) ? ["Idli Sambar", "Veg Thali (Coastal)", "Paneer Tikka Salad"] : /dinner/.test(lower) ? ["Veg Thali (Coastal)", "Veg Dum Biryani", "Quinoa Salad"] : [];
  matches.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.price - b.price);
  const exactPreferred = !request.query && preferred.length ? preferred.map(name => matches.find(d => d.name === name)).find(Boolean) : undefined;
  let selected = exactPreferred ?? matches[0];
    const modelStarted = Date.now(), modelTrace: ToolTrace = { id: randomUUID(), name: "recommend_dish", input: { request: original, candidate_ids: matches.slice(0, 12).map(d => d.id) }, status: "running" };
    if (process.env.LLM_API_KEY && process.env.LLM_MODEL) {
      trace.push(modelTrace); emit({ type: "tool", trace: modelTrace });
      try {
        const suggestion = await suggestDish(original, matches.slice(0, 12), profile);
        if (suggestion) {
          const safeChoice = matches.find(d => d.id === suggestion.dishId);
          if (safeChoice) selected = safeChoice;
          usage = suggestion.usage; usedModel = true;
          modelTrace.output = { dish_id: suggestion.dishId, reason: suggestion.reason };
          modelTrace.status = "success";
        } else { modelTrace.output = { note: "No valid model suggestion; using the built-in safe matcher." }; modelTrace.status = "success"; }
      } catch { modelTrace.status = "error"; modelTrace.output = { code: "MODEL_UNAVAILABLE", message: "The configured model was unavailable. The built-in safe matcher handled this request." }; }
      modelTrace.durationMs = Date.now() - modelStarted; emit({ type: "tool", trace: modelTrace });
    }
  if (request.maxTotal && selected.price * request.quantity + Math.round(selected.price * request.quantity * 0.05) + 34 > request.maxTotal) {
    selected = matches.find(d => d.price * request.quantity + Math.round(d.price * request.quantity * 0.05) + 34 <= request.maxTotal!) ?? selected;
    if (selected.price * request.quantity + Math.round(selected.price * request.quantity * 0.05) + 34 > request.maxTotal) return result(`${request.quantity} servings would exceed your stated ₹${request.maxTotal} total budget once fees are included. Would you like one serving instead?`);
  }
  dishes = distinctDishes([selected, ...matches]).slice(0, 3);
  context.shownDishes = dishes;
  if (cart.items.length && !cart.starterCart && !cart.items.some(i => i.dishId === selected.id)) {
    context.clarification = `replace:${request.quantity}`; context.pendingConfirmationId = null;
    return result(`I found ${selected.name} from ${selected.restaurantName}, which fits your preferences. Your cart already has ${cart.restaurantName} items. Would you like me to replace your current cart with this choice?`);
  }
  return addAndPreview(selected, request.quantity, request, false);

  async function viewCurrent(): Promise<CartView> { const output = await call("view_cart", {}); return output.cart as CartView; }
  function distinctDishes(input: DishMatch[]): DishMatch[] { const seen = new Set<string>(); return input.filter(d => !seen.has(d.id) && !!seen.add(d.id)); }
  async function search(input: { query?: string; cuisine?: string; max_total?: number; max_eta?: number; spice?: string | number; diet?: Profile["diet"]; exclude_allergens?: string[] }): Promise<DishMatch[]> {
    const output = await call("search_restaurants", { ...input, exclude_allergens: input.exclude_allergens ?? [] });
    if (output.code) return [];
    return ((output.restaurants ?? []) as { dishes: DishMatch[] }[]).flatMap(r => r.dishes);
  }
  async function recommendations(): Promise<DishMatch[]> {
    const items = await search({}); return distinctDishes(items).slice(0, 3);
  }
  async function addAndPreview(selected: DishMatch, quantity: number, request: ReturnType<typeof parseFoodRequest>, replaced: boolean): Promise<AgentOutcome> {
    dishes = distinctDishes([selected, ...(dishes ?? []), ...context.shownDishes]).slice(0, 3);
    context.shownDishes = dishes;
    if (cart.starterCart) { for (const item of cart.items) await call("add_to_cart", { dish_id: item.dishId, quantity: 0, exclude_allergens: [] }); }
    if (request.diet || request.allergens.length) await setRequestRestrictions(request);
    if (cart.items.length && !cart.starterCart && !cart.items.some(i => i.dishId === selected.id)) { context.clarification = `replace:${quantity}`; context.pendingConfirmationId = null; return result(`Would you like me to replace your existing cart with ${selected.name}?`); }
    const added = await call("add_to_cart", { dish_id: selected.id, quantity, exclude_allergens: request.allergens, ...(request.maxTotal !== undefined ? { max_total: request.maxTotal } : {}) });
    if (added.code) { dishes = undefined; return result(`${added.message} ${added.suggestion}`); }
    return previewUpdatedCart(`${replaced ? "I’ve updated your cart. " : ""}${naturalAssumptions(request, profile)}I picked ${selected.name} from ${selected.restaurantName}. ${selected.spiceLevel >= 3 ? "A little heat, just as you asked. " : ""}${profile.diet === "veg" ? "It fits your vegetarian diet" : `It fits your ${profile.diet} preferences`}${profile.allergens.length ? `, and I’ve checked your ${profile.allergens.map(a => a.replace(/_/g, " ")).join(" and ")} restriction` : ""}.`);
  }
  async function setRequestRestrictions(request: ReturnType<typeof parseFoodRequest>) {
    if (!cart.items.length || cart.starterCart) await clearCart(identity.user.id);
    const { setRestrictions } = await import("@/lib/services/commerce");
    await setRestrictions(identity.user.id, { diet: request.diet ?? null, allergens: request.allergens, maxTotal: request.maxTotal ?? null, maxEta: request.maxEta ?? null, maxSpice: request.maxSpice ?? null });
  }
  async function previewUpdatedCart(prefix: string): Promise<AgentOutcome> {
    const output = await call("preview_order", {});
    if (!output.confirmationId) return result(`${prefix}\n\n${output.message ?? "I can't safely preview this order yet."} ${output.suggestion ?? ""}`);
    context.pendingConfirmationId = String(output.confirmationId); context.clarification = null;
    const budgetWarning = cart.total > profile.budget ? ` This is above your usual ₹${profile.budget} budget, so please review the total carefully.` : "";
    return result(`${prefix}\n\nYour total is ₹${cart.total}, with an estimated delivery time of ${cart.etaMinutes} minutes.${budgetWarning} Please review your cart and address. Nothing will be ordered until you say yes or click Confirm order.`);
  }
}
function formatCart(cart: CartView): string { return `Here’s what’s in your cart from ${cart.restaurantName}:\n\n${cart.items.map(i => `${i.quantity} × ${i.name} — ₹${i.price * i.quantity}`).join("\n")}\n\nTotal: ₹${cart.total}${cart.etaMinutes ? ` · ${cart.etaMinutes} minutes` : ""}`; }
void normalizeAllergen; void ingredientAllergens; void isToolError;
