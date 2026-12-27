# Twiggy Genie

**Good food. Great choices.** A complete TypeScript food-ordering application with a polished Genie workspace, a PostgreSQL commerce backend, and authenticated remote MCP tools.

## Live preview

https://twiggy-vwsp.onrender.com

The app is deployed on Render with Neon PostgreSQL, `/api/health`, and authenticated Streamable HTTP `/mcp`. Next.js App Router keeps React, API routes, SSE, and MCP in one TypeScript deployment (the brief explicitly allows any stack). See [ARCHITECTURE.md](ARCHITECTURE.md).

## What works

- **Genie workspace:** light two-column chat/cart layout, custom branding, real food photography, dietary preferences, clear confirmation, readable tool traces, and responsive mobile navigation.
- **Secure identity:** signup/login, scrypt password hashes, opaque bearer tokens stored as SHA-256 hashes, HttpOnly session cookies, isolated guest workspaces, and per-user cart/order access.
- **Commerce:** all 120 original restaurant IDs and 3,000 dish IDs; six Indian cities; diet/allergen-safe search and menus; one restaurant per cart; cart edits, prices, fees and ETA.
- **Safety:** hard allergen/diet blocks, missing-allergen rejection, egg-allergy protection, IST opening hours including overnight schedules, unavailable-stock rejection, delivery-city validation, and injection-resistant catalogue text.
- **Confirmation:** random five-minute confirmation IDs, single use, ownership, exact cart/profile hash, atomic consumption, and two separate confirmations above ₹2,000.
- **MCP:** official TypeScript SDK, authenticated Streamable HTTP at `/mcp`, eight tools with typed input and output schemas, and structured errors.
- **Genie:** streamed replies, real MCP calls, multi-turn quantity/selection edits, one-question clarification, “your usual” from order history, and an explicit code confirmation gate.
- **Tracking:** timestamp-driven PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, early cancellation, persistent database events, and authenticated SSE updates. Delivery is explicitly simulated and no payment is collected.
- **Evals:** all 40 supplied intents, fresh user per intent, actual database scoring and tool-call logs, measured latency and token usage. Real failures and fixes are preserved.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env`. Set `DATABASE_URL` to PostgreSQL. The sandbox already supplies a working local connection.
3. Apply tables with `npx drizzle-kit push`.
4. Seed with `npm run seed` (also seeded idempotently on first catalogue access).
5. Build with `npm run build`, then run `npm start`. For development use `npm run dev`.
6. Open the application. A clearly labelled starter cart gives new guests an editable example; it is never an order. Create an account through the profile area for a persistent personal identity.

All secrets remain server-side. `.env` and local environment variants are ignored by Git. Never put actual tokens or provider keys in this repository.

## Neon and model configuration

Set `DATABASE_URL` to your Neon PostgreSQL connection URL in `.env`; use the SSL options supplied by Neon. Verified against a live **Neon PostgreSQL** database (schema pushed via `drizzle.config.ts` and seeded with all 120 restaurants and 3,000 dishes).

Genie works immediately in **built-in concierge mode** without a paid API key. Its natural-language parser, safe matcher, MCP calls and confirmation gate are real and functional; it is not represented as a connected LLM.

To enable LLM-assisted dish selection through the Vercel AI SDK:

- `LLM_API_KEY`: server-side provider key.
- `LLM_MODEL`: a tool-calling model ID supported by the configured provider (verified with `gemini-3.5-flash-lite` via Google AI Studio's OpenAI-compatible endpoint).
- `LLM_BASE_URL`: OpenAI-compatible API base URL, default `https://openrouter.ai/api/v1` (or `https://generativelanguage.googleapis.com/v1beta/openai/` for Gemini).
- `LLM_INPUT_COST_PER_MILLION` / `LLM_OUTPUT_COST_PER_MILLION`: actual provider prices in USD per million tokens for eval cost estimates.

The model calls a typed `recommend_dish` tool to suggest a candidate from code-filtered safe dishes. Code verifies that choice and owns every commerce action and confirmation. Verified live against Google Gemini `gemini-3.5-flash-lite` in the 40-intent eval run below.

## Required eval-token contract

`POST /api/eval/token`

```json
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}
```

Returns `{"token":"..."}`. Every request creates a fresh, isolated user with a city default address. The returned token is directly usable as `Authorization: Bearer YOUR_TOKEN` at `/mcp`. Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`. Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. The endpoint is database-rate-limited per client IP. Omitted budget defaults to 500.

```bash
curl -X POST "$APP_URL/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

For your own personal token, open **MCP connection → Generate token** while signed into Genie. The token is shown once and only its hash is stored. A test token grants access only to its fresh test user, never to another user's orders.

## MCP server

Endpoint: `https://twiggy-vwsp.onrender.com/mcp`

Transport: Streamable HTTP, stateless JSON responses, official `@modelcontextprotocol/sdk`. Authentication: per-user bearer token. GET/DELETE return 405 by design.

| Tool | Purpose |
|---|---|
| `search_restaurants` | Safe open restaurant/dish matches in the user's city, with ETA; supports query, cuisine, max_price, max_total, rating, ETA, spice, diet and additional allergens |
| `get_menu` | Only safe dishes and hidden count; closed menus are readable but cannot order |
| `add_to_cart` | Set safe dish quantity; 0 removes; optional hard total budget and allergen tightening |
| `view_cart` | Exact items, fees, total, ETA and safety warnings |
| `preview_order` | Validate current state and mint a five-minute owned confirmation |
| `place_order` | Require a valid unused confirmation id; high-value orders return HIGH_VALUE_CONFIRM before a second id |
| `track_order` | Read and advance this user's simulated order |
| `cancel_order` | Cancel only while PLACED or ACCEPTED |

Errors contain exactly `{code,message,suggestion}`. Input/output schemas are exposed in `tools/list`; `max_total` is an additional typed total-including-fees search constraint.

### Cursor

In `~/.cursor/mcp.json` or `.cursor/mcp.json`, with `TWIGGY_MCP_TOKEN` set in your shell:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-vwsp.onrender.com/mcp",
      "headers": {"Authorization": "Bearer ${env:TWIGGY_MCP_TOKEN}"}
    }
  }
}
```

### Claude Desktop / stdio-only clients

Use a native remote connector if supported. For older clients, the documented `mcp-remote` bridge is supported:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": ["mcp-remote", "https://twiggy-vwsp.onrender.com/mcp", "--transport", "http-only", "--header", "Authorization:${TWIGGY_AUTH}"],
      "env": {"TWIGGY_AUTH": "Bearer YOUR_TOKEN"}
    }
  }
}
```

`mcp-remote` is an experimental bridge; review its documentation and do not commit real credentials.

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector \
  --cli "$APP_URL/mcp" --transport http \
  --header "Authorization: Bearer $TWIGGY_MCP_TOKEN" \
  --method tools/list --format json
```

Or run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, paste `/mcp`, and add the Authorization header. Call `get_menu` with `restaurant_id=R001`, then preview and confirm through `place_order`.

**Verification record:** see `evals/inspector-result.json` for the actual deployed-link Inspector run. The official SDK client smoke test is also reproducible with `npx tsx scripts/smoke.ts`.

## REST API

Auth: `/api/auth/signup`, `/api/auth/login`, `/api/auth/guest`, `/api/auth/me`, `/api/auth/session`.

Workspace: `/api/workspace`, `/api/profile`, `/api/cart`, `/api/cart/add`, `DELETE /api/cart`.

Commerce: `/api/discovery`, `/api/restaurants`, `/api/restaurants/:id`, `/api/orders`, `/api/orders/preview`, `/api/orders/confirm`, `/api/orders/:id`, `/api/orders/:id/cancel`.

Streaming: `POST /api/chat` emits SSE events for tool status/results, cart, preview, order, text deltas, measured usage and final message. `GET /api/orders/:id/events` pushes owned order updates over SSE.

Diagnostics: `/api/trace`, `/api/config`, `/api/health`. `/api/tokens` creates a personal bearer token.

## Tests and evals

```bash
npm test                 # policy, parser and PostgreSQL integration tests
npx tsx scripts/smoke.ts # real official MCP client + complete Genie ordering flow
node scripts/browser-smoke.mjs # real browser interactions; install Chromium first
npm run eval             # all 40 supplied intents, each with a fresh user
```

`npm run eval` uses `EVAL_BASE_URL` (default localhost:3000) and optionally `EVAL_LIMIT`. It retries rate limits, writes `evals/results.json` and `evals/results.md`, and reports success, violations, average tool calls, latency, p95 latency, token usage and cost. Built-in mode uses zero LLM tokens and zero paid-model cost; it does not invent token counts.

### Measured eval results

Run on **2026-12-27** against local Next.js production server backed by **Neon PostgreSQL** and **Google Gemini `gemini-3.5-flash-lite`** (`$0.30` input / `$2.50` output per 1M tokens). Full per-intent table in [evals/results.md](evals/results.md).

| Metric | Measured value |
|---|---:|
| Intents run | 40 / 40 |
| Task successes | 38 / 40 (95.0%) |
| Constraint violations | 0 |
| Average tool calls | 3.95 |
| Average latency | 11,634 ms |
| P95 latency | 21,031 ms |
| Input tokens | 26,288 |
| Output tokens | 1,802 |
| Estimated LLM cost | $0.012391 USD |

The only 2 remaining failures (**intent #20** in Mumbai and **intent #34** in Hyderabad, both `"a dessert under 150"` with a `tree_nut` allergy) genuinely have **0** desserts ≤ ₹150 total (including ₹29 delivery + ₹5 platform fee + 5% tax) in the dataset, so Genie correctly refuses rather than violating the hard budget. Intents #13 (Bengaluru) and #27 (Delhi) now pass after fixing the `max_total` double fee subtraction bug.

Development failures actually observed and fixed: [guardrails/confirmation](evals/failures.md), [MCP output validation](evals/mcp-failure.md), [spoken total budget](evals/budget-failure.md).

## Dataset decisions and honest limitations

The source archive, README, JSON/CSV files and all 40 intents are in `data/`. The exact fields and injected descriptions are documented in [PRD.md](PRD.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

- Explicit allergen `[]` means **none declared**, as the README defines a list. Null/missing allergen data is blocked.
- The catalogue is not a cross-contamination guarantee. Conservative dish-name checks add protection; severe allergies still require contacting the restaurant.
- Egg-typed dishes are blocked for egg-allergic users even when the allergen array omits egg.
- `is_open=false` always blocks; `open_hours` is also checked in IST.
- A spoken budget is a hard total including fees; the profile default warns.
- The simulator is accelerated and based on persisted timestamps. It is not a real delivery service.
- External MCP confirmation proves an owned preview of this cart, **not that a human said yes**. Genie adds a code-level human confirmation gate. External clients must obtain user approval themselves.

## Deployment and repository status

Deploy on a Node platform (Render/Railway or the supplied managed preview). Set database/model environment variables server-side, apply the Drizzle schema, build the Next.js app and use its production start command. Verify `/api/health` and the MCP Inspector after deployment.

A **public GitHub repository** (`https://github.com/Shivam96530/Twiggy`), **Neon PostgreSQL**, **Google Gemini (`gemini-3.5-flash-lite`)**, **Render deployment** (`https://twiggy-vwsp.onrender.com`), and **official MCP Inspector CLI** (`0 schema errors`, all 8 tools listed, `get_menu R001` verified) are all live and verified.

### Test logins and guest access

- **Instant guest session:** Opening `https://twiggy-vwsp.onrender.com` in an incognito window automatically provisions an isolated guest workspace (`Ananya Sharma`, Bengaluru, vegetarian, avoiding peanut, ₹500 default budget) with a starter cart.
- **Create a personal account:** Click the profile button in the bottom-left sidebar → **Create account** to register any email/password.
- **Automated / MCP test token:** Call `POST https://twiggy-vwsp.onrender.com/api/eval/token` (see above) to get an isolated bearer token for `/mcp`.

### AI usage log

- **LLM in the app:** Google Gemini (`gemini-3.5-flash-lite`) via Vercel AI SDK (`ai` + `@ai-sdk/openai-compatible`) for `recommend_dish` selection over code-filtered safe dishes. Measured across 40 eval intents: `26,288` input tokens, `1,802` output tokens, `$0.012391 USD` total cost.
- **Development assistance:** Built, debugged, tested, and verified with AI coding assistance (Antigravity / Gemini); all guardrails, database transactions, Vitest tests, Playwright browser checks, and MCP Inspector runs were executed and verified directly against real Postgres and HTTP endpoints.

### Walkthrough

**Why confirmation IDs in code?** A prompt can be ignored or injected. The server rejects placement unless the id is owned, unused, unexpired and bound to this exact cart and profile.

**Ask or act?** Ask when guessing could produce the wrong order. Otherwise act, state assumptions, and let the editable preview correct them.

**A real failure and fix:** the first live eval-style confirmation check showed Genie treating “Yes, confirm this order.” as a new food request. The yes grammar was corrected, ambiguous “yes but…” text remained blocked, and regression tests were added. See the recorded actual failures above.
