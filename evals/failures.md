# Real development failures

## 2026-12-24 — Initial safety integration run

The first combined Vitest run completed 46 tests: **42 passed, 4 failed**.

1. Confirmation replay returned `CONFIRMATION_INVALID` instead of `CONFIRMATION_USED` in the atomic-consumption and high-value tests. Successful placement called the cart invalidation helper, which deleted used confirmations as well as pending ones. **Fix:** invalidate only unused confirmations. Preserve consumed rows so replays receive the explicit single-use error; ownership checks still apply.
2. The Genie gate test showed that “place the order” was classified as a clear yes by the language helper. The brief requires a clear yes or a Confirm button, not a model-generated placement command. **Fix:** remove placement commands from the clear-yes grammar. A pending preview still requires a clear yes or the explicit Confirm button.
3. The office-quantity parser produced “paneer biryanis the office”, preventing a correct catalogue match for the supplied intent. **Fix:** remove the office context before quantity/request-word cleanup, retaining the requested dish and quantity.

These failures were observed in actual test output, not invented. **Verification:** the immediately following `npm exec tsc -- --noEmit --pretty false && npm test` passed all **46 tests across 3 test files**. The final eval runner writes measured results separately; no scores are hand-edited.

## 2026-12-24 — First live Genie confirmation smoke check

The official MCP client now returned valid menus and Genie correctly previewed a ₹131 safe spicy lunch, but the smoke assertion found no order after “Yes, confirm this order.” Inspecting the persisted trace showed the reply “I found Rasmalai… Would you like me to replace your current cart?” instead of a placement call.

**Cause:** the strict yes grammar accepted “I confirm this order” but not “Yes, confirm this order.” Genie fell through to its food-request parser. **Fix:** explicitly accept clear yes-prefixed confirmation phrases, while still rejecting “yes but…” and additional instructions. Add regression tests for both sides of this boundary.

The same inspection exposed leftover words “something spicy that” in the first search. **Fix:** remove those request modifiers from catalogue queries so the craving itself, rather than instruction words, determines the match.
