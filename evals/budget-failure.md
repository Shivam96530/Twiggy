# Real spoken-budget failure and fix

## 2026-12-24

The actual live search trace contained `max_total: 253` but returned dishes costing ₹341 and ₹409. The order service still enforced the ₹300 cart total, but the search result was misleading.

**Cause:** the required search schema declared `max_price`, not `max_total`; Zod stripped the extra field before the service saw it.

**Fix:** add a typed optional total-budget input, enforce it together with tighter session restrictions, and save spoken budget/ETA/spice constraints before searching. The required fields remain supported, and `max_total` is explicitly documented as the total including fees.

**Verification:** the regression test in `tests/commerce.integration.test.ts` verifies that every returned dish's price plus delivery, platform fee, and tax is within the ₹300 total, and that vegetarian and allergen constraints remain intact. The subsequent 49-test run passed.

## 2026-12-27 — Double fee subtraction in Genie agent

Even after `search_restaurants` started enforcing `max_total` including fees, `src/lib/agent/local.ts` was still pre-subtracting ₹34 and dividing by `1.05` before calling `search_restaurants` (turning `₹150` into `₹110`, which required dish prices `<= ₹72` even though the cheapest dessert is `₹100`). This caused intents #13 (Bengaluru) and #27 (Delhi) to fail.

**Fix:** pass `request.maxTotal` directly to `search_restaurants` without double-subtracting fees.

**Verification:** re-running the full 40-intent eval against Neon + Gemini `gemini-3.5-flash-lite` improved task success from **36/40 (90.0%) → 38/40 (95.0%)** with **0 constraint violations**. Intents #13 and #27 now pass; Mumbai (#20) and Hyderabad (#34) genuinely have 0 desserts ≤ ₹150 total in the dataset.
