# Actual first full eval and browser runs

## 2026-12-24

The first `npm run eval` completed all 40 supplied intents: **36 task successes, 4 task failures, 0 constraint violations**. The failures were supplied dessert-under-₹150 intents 13, 20, 27 and 34. The runner reported “No actionable safe cart and preview were produced.” The unmodified measured run is preserved in `first-run-results.md`. The underlying lookup was inspected rather than changing the score or inventing success.

The browser run successfully checked desktop overflow, preference persistence, streamed tool traces and exactly one order after Confirm. Its next interaction failed because the exact accessible-name selector did not match the “My orders LIVE” navigation button. **Fix:** add stable `aria-label` values to every navigation button. The failed browser run is preserved in `artifacts/browser-results.json`.

The public preview Inspector attempt returned HTTP 403 before reaching the application. The platform message was “Sandbox is secured with traffic access token. Token header 'e2b-traffic-access-token' is missing.” No traffic-access token is configured in the environment. Public-link verification cannot be claimed without that authorization. The official Inspector can still test the running production endpoint locally, with the limitation documented.
