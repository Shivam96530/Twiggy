# Twiggy Genie — Architecture

## Design principle

**The LLM suggests. Code decides.** All commerce and safety decisions live in services. Genie and external MCP clients use the same authenticated MCP tools. The browser never holds model-provider credentials.

## One TypeScript deployment

The sandbox is built around Next.js App Router and local PostgreSQL through Drizzle. It uses that supported stack instead of the suggested separate Express/Vite server. React and Tailwind render the application, server route handlers provide REST/SSE/MCP, and the same deployment serves the UI and backend. PostgreSQL can be replaced with a Neon connection URL.

```text
MCP client / Genie agent
        │ Authorization: Bearer per-user token
        ▼
      /mcp (official Streamable HTTP SDK)
        │ thin typed tool wrappers
        ▼
 commerce + safety services ───── PostgreSQL / Drizzle
        ▲                              │
 REST /api + SSE ──────────────────────┘
        │
 Genie workspace (React)

 Genie server ── official MCP client ── authenticated /mcp ── services
```

## Project map

```text
src/app/
  page.tsx                         server-rendered, session-aware landing
  layout.tsx, globals.css          branding and responsive visual system
  mcp/route.ts                     authenticated remote MCP transport
  api/[...segments]/route.ts        auth, profiles, commerce and workspace REST
  api/chat/route.ts                streamed Genie replies and tool events
  api/orders/[id]/events/route.ts   authenticated order SSE
  api/health/route.ts              database health check
src/db/
  index.ts                        PostgreSQL pool and Drizzle client
  schema.ts                       normalized persistent data model
src/lib/
  auth.ts                         passwords, bearer/session tokens, DB rate limits
  http.ts                         auth, same-origin checks, structured REST errors
  catalog.ts                      idempotent seed, original IDs, safe text/images
  services/policy.ts              pure diet/allergen/IST/ETA/budget/yes rules
  services/commerce.ts            search, cart, confirmation, orders, tracking
  mcp/server.ts                   eight typed tools and error contract
  mcp/client.ts                   official authenticated MCP client
  agent/parse.ts                  bounded natural-language request parsing
  agent/local.ts                  built-in multi-turn concierge
  agent/llm.ts                    Vercel AI SDK recommendation tool
  agent/engine.ts                 code confirmation gate around MCP calls
  agent/memory.ts                 owned conversations and shown-option context
  agent/protocol.ts               typed stream events and measured usage
  landing.ts                      real safe catalogue content before guest boot
  types.ts                        Zod schemas and shared TypeScript contracts
src/components/
  genie-app.tsx                   functional workspace and streamed state
  panels.tsx                      auth, preferences, discovery, orders and MCP
  ui.tsx                          custom genie mark, cards, dialogs and stepper
data/source/twiggy_genie_v1/       original archive contents
evals/                            reproducible 40-intent runner and real failures
scripts/                          seed, live SDK smoke and real browser smoke
 tests/                           policy, parser and PostgreSQL integration tests
```

## Data model

- `users`: unique normalized email, name, scrypt salted password hash for registered users, explicit guest flag.
- `profiles`: address, lat/lng, city, diet, allergens, default budget and monotonically increasing revision.
- `api_tokens`: SHA-256 hash of opaque random token, user, token kind, expiry and creation time.
- `restaurants`: original R IDs, city/cuisine, coordinates, rating, IST hours, explicit open flag and sanitized description.
- `dishes`: original D IDs, restaurant, veg/egg/nonveg type, Jain flag, spice, allergen list, allergen-data-known flag, price, prep time, rating and stock.
- `carts`: one per user, one restaurant, persistent session restrictions and explicit starter-cart flag.
- `cart_items`: unique dish per cart, positive bounded quantity.
- `confirmations`: random id, owned user/cart, cart hash, profile revision, total/ETA/summary/warnings, restrictions, expiry, used time and high-value parent id.
- `orders`: owned user/restaurant, immutable delivery address and safety snapshot, confirmed cart hash, exact pricing, status and timestamps.
- `order_items`: immutable original dish snapshots.
- `order_events`: persisted lifecycle events with unique order/status pair.
- `conversations`, `messages`: owned chat history, last shown options, pending confirmation id and latest order context.
- `tool_calls`: actual authenticated user, optional conversation, name, input/output, error flag and duration.
- `rate_limits`: persistent counters and reset times.

## Authentication and isolation

Passwords use Node scrypt with a random salt and timing-safe comparison. Session/eval/API tokens contain 32 random bytes. The database stores only their SHA-256 hash. Browser sessions use HttpOnly, SameSite=Lax cookies, with Secure enabled for HTTPS. Cookie-authenticated mutations check the request origin. Every service filters cart, conversation, confirmation and order records by the authenticated user ID. An order ID is a name, not authorization to read it.

`POST /api/eval/token` is rate-limited by client IP in PostgreSQL and creates a fresh profile/user/token. It cannot grant access to an existing diner. `/mcp` requires a bearer token; the opaque Genie session token also works there, so the web agent is an ordinary MCP client.

## Safety pipeline

The same rules apply to every transport:

1. Normalize allergen aliases; combine profile and current-session restrictions so they can only tighten.
2. Vegetarian allows veg only. Jain requires veg and Jain-friendly. Eggetarian allows veg or egg. Nonveg respects stricter requested/profile diets.
3. Hard-block known allergen conflicts and conservative ingredient/name conflicts. Missing/null allergen data is blocked. Explicit dataset `[]` is a declared empty list, per the source README. Egg-typed dishes also conflict with egg allergy.
4. Reject unavailable stock, explicitly closed restaurants, restaurants outside the user's current delivery city, and invalid quantities.
5. Convert hours to Asia/Kolkata. Handle normal and overnight intervals. `is_open=false` is an unconditional hard block.
6. Compute haversine distance, longest dish preparation time, travel at 20 km/h and a five-minute buffer. ETA is `ceil(prep + distance / speed + buffer)`.
7. Price the exact cart: delivery ₹29, platform fee ₹5, and 5% rounded item tax. The same total is used for hard stated-budget enforcement. Profile budget only warns.
8. Check these conditions at add, preview and placement. Tightening a profile, changing a cart, changing restrictions or changing delivery details invalidates unused confirmations.

## Confirmation transaction

`preview_order` acquires a per-user PostgreSQL advisory transaction lock, loads the exact current cart/profile/restrictions, validates all rules and generates a random `cfm_` id. The id expires after five minutes and is bound to cart hash, profile revision and total.

`place_order` acquires the same user lock, locks the owned confirmation row and rechecks ownership, expiry, unused state, hash, profile revision, stock, diet, allergens, opening hours, delivery city, ETA and budget. The final update consumes an unused, unexpired id atomically. Restaurant rows are share-locked while the order is committed. Used rows are preserved for explicit replay rejection. The order/items/event are inserted and the cart cleared in the same transaction.

Above ₹2,000, the first valid placement consumes its original confirmation and returns `HIGH_VALUE_CONFIRM` with a new id. Only a separate later confirmation can place the order. Cancellation is allowed only in PLACED or ACCEPTED.

## Genie agent and ask-versus-act

The built-in concierge is clearly labelled when no provider key is configured. It interprets diet/allergen/budget/ETA/quantity/cuisine constraints, persists shown options and follows references such as “the second one”. It asks one question for generic requests or an ambiguous edit. It otherwise acts, states assumptions and provides an editable preview.

It can change one item's quantity, remove an item, select a shown option, find a safer/milder swap, use order history for a guarded usual, and replace a clearly labelled starter cart. An existing real cart from another restaurant is never silently discarded; a user must explicitly replace it.

If configured, the Vercel AI SDK calls an OpenAI-compatible provider and its typed `recommend_dish` tool. The provider sees only code-filtered safe dishes and structured preferences. The suggested id is checked against those candidates. Untrusted catalogue descriptions are never returned. Catalogue names are sanitized at seed and presentation boundaries.

The MCP client wrapper enforces a second code gate: placement requires an existing pending preview and a clear yes or explicit Confirm action. Preview and placement cannot occur in the same turn, and only one placement attempt is allowed per turn. High-value approval therefore needs separate human turns.

**Honest limitation:** external MCP clients can invoke preview and place themselves. The server cannot prove a human said yes. The confirmation id proves an owned, unexpired preview of that exact cart. Genie adds a human yes/button gate; external clients remain responsible for obtaining user approval.

## Streaming and tracking

`/api/chat` streams SSE events for readable tool start/completion, cart changes, preview, order updates, text deltas, recorded token usage and final persisted message. `/api/orders/:id/events` authenticates and verifies ownership before opening a stream. It reads/advances database timestamps every two seconds and cleans up on disconnect.

The accelerated simulator moves through ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED according to stored order creation times, with final delivery in approximately 100–180 seconds. Events survive restarts. This is a demonstrator, not real fulfillment or payment processing.

## Evals and observability

Each supplied intent receives a fresh user through the required token contract. The runner invokes the actual Genie HTTP endpoint, which invokes actual authenticated MCP tools. It reads real profiles, carts, order snapshots and tool-call logs to determine outcomes and violations. It never accepts the model's own claim as proof of an order. Clarification grammar and no-mutation behavior are checked directly. Rate limits are retried. Results, actual failures, tool counts, measured latency and token usage are saved without manually editing scores.

## Deployment checklist

- Supply a secure PostgreSQL/Neon URL and optional model credentials server-side.
- Apply `src/db/schema.ts` through Drizzle; seed original IDs.
- Build the Next.js deployment and serve `/`, `/api/*`, `/mcp` from the same origin.
- Set `APP_URL` if the public origin differs from internal request origin.
- Verify `/api/health`, bearer rejection, tool discovery and ordering in MCP Inspector on the public link.
- Keep `.env`, session/bearer tokens and model keys out of source control.

The supplied sandbox verifies the platform-managed deployment. Public GitHub and external account provisioning require credentials/authorization not available in this environment.

## Trade-offs

- **Next.js App Router vs. separate Express + Vite:** Using one Next.js deployment keeps React, REST API routes, SSE order tracking, and `/mcp` Streamable HTTP on a single origin with shared TypeScript types, at the cost of coupling frontend and backend builds.
- **Deterministic parser + bounded LLM `recommend_dish` vs. unconstrained LLM tool loop:** Filtering, guardrails, cart mutations, and confirmation gates are handled in deterministic TypeScript services while the LLM only picks among already-safe candidates. This guarantees 0 constraint violations even under prompt injection, at the cost of less free-form conversational flexibility on unusual phrasings.
- **Stateless Streamable HTTP `/mcp` with DB-backed state:** Every `/mcp` request authenticates via bearer token and reads/writes PostgreSQL directly (no in-memory session state), so horizontal scaling or server restarts never drop carts, confirmations, or order simulations.
- **Timestamp-driven order simulator:** Order status (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) is computed from `createdAt` and persisted to `order_events`, avoiding background cron workers while surviving restarts.
