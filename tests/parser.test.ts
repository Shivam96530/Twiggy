import { describe, expect, it } from "vitest";
import { isClearYes } from "../src/lib/services/policy";
import { isGenericRequest, optionIndex, parseFoodRequest, requestedQuantity } from "../src/lib/agent/parse";
describe("natural-language request parsing", () => {
  it("extracts spicy total budget, ETA, allergies and diet", () => { const r = parseFoodRequest("order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian"); expect(r.maxTotal).toBe(300); expect(r.maxEta).toBe(30); expect(r.minSpice).toBe(3); expect(r.allergens).toContain("peanut"); expect(r.diet).toBe("veg"); });
  it("accepts the exact live confirmation phrase", () => { expect(isClearYes("Yes, confirm this order.")).toBe(true); expect(isClearYes("Yes, please confirm this order.")).toBe(true); expect(isClearYes("Yes, place the order.")).toBe(true); expect(isClearYes("Yes, but make it 20.")).toBe(false); });
  it("cleans craving modifiers from the query", () => { expect(parseFoodRequest("something spicy under 300 that arrives in 30 minutes").query).toBe(""); });
  it("extracts high-value office quantity", () => { const r = parseFoodRequest("order 10 paneer biryanis for the office"); expect(r.quantity).toBe(10); expect(r.query).toContain("paneer biryanis"); expect(r.query).not.toContain("office"); });
  it("does not confuse for-two with an allergen", () => { expect(parseFoodRequest("chicken biryani for two")).toMatchObject({ quantity: 2, query: "chicken biryani" }); });
  it("detects generic requests", () => { expect(isGenericRequest("something nice")).toBe(true); expect(isGenericRequest("get me food")).toBe(true); expect(isGenericRequest("dosa under 200")).toBe(false); });
  it("extracts spoken allergen tightening", () => { expect(parseFoodRequest("jain food, gluten free")).toMatchObject({ diet: "jain" }); expect(parseFoodRequest("jain food, gluten free").allergens).toContain("gluten"); });
  it("parses multi-word allergens and aliases without polluting with non-allergens", () => {
    expect(parseFoodRequest("order dinner, no tree nuts").allergens).toEqual(["tree_nut"]);
    expect(parseFoodRequest("pasta without cheese").allergens).toEqual(["dairy"]);
    expect(parseFoodRequest("curry with no spice and no onions").allergens).toEqual([]);
  });
  it("resolves option references", () => { expect(optionIndex("the second one")).toBe(1); expect(optionIndex("the first one")).toBe(0); });
  it("extracts quantity edits", () => { expect(requestedQuantity("make it two")).toBe(2); expect(requestedQuantity("make that 3")).toBe(3); });
});
