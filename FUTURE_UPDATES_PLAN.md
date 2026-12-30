# Finance MCP future updates

Plan for what to build after the current demo. This file does not change the server, the Railway service, or any token. The production target remains [MCP_SERVER_PLAN.md](MCP_SERVER_PLAN.md). [mcp-prototype/](mcp-prototype/) is the local reference implementation for the demo. The comparison below distinguishes local source from the running Railway deployment.

Reviewed 2026-11-27 using local source, Railway configuration and deployment metadata, and credential-free HTTPS probes.

## Baseline

The prototype is a Node.js ESM process (`server.js`) on Express 5 and MCP SDK 1.32.2. It serves stateless Streamable HTTP at `POST /mcp` and a public `GET /healthz`. The ledger is one in-memory `Map` shared by every caller on that process. Startup seeds three sample expenses dated “today” in `Asia/Kolkata`. A restart or redeploy drops every recorded row and reseeds the samples. There is one replica on purpose: a second process would have its own map.

Tools today:

| Tool | What it does | Who can call it |
| --- | --- | --- |
| `finance_list_expenses` | Default 5, `limit` 1–50. Sorts by calendar date descending with reverse insertion order for ties. No filters or cursor. | Read token and write token |
| `finance_spending_summary` | `today`, `month` (default, month-to-date), or `all`, plus optional category and payment method. Returns total and count only. | Read token and write token |
| `finance_create_expense` | Validates amount, category, description, date, and method. Same UUID plus same body returns the existing row. Same UUID plus a different body is an error. Rejects future dates and new inserts at 1,000 rows, including the three seeds. Identical retries at capacity still succeed. | Write token only |

There is no preview, update, delete, budget, timezone, export, or week/custom range. Categories and methods match the bot. Amounts are positive, capped at ₹1 billion, and validated in increments of ₹0.01. Successful tool results include `demo: true`, `INR`, and `Asia/Kolkata` in structured content and JSON text. Callers are not separated by user.

Auth on the demo is two static bearer tokens, not OAuth:

- `MCP_READ_TOKEN` unlocks the two read tools.
- `MCP_WRITE_TOKEN` unlocks those tools plus create.
- Either token can be configured alone. Each configured token must contain at least 32 ASCII letters, digits, underscores, or hyphens. The two must differ when both are configured. CLI startup with no credentials requires `MCP_HOST` to be `127.0.0.1` (the default).
- Comparison is SHA-256 then `timingSafeEqual`. A missing or unknown bearer gets 401. Any `Origin` header gets 403, so browsers cannot call it.
- Without configured credentials, the app grants full tool access when the request Host is `localhost` or `127.0.0.1`, optionally with a port. Keep this mode on a loopback listener. A Host header alone is insufficient protection for a network listener. Authenticated `GET` and `DELETE /mcp` get 405 with `Allow: POST`.
- Tokens do not expire. Rotating one value logs out every client that used it. There is no per-agent grant.

`npm test` defines one local two-client smoke test covering health, missing bearer, Origin rejection, discovery, denied reader create, invalid calendar date, identical and conflicting retries, and shared list and summary results.

### Railway demo

| | |
| --- | --- |
| Project | `finance-mcp-demo` (`122647cd-cc79-4c50-80f0-d388c08d1d4d`), workspace Farhan Ali Mirza's Projects |
| Environment | `production` (`60d18309-cdd0-4827-96b9-1931cf7f679d`) |
| Service | `finance-mcp` (`f472b23b-44ef-47b6-9c83-5b94d9239682`) |
| URL | `https://finance-mcp-production-61375604.up.railway.app` (`/mcp`, health `/healthz`) |
| Region | `asia-southeast1-eqsg3a`, 1 replica |
| Latest deployment | `77b606fe-d544-414c-bb82-39faccba6dd8`, `SUCCESS`, created 2026-11-25T13:36:59Z, reason `redeploy`. The earlier `deploy`, `3a69eae9-8530-49ed-865a-bb6879b1d2b2`, is `REMOVED`. |
| Start / health | Railpack V3 build environment, V2 runtime, `npm start`, `/healthz` healthcheck, no staged configuration changes |
| Variables (names only) | `MCP_HOST`, `MCP_READ_TOKEN`, `MCP_WRITE_TOKEN` |
| Data stores | No volume, no bucket, no database. Railway injects `PORT`. |
| Source | Service config shows no Git repo or image and deployment metadata has no commit SHA. `mcp-prototype/` is currently untracked. The Nov 25 redeploy is consistent with an uploaded source snapshot. Exact source parity and the resolved Node version were unverified. |

Live probes returned `200` with `{"status":"ok","demo":true}` for `GET /healthz`, `401` for `POST /mcp` without a bearer, and `403` for the same POST with an Origin header. Authenticated tool behavior was unverified on Railway. The public URL is a shared fictional ledger. It must stay off the Telegram bot’s `DATABASE_URL`.

### Gap versus the production plan

[MCP_SERVER_PLAN.md](MCP_SERVER_PLAN.md) describes a TypeScript MCP entry point beside the bot, the existing Prisma models (`Expense`, `UserBudget`, `UserSettings`), and OAuth with one linked Telegram `userId`. Tool work still to build: filtered and cursor-paged list, week and custom ranges, summary breakdowns, budget get/set, timezone get/set, preview, update and delete with a stale-snapshot check, and bounded CSV/XLSX export. Idempotent creates should use the caller’s UUID as `Expense.id`. The bot uses Prisma's `@default(uuid())` and its current create helper accepts no client ID. Hard delete still cannot tell a retried create from a new one after the row is gone; that needs a separate idempotency record later.

[context.md](context.md) adds two follow-ons that are not in the bot yet: equal-elapsed month comparison, and restoring a deleted expense. Those stay behind the MCP tool contract.

## How to read the roadmap

Start demo safety, reproducibility, and regression coverage alongside shared bot operations and staging. Demo persistence and feature parity are optional and independent of the production path. Start OAuth provider and target-host discovery once staging exposes HTTPS. Production access requires the staging contract, owner isolation, OAuth, revocation, and rollout checks to pass.

Effort is focused engineer time, not calendar time. S is about a day, M is a few days, L is one to two weeks, XL is several weeks and usually includes an identity provider.

| ID | Item | Horizon | Effort | Depends on |
| --- | --- | --- | --- | --- |
| N1 | Put the prototype in git and record how this Railway service was uploaded | Near-term | S | — |
| N2 | Keep the demo ledger across restart | Optional demo | M | N1 |
| N3 | Bring read tools closer to the bot reports | Optional demo | M | N2 |
| N4 | Preview, update, and delete on the demo store | Optional demo | M | N2, N3 |
| N5 | Demo budget and timezone | Optional demo | M | N2–N4 |
| N6 | Harden the static read/write tokens | Near-term | M | — |
| N7 | Establish demo regression gates | Near-term | M | Existing prototype |
| N8 | Make the demo deploy reproducible | Near-term | S | N1 |
| N9 | Document the public demo’s limits and token handling | Near-term | S | Live baseline, then N6 and N8 updates |
| M1 | Extract shared finance operations from the Telegram handlers | Mid-term | L | Bot test suite stays green |
| M2 | TypeScript MCP entry point | Mid-term | L | M1, Node 22 on that service |
| M3 | Isolated staging Postgres | Mid-term | M | Existing migrations, M2 for readiness |
| M4 | Full tool contract on staging data | Mid-term | L | M1–M3, M5 gate for exposure |
| M5 | Enforce scopes and fixture ownership before staging exposure | Mid-term | M | M2, then extend with M4 |
| M6 | Integration tests for isolation, retries, and exports | Mid-term | L | M3–M5 as they land |
| M7 | Git-backed Railway staging service | Mid-term | M | M2, M3, M5 |
| M8 | Agent-facing tool and error docs | Mid-term | S | M4 |
| L1 | Managed OAuth for the MCP resource | Staging / pilot gate | XL | M7, public HTTPS |
| L2 | Link the provider account to the Telegram ledger id | Pilot gate | L | L1 |
| L3 | Per-connection grants and revocation | Pilot gate | L | L1, L2 |
| L4 | Production read-only pilot | Later | L | L2, L3, M6 |
| L5 | Production writes for one agent, Telegram still up | Later | L | L4, M6, L9 |
| L6 | Month comparison | Later | M | M1 |
| L7 | Restore a deleted expense | Later | L | M4, schema decision |
| L8 | Idempotency that survives hard delete | Later | M | M4 |
| L9 | Operation audit and rate limits | Staging / write gate | M | M5, then L3 |
| L10 | Retire or keep the public demo on purpose | Later | S | L4 |

## Test execution

Each item's cases are proposed acceptance tests. Suffixes U, I, A, P and S identify unit, integration/contract, auth/scope, persistence and deployment smoke tests. Use fixed clocks, isolated fixture owners and injected test credentials. Keep credential values out of commands, logs and test reports. Use temporary stores or disposable staging for mutations, restarts, failures and rotation. Public demo checks are credential-free. Deployment cases describe future, separately approved releases. Record the exact deployment ID and sanitized results. Production smoke uses the limited actions specified in L4 and L5.

## Near-term

Keep `https://finance-mcp-production-61375604.up.railway.app` useful for agent experiments. Prioritize N6–N9 and provenance (N1). Schedule N2–N5 only when demo clients need them. Do not point it at the Telegram database and do not replace the bearer tokens with OAuth yet.

### N1. Track the prototype and the upload

- **Goal:** `mcp-prototype/` and this plan can be reviewed and diffed. A note in the prototype README records that the live service has no Git source and that deployment `77b606fe-d544-414c-bb82-39faccba6dd8` is the Nov 25 redeploy. Record provenance and an intake revision or artifact digest for future uploads. The next person can tell whether the running code matches the repo.
- **Effort:** S.
- **Depends on:** Nothing. Commit only when asked. Never commit `.env` or token values.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N1-U | Unit | Artifact selection | Run the inclusion check on a fixture tree with source, lockfile, .env and node_modules. | Only reviewable source and manifests are included. |
| N1-I | Integration / contract | Fresh checkout | Install with npm ci inside mcp-prototype and start the package locally. | The package starts independently of the bot and the SDK handshake succeeds. |
| N1-A | Auth / scope | Credential exclusion | Put a generated sentinel in an ignored fixture .env and inspect the release file list. | The file and sentinel are absent from the artifact. |
| N1-P | Persistence | Provenance retention | Reopen a saved release record after a fresh checkout and recompute its artifact digest. | The revision or digest and upload root still identify the same artifact. |
| N1-S | Deployment smoke | Release trace | Compare the scoped Railway deployment record with the release note. | ID, status and deploy reason match. An unknown source digest is recorded as unverified. |

### N2. Persist the demo ledger

- **Goal:** A restart preserves committed expenses and the original dates of sample rows. Use a Railway volume with a small SQLite or JSON file on the demo service only. Keep one replica for the single-writer file store. Add `createdAt` and sort by `createdAt DESC, id DESC`. Keep the stored calendar date stable across demo timezone changes.
- **Effort:** M.
- **Depends on:** N1 so the volume mount and path are written next to the code. Does not depend on Prisma or the bot schema. Staging Postgres (M3) is a separate deployment. Keep the demo's file format internal. Use atomic durable commits, seed once on initialization, and fail readiness on an unreadable store. Treat the transition from the in-memory demo as a reset unless an explicit migration is designed.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N2-U | Unit | Store initialization | Open an empty store, close it, then reopen it with tomorrow's clock. | Exactly three original seeds remain with their original dates. |
| N2-I | Integration / contract | Atomic commit | Inject a failure during a save and reopen the store. | The previous committed state is readable and the failed expense is absent. |
| N2-A | Auth / scope | Read-only access | Attempt a create as reader, then restart and list as writer. | The reader is denied and the rejected row is absent on disk. |
| N2-P | Persistence | Restart and replay | Create a synthetic expense on a temporary mount, restart, then repeat its UUID and body. | The same row returns with created=false, with stable order and no extra seed rows. |
| N2-S | Deployment smoke | Mounted staging smoke | In a disposable demo instance, write one fixture, restart and check readiness and list. | One replica mounts the expected store, health is ready, and the fixture survives. |

### N3. Read-tool parity with current reports

- **Goal:** A demo client can ask the questions the bot already answers. Add `week` (Monday through today in `Asia/Kolkata`) and an inclusive `{ from, to }` range. Add optional description substring, category, and method filters on list and summary. Add a cursor over a stable order. Summary adds category totals, method totals, largest expense, and the month daily average when the period is a month. Legacy missing methods are out of scope until real rows exist; the demo always stores a method.
- **Effort:** M.
- **Depends on:** N2, so pages and totals survive restart. Reuse the period rules in [src/utils/dates.ts](src/utils/dates.ts) and the pace/breakdown ideas in [src/utils/budgetPace.ts](src/utils/budgetPace.ts) and [src/utils/paymentMethodMessages.ts](src/utils/paymentMethodMessages.ts) as a spec, even if the demo does not import the TypeScript yet.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N3-U | Unit | Date and money math | Freeze time just before and after Monday midnight in Kolkata. Sum ₹0.10 and ₹0.20 and test a reversed custom range. | Week starts Monday, the sum is ₹0.30, and the reversed range fails validation. |
| N3-I | Integration / contract | Filters and paging | Seed equal createdAt values with different IDs and rows at both range ends. Page at limit 1 with category, method and keyword filters. | Both boundary days count, ties are stable, and aggregate totals cover all matches independently of paging. |
| N3-A | Auth / scope | Reader behavior | List and summarize as reader, then call create. | Reads succeed and create is denied. |
| N3-P | Persistence | Cursor after restart | Save page 1's cursor, reopen the same unchanged store and fetch page 2. | Page 2 continues in the same order with no repeated or missing row. |
| N3-S | Deployment smoke | Week report smoke | On a disposable demo deployment ask a reader for Food via UPI this week. | The total, count, local bounds and breakdown match fixtures. |

### N4. Preview, update, and delete

- **Goal:** `finance_preview_expense` validates and returns a normalized proposal and missing fields under read access without writing. Once N5 lands, return projected pace for current-month proposals. `finance_update_expense` and `finance_delete_expense` take the id plus the last-read snapshot and fail with a stale-record error when the stored row differs. Create stays idempotent. Cap and future-date checks stay.
- **Effort:** M.
- **Depends on:** N2 and N3. This is still one shared demo ledger, so it does not prove owner isolation.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N4-U | Unit | Validation | Preview a trimmed description with a missing payment method and try a future date and an empty patch. | The preview identifies the missing field, and invalid changes fail validation. |
| N4-I | Integration / contract | Conditional mutations | Read a row twice. Update with the first snapshot, then update and delete with the second stale snapshot. | Exactly the first edit succeeds. A fresh snapshot permits the delete. |
| N4-A | Auth / scope | Read scope | Preview as reader and directly invoke create, update and delete. | Preview succeeds and all three mutations are denied. |
| N4-P | Persistence | Durability | Count rows before preview, then update and delete a synthetic row and reopen the store. | Preview adds zero rows and the committed deletion survives restart. |
| N4-S | Deployment smoke | Client smoke | As the writer on a disposable demo release preview, create, edit and delete a fixture. | The reader sees each committed state, and a duplicate live create does not add a row. |

### N5. Budget and timezone on the demo

- **Goal:** `finance_get_budget`, `finance_set_budget`, `finance_get_settings`, and `finance_set_timezone` match the bot’s shapes: optional whole-rupee monthly limit, pace against month-to-date spend, IANA timezone defaulting to `Asia/Kolkata`. Create responses can include the updated pace when the new row falls in the current month. Settings writes accept the prior setting when reviewed and use an atomic comparison and upsert. Resolve period bounds using the effective timezone, with an explicit unset budget result and PostgreSQL `Int` bounds for budget amounts.
- **Effort:** M, including timezone boundary and concurrent settings checks.
- **Depends on:** N2–N4. Pace math should follow [src/utils/budgetPace.ts](src/utils/budgetPace.ts). Timezone validation should follow `canonicalTimeZone` in [src/utils/dates.ts](src/utils/dates.ts).

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N5-U | Unit | Settings validation | Test Kolkata default, an invalid zone and budget inputs 0, 42.5 and 2147483648. | The default resolves and all invalid inputs are rejected. |
| N5-I | Integration / contract | Budget projection | Seed ₹100 this month against ₹1,000. Preview a ₹50 current-month and prior-month expense. | Remaining is ₹900 before either preview. Current-month projected spend is ₹150 and prior-month preview leaves pace unchanged. |
| N5-A | Auth / scope | Settings scope | As reader get budget and settings and directly invoke each setter. | Gets succeed and both setters are denied. |
| N5-P | Persistence | CAS and restart | Use the same reviewed setting for two concurrent changes, restart and fetch settings. | One change commits, one is stale, and the winning budget and timezone persist. |
| N5-S | Deployment smoke | Timezone smoke | Change timezone on a disposable demo deployment and compare a UTC-midnight fixture across local date boundaries. | The next report uses the effective timezone and both clients observe the same setting. |

### N6. Harden the current tokens

- **Goal:** The read token stays unable to create, update, delete, or change settings. The write token remains the only demo writer. Add a short runbook: generate a new value locally, set the Railway variable, redeploy, then update clients. Log a token label such as `read` or `write` plus the operation name and success or error code. Do not log the bearer, the hash, amounts, descriptions, or full expense bodies. Reject tokens in query strings. Keep `/healthz` unauthenticated and free of ledger data. Defer dual-token overlap unless a client requires it. If implemented, apply a fixed expiry and preserve the old token’s original permissions.
- **Effort:** M. The overlap is the larger part; logging and the runbook are S.
- **Depends on:** Nothing in code for the runbook. Overlap depends on a second variable name, still set only in Railway, never in git. Do not change the live token values as part of writing docs.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N6-U | Unit | Credential parsing | Exercise missing, malformed, equal, short and single configured fixture credentials and off-loopback startup without credentials. | Invalid config fails closed, one valid configured role works, and unauthenticated startup is loopback-only. |
| N6-I | Integration / contract | HTTP auth and hygiene | Send absent and unknown bearers, a query-only credential and an Origin; capture fixture logs. | Credential failures return 401 and Origin returns 403. Logs omit credentials, hashes and finance content. |
| N6-A | Auth / scope | Rotation | Change the writer fixture in a scratch instance and exercise old writer, new writer and unchanged reader. | Old writer is rejected after cutover, new writer can write, and reader remains read-only. If overlap ships, the old role expires on schedule. |
| N6-P | Persistence | Authorization restart | Restart with rotated configuration and any enabled volume, then retry the previous writer. | Restart does not re-enable it or change stored rows. |
| N6-S | Deployment smoke | Public surface smoke | Probe health and credential-free MCP on Railway. Verify rotated permissions with injected credentials only on an approved disposable deployment. | Health is 200 without ledger data, MCP is 401 without credentials, and disposable rotation matches the role matrix. |

### N7. Tests for the demo

- **Goal:** `node --test` covers the auth matrix (no token, wrong token, `Origin`, read token calling a write tool, write token calling create), Kolkata date boundaries for today/week/month, idempotent create and snapshot conflicts, the 1,000-row cap, preview not writing, and a process restart that still returns the created row after N2.
- **Effort:** M, spread across the features. Each feature should land with its tests.
- **Depends on:** The current prototype for the initial gate. Add feature-specific cases with N2–N6. The existing smoke test in [mcp-prototype/server.test.js](mcp-prototype/server.test.js) stays.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N7-U | Unit | Boundary regression | Run clock, money, invalid-date, UUID and 1,000-row boundary fixtures in node --test. | A new insert at capacity fails and an identical existing UUID remains retryable. |
| N7-I | Integration / contract | Two-client regression | Run the existing smoke test plus separate asserts for default limits, malformed inputs and response metadata. | Reader sees the writer's exact saved row and errors preserve the agreed contract. |
| N7-A | Auth / scope | Negative matrix | Run missing, invalid, read and write credentials against discovery and direct invocation with and without Origin. | Origin is rejected and each role exposes and executes only its allowed tools. |
| N7-P | Persistence | Lifecycle regression | Start two successive child processes against the same fixture path, testing memory mode and the N2 mode when available. | Memory mode resets and durable mode retains the single committed row. |
| N7-S | Deployment smoke | Release gate | Run the clean-install test suite and credential-free release probes against the intended deployment ID. | Failed assertions block promotion and smoke evidence records the exact release. |

### N8. Reproducible demo deploy

- **Goal:** The service can be rebuilt from the repo. Check in a `railway.json` (or the prototype README plus a config file) with start `npm start`, healthcheck `/healthz`, and one replica in the selected region. For a Git-backed build configure the service root as `/mcp-prototype` and explicitly resolve the config file path. For a directory upload use `mcp-prototype/` as the upload root. Pin a supported Node 22.x release at or above 22.12 and document the resolved version. Leave the current public service up. Do not attach a database and do not add a Git auto-deploy until someone chooses to replace the upload on purpose.
- **Effort:** S.
- **Depends on:** N1. A replica increase depends on N2 moving off a process-local map, and even then a single-writer file stays at one replica.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N8-U | Unit | Config shape | Validate the release manifest against the selected root, start, health path, runtime pin and region replica count. | Inputs resolve to the prototype with one replica and the intended Node version. |
| N8-I | Integration / contract | Rebuild | Package a clean checkout from the configured root and run npm ci and npm start. | Runtime starts with its lockfile dependencies and serves the expected routes. |
| N8-A | Auth / scope | Secret-free artifacts | Inspect build inputs for a generated credential sentinel and start with injected fixture credentials. | Artifact omits the sentinel and only the configured roles gain access. |
| N8-P | Persistence | Mount mapping | In a scratch service test the stateless config and optional N2 mount profile. | Stateless profile starts fresh and persistent profile uses the mounted path across restarts. |
| N8-S | Deployment smoke | Release binding | On an approved disposable Railway release, compare the deployment ID, resolved runtime, source digest and health path. | Exact deployment reaches SUCCESS, health responds and the digest matches the release artifact. |

### N9. Demo docs

- **Goal:** [mcp-prototype/README.md](mcp-prototype/README.md) states the public URL shape, that data is shared fictional data, that restart behavior matches the active storage mode, that one replica is required for either the in-memory or single-writer file store, and how a client sends `Authorization` without putting the Railway token into the repo or into chat logs. Point here and to [MCP_SERVER_PLAN.md](MCP_SERVER_PLAN.md) so the demo is not mistaken for the live ledger.
- **Effort:** S.
- **Depends on:** The verified baseline for the first draft. Refresh restart, rotation, and deployment instructions as N2, N6, and N8 land.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| N9-U | Unit | Example lint | Parse sample URLs, header examples and config fields from the docs and scan for secret literals. | URLs target the documented routes and credential examples are placeholders. |
| N9-I | Integration / contract | Guide walkthrough | Follow the local setup and connect an SDK client using the documented transport. | The listed tools, sample amount and visible demo marker match the contract. |
| N9-A | Auth / scope | Role walkthrough | Run the examples with reader and writer fixture credentials. | The reader sees the shared ledger and only the writer can record an expense. |
| N9-P | Persistence | Lifecycle walkthrough | Follow the documented restart scenario in an isolated instance. | Reset or retention agrees with the selected store and documentation. |
| N9-S | Deployment smoke | Published facts | Compare the public guide to Railway metadata and probe health and unauthenticated MCP. | Domain, replica count, status and access expectations match observed behavior. |

## Mid-term

Build the server from [MCP_SERVER_PLAN.md](MCP_SERVER_PLAN.md) against a staging database. The public demo can keep running on sample data until L10.

### M1. Shared finance operations

- **Goal:** Date ranges, budget pace, payment-method totals, export bytes, and owned-row update/delete live in modules the bot and the MCP server both call. Telegram keeps its own text, draft timers, and inline buttons. Use a shared atomic budget upsert for concurrent bot and MCP writes. Existing Vitest tests for commands, questions, exports, and drafts still pass. `createExpense` learns an optional caller-supplied id; the Prisma `@default(uuid())` already allows that without a migration.
- **Effort:** L.
- **Depends on:** The current bot suite in `src/`. No MCP transport work in this item. Main places to pull from [src/db/expenses.ts](src/db/expenses.ts), [src/services/questionService.ts](src/services/questionService.ts), [src/services/budgetService.ts](src/services/budgetService.ts), [src/services/expenseExport.ts](src/services/expenseExport.ts), [src/services/deleteExpenseService.ts](src/services/deleteExpenseService.ts).

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M1-U | Unit | Shared math | Run date, legacy-method and budget pace fixtures through shared helpers with a fixed clock. | Monday and month bounds, Unspecified totals and pace match existing bot expectations. |
| M1-I | Integration / contract | Telegram parity | Run the bot suite and compare structured report fixtures and parsed export rows to the Telegram adapters. | Reports and downloads agree and draft timers and buttons still pass. |
| M1-A | Auth / scope | Owner-bound helpers | Attempt update and delete with B's identity and A's ID and snapshot. | A's row is unchanged and B receives the same unavailable result as for a missing row. |
| M1-P | Persistence | Concurrent upsert | Race two same-owner budget writes in Postgres and exercise bot-generated and explicit expense IDs. | One budget row remains, and both create paths use unique/stable IDs as applicable. |
| M1-S | Deployment smoke | Shared adapter smoke | Point disposable Telegram and MCP adapters at the same staging fixture database. | A fixture inserted through one adapter is visible with identical totals through the other. |

### M2. TypeScript MCP entry point

- **Goal:** `src/mcp/` serves stateless Streamable HTTP on `/mcp` with the official TypeScript SDK, pinned to a release that matches the bot’s Node version. `start:mcp` runs the compiled entry and does not rebuild. Telegram polling stays in [src/index.ts](src/index.ts). The process binds `0.0.0.0:$PORT`. The prototype’s Zod tool schemas are the starting point, then they grow to the production contract in M4. The bot `package.json` has no `engines` field and [context.md](context.md) still says Node 18; this service needs Node 22.12+ as the production plan already says.
- **Effort:** L.
- **Depends on:** M1 for real handlers. Until M1 is ready, the entry point can register tools that call thin wrappers, but it should not copy the in-memory demo into the bot process.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M2-U | Unit | Runtime config | Validate missing required config, invalid PORT and the pinned SDK and Node requirements. | Invalid config fails clearly and the supported runtime accepts valid settings. |
| M2-I | Integration / contract | Protocol handshake | Launch compiled start:mcp without bot or Gemini credentials. Initialize with the intended SDK/client revision and list tools. | Stateless handshake succeeds on /mcp with no Telegram polling or session affinity requirement. |
| M2-A | Auth / scope | Transport boundary | Try missing and invalid credentials and disallowed Origin before any tool handler runs. | Each request is rejected and a handler spy records zero calls. |
| M2-P | Persistence | Process replacement | Restart the compiled service against M3 fixtures and reconnect. | Discovery returns the same schema and database fixtures remain. Process memory contains no ledger copy. |
| M2-S | Deployment smoke | Runtime smoke | Build the app once and launch the compiled entry in a scratch image using Railway-style PORT. | Health is reachable, MCP listens on the injected port, and startup does not rebuild. |

### M3. Staging database

- **Goal:** A Postgres instance used only by the MCP staging service, with the existing Prisma migrations applied and at least two fixture owners with distinct budgets, timezones, and expenses (including a legacy expense whose `paymentMethod` is null). Confirm backups exist before any later step that points at the live database. `DATABASE_URL` is the runtime connection. `DIRECT_URL` stays a migration-tool setting. `/healthz` checks connectivity and returns no account fields.
- **Effort:** M.
- **Depends on:** The existing migrations for provisioning and M2 for readiness integration. Use a separate environment or a separate project from `finance-mcp-demo`, so demo tokens and the staging database never share a service. Do not reuse the Telegram production database here.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M3-U | Unit | Readiness behavior | Stub an available, unavailable and timed-out database. | Health passes only when reachable and failure responses contain no connection or account fields. |
| M3-I | Integration / contract | Migration/fixture contract | Apply existing migrations to blank Postgres, run migration status, load a null-method expense and read it. | Migration history is intact and the fixture reads as Unspecified through reporting. |
| M3-A | Auth / scope | Isolation | Connect A and B using staging credential bindings and query both owners' expenses and budget. | Each sees only the assigned fixtures. |
| M3-P | Persistence | Recovery | Restore a staging backup into a disposable database and compare two owners' IDs, counts and settings. | Restored content matches the backup and no production endpoint is contacted. |
| M3-S | Deployment smoke | Railway readiness | On staging check the service-to-database connection, then simulate a disconnect in a disposable copy. | /healthz returns ready with valid connectivity and a failure status without it. |

### M4. Production tool contract on staging

- **Goal:** Implement the tool table in [MCP_SERVER_PLAN.md](MCP_SERVER_PLAN.md): list, summary, budget, settings, preview, create, update, delete, export. Queries and mutations take the server-resolved ledger id, never an id supplied by the agent. Before L2, map each staging credential to a trusted fixture owner under M5. For creates, atomically insert by UUID or return the existing owned row only if the normalized persisted values still match. Cross-owner collisions return an opaque conflict and disclose no row. Capture timezone and local date once per operation and preserve the bot’s timestamp rules for backdated rows. A retry across midnight or after a timezone change must use a stable comparison of the original intent or return a deterministic conflict without inserting a second row. Update and delete compare the reviewed snapshot and owner atomically. Budget and timezone setters use the prior setting for a conditional upsert when supplied. Preview returns normalized fields, missing fields, and projected pace for current-month proposals without writing. Use Zod input and structured output schemas, short text summaries, and INR, effective timezone, and resolved local ranges where relevant. Keep createdAt/id pagination stable and show null payment methods as Unspecified. Export reuses `buildExportFile`, bounds the range, row count, and bytes, and returns filename, MIME type, row count, and file data. Errors stay specific: invalid input, missing row, stale snapshot, export too large, database unavailable.
- **Effort:** L.
- **Depends on:** M1–M3. Enforce M5 before exposure. Demo features can inform schemas. Staging uses shared bot operations and Prisma.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M4-U | Unit | Schema boundaries | Validate empty results, invalid leap date, unsupported method, bad UUID and overflowing budget and check resolved date bounds. | Invalid inputs fail predictably and empty results conform to typed output. |
| M4-I | Integration / contract | Full contract | Exercise all eleven tools with fixture data, including unset budget, timezone change, CSV default and XLSX. Parse both exports and exceed each configured limit independently. | Tool shapes and meaningful errors match the contract. Both formats agree with source fixtures. Excess range, rows and bytes return a size error. |
| M4-A | Auth / scope | Owner and scope | Inject userId into a call, invoke B's row by ID and reuse B's UUID under A. | Trusted credentials determine owner, cross-owner calls reveal no data, and collision yields an opaque conflict. |
| M4-P | Persistence | Transactions and time | Race identical creates, restart across local midnight or a timezone change, retry once, then race stale edit/delete from the same reviewed row. | One expense exists, replay returns the original row or a deterministic conflict, and at most one reviewed mutation commits. |
| M4-S | Deployment smoke | Agent scenario | On staging use two agents to read Food via UPI this week, record ₹450 for groceries yesterday once and open an export with an authorized connection. | The other agent sees the same ID and updated budget, and the export opens with expected fixture rows. |

### M5. Scoped credentials before OAuth

- **Goal:** Staging tokens split into read, expense write, delete, settings write, and export, matching the permission column in the production plan. Preview is read. Bind each credential to an owner in trusted staging configuration. Authenticate before discovery or invocation and enforce scope again when a tool is called directly. Export requires its own grant. Document the mapping so L1 can use the same names as OAuth scopes. Keep hashes and timing-safe compares. Staging tokens live in that Railway environment only.
- **Effort:** M.
- **Depends on:** M2 for the authorization boundary. Wire scopes before each M4 tool is reachable. The public demo can keep its two-token model until L10.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M5-U | Unit | Permission map | Table-test each tool across read, expense write, delete, settings write, export and no scope. | A tool requires its mapped scope. Preview maps to read and no privileged scope is implied. |
| M5-I | Integration / contract | Registry and dispatch | Compare listTools with direct calls for each configured credential. | Discovery agrees with invocation, and hidden tools cannot be invoked by name. |
| M5-A | Auth / scope | Identity binding | Send an unknown credential and A's credential with B's payload owner or row ID. | Unknown credential is rejected and A cannot act on B. |
| M5-P | Persistence | Binding restart | Restart with fixture bindings, then remove one fixture credential and restart again. | Owner mappings remain stable across the first restart and the removed credential loses access after the second. |
| M5-S | Deployment smoke | Exposure gate | Before staging exposure smoke missing credentials, disallowed Origin, reader and writer using injected staging fixtures. | Unauthorized calls fail and only the writer can create. |

### M6. Staging integration tests

- **Goal:** Cover the acceptance checks that do not need a real identity provider yet. Tool discovery, empty periods, null payment method shown as Unspecified, date boundaries, backdated rows, summary parity with the bot helpers, budget pace, CSV/XLSX parity, preview does not write, one UUID creates one row under concurrency and across a restart, stale update/delete fails, and two fixture owners cannot read or change each other’s ids.
- **Effort:** L.
- **Depends on:** M3–M5 incrementally. Run against the staging schema or a local Postgres, not the live ledger. Existing Telegram Vitest stays required.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M6-U | Unit | Fixture oracle | Calculate expected weekly/monthly totals, legacy labels and budget pace using fixed clocks and hand-calculated fixture values. | The suite fails on an injected one-day or one-cent discrepancy. |
| M6-I | Integration / contract | Parity regression | Run the MCP Postgres suite and Telegram Vitest with empty, backdated and legacy fixtures and parse CSV/XLSX output. | Both suites pass and exports preserve dates and values. |
| M6-A | Auth / scope | Isolation regression | With two fixture owners, test every scope and try reading, exporting, updating and deleting the other's ID. | No cross-owner row, totals or settings leak and rejected requests change no rows. |
| M6-P | Persistence | Concurrency regression | Race UUID replays and stale edits/deletes, restart the service and replay again while the row exists. | A single create survives and stale mutations never overwrite committed changes. |
| M6-S | Deployment smoke | Promotion evidence | Run the acceptance suite against the intended staging build with synthetic fixtures and collect sanitized results. | All applicable checks pass for the recorded deployment ID before promotion. |

### M7. Git-backed staging deploy

- **Goal:** A Railway service built from this repository (repository root, `npm run build`, compiled `start:mcp`, generated Prisma client included), Node 22 pinned, healthcheck `/healthz`, the staging Postgres runtime `DATABASE_URL`, and staging auth configuration. Keep migration credentials in migration tooling and verify TLS and reachability for external Postgres. More than one replica is allowed because the database is the shared state. The demo service and its tokens stay as they are. Deployment is done only when explicitly requested, and success means the new deployment status is `SUCCESS`.
- **Effort:** M.
- **Depends on:** M2, M3, and M5. M6 is the promotion gate. No auto-promotion to the Telegram production host.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M7-U | Unit | Build manifest | Verify the start entry, runtime pin, generated Prisma output and staging-only config profile. | The compiled entry and required generated files ship in the artifact. |
| M7-I | Integration / contract | Distributed reads | On a two-replica candidate, create via one instance and read via the other with a new request. | Both replicas see the same committed row without session affinity. |
| M7-A | Auth / scope | Credential boundary | Start with the staging env profile and attempt production OAuth or an unauthorized fixture call. | Staging supports only its intended auth profile and leaves production credentials out of the artifact. |
| M7-P | Persistence | Replica replacement | Replace one disposable replica and repeat the same UUID via the surviving or replacement replica. | Shared Postgres rows persist and the retry produces no duplicate. |
| M7-S | Deployment smoke | Git-backed release | Compare commit SHA and exact Railway deployment ID to the approved staging candidate and smoke HTTPS health plus MCP initialization. | The matching deployment reaches SUCCESS and both endpoints respond correctly. |

### M8. Tool docs for agent hosts

- **Goal:** A short contract page: each tool’s inputs, the UUID retry rule, snapshot fields the client must send back, scope required, error strings, export size limit, and timezone, currency, and resolved local range where relevant. State that Gemini stays on the Telegram path during the transition.
- **Effort:** S.
- **Depends on:** M4 so the page matches the implementation rather than only the plan.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| M8-U | Unit | Examples and schemas | Validate every documented example and expected result against tool schema snapshots. | Examples parse and documented required fields, defaults and limits match. |
| M8-I | Integration / contract | Host walkthrough | Follow the docs to preview, create, retry, edit using a snapshot and open both export formats. | Examples reproduce the documented outputs and error distinctions. |
| M8-A | Auth / scope | Scope examples | Execute each minimal-scope example and repeat without its declared scope. | The documented scope allows use and omission denies it. |
| M8-P | Persistence | Retry guidance | Follow the retry example after process restart and the documented stop condition after deletion. | A saved UUID is reused while unresolved, and resolved operations are never automatically replayed after delete. |
| M8-S | Deployment smoke | Published smoke | Run the docs' read example against staging and compare protocol, URL and response metadata to the documented release. | The agent completes the read using the documented connection settings. |

## Later

Start L1–L3 and L9 on staging while M6 grows. Require all applicable staging checks before L4 and write controls before L5. L6–L8 are independent follow-ons subject to their own data and rollout prerequisites.

### L1. Central OAuth

- **Goal:** The staging and production MCP URLs are OAuth protected resources. Clients use authorization code with PKCE. The server checks issuer, audience, expiry, and scope on every call. Publish protected-resource metadata. Pick a provider that can issue resource-bound tokens, delegated scopes, and per-connection revocation. Interactive sign-in and MFA stay at the provider.
- **Effort:** XL. Most of the time is provider setup and proving two real agent hosts can complete discovery.
- **Depends on:** M7 and a stable HTTPS MCP URL. Keep static test credentials confined to isolated staging or CI. Require OAuth on the production resource.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L1-U | Unit | Claims validation | Test issuer, audience/resource, expiry and signature or introspection response using a mock provider. | Only a valid access credential for this resource passes. |
| L1-I | Integration / contract | OAuth discovery | From each target host, begin with unauthorized MCP, follow protected-resource metadata and complete code plus PKCE. | Both hosts discover the issuer and initialize via HTTPS with the issued resource token. |
| L1-A | Auth / scope | Negative auth | Try wrong audience, expired credential, bad PKCE verifier and disallowed Origin. | Each request fails at its corresponding boundary before finance operations. |
| L1-P | Persistence | Restart continuity | Restart staging MCP while a fixture grant is active, then make a request with that grant. | The resource still verifies the provider grant without local session state. |
| L1-S | Deployment smoke | Hosted discovery smoke | Probe the intended staging URL with both hosts and an unconfigured client. | Both configured hosts read with OAuth, while the unconfigured client gets the documented challenge. |

### L2. Ledger link

- **Goal:** An administrator verifies the existing Telegram account once and stores the link from the provider’s immutable account id to the bot’s `userId` (`msg.from.id` as a string). The server resolves that id after the token check. Agent-supplied user ids, emails, and profile fields are ignored. An unlinked identity gets an account-link-required error. Confirm both agent clients resolve to the same provider account even if their `sub` values differ by client.
- **Effort:** L.
- **Depends on:** L1. No finance table move. Store the link in administrator-only provider metadata for the pilot, following the production plan.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L2-U | Unit | Trusted mapping | Supply pairwise subjects with the same verified immutable account ID, plus an unlinked subject with a matching email. | Both verified subjects resolve to one ledger and the email alone grants no access. |
| L2-I | Integration / contract | Link workflow | Verify a fixture Telegram account, add its admin-managed link and read with both hosts. | Both hosts see identical expense IDs, budget and timezone. |
| L2-A | Auth / scope | Tampered owner | Send an agent-chosen owner ID, change user-editable profile fields, and attempt a tool call before linking. | Edits cannot change the mapping and the unlinked account receives account-link-required. |
| L2-P | Persistence | Link retention | Recreate the app process and reconnect with both hosts. Remove the fixture link at the provider and read again. | The mapping survives app restart and removal makes both hosts unlinked. |
| L2-S | Deployment smoke | Pilot mapping smoke | On staging compare both hosts' resolved fixture identity with the verified Telegram user's ID through sanitized evidence. | Both resolve to the same intended ledger without exposing credentials. |

### L3. Grants and revocation

- **Goal:** Each agent connection has a distinct provider grant ID. Use provider connected-app controls or a small account page backed by its grant API to list and revoke connections. Use rotating refresh tokens where supported. Default scope is read. Expense write, delete, settings, and export are separate. Revocation uses introspection or an equivalent check so a still-unexpired access token fails closed when the grant is revoked or the check cannot be completed. Logs store a connection id and the outcome, not the token and not the ledger contents.
- **Effort:** L.
- **Depends on:** L1 and L2. Two hosts that share one OAuth connection will share one grant; independent agents need separate connections. That constraint should be written into M8’s successor.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L3-U | Unit | Grant policy | Evaluate default read, each explicit scope, revoked and unverifiable mock grant states. | Only granted actions pass and invalid or unverifiable states fail closed. |
| L3-I | Integration / contract | Revocation isolation | Sign in separately from hosts A and B, revoke A while its credential is unexpired, and call both again. | A fails on its next call and B continues reading. |
| L3-A | Auth / scope | Shared host connection | Use one host connection from two internal agents, then revoke it. Also test a separately authorized connection. | Both sharing the connection lose access and the independent connection retains access. |
| L3-P | Persistence | Revocation retention | Revoke a fixture grant, restart the process and retry its unexpired access and refresh paths. | Restart cannot resurrect the grant and the revoked connection cannot refresh. |
| L3-S | Deployment smoke | Provider outage smoke | In disposable staging simulate the grant verifier timing out, then restore it. | Calls fail closed during outage. Only active grants regain access and logs identify outcomes without credentials. |

### L4. Production read-only pilot

- **Goal:** Run the MCP service beside the live Telegram bot, against the production database, with a database role that cannot insert, update, or delete. Apply no new migration. Compare known dates, totals, methods, budget, and timezone between MCP and Telegram. Two connections under the linked account can read. The deployment that gets traffic is the one whose status is `SUCCESS`.
- **Effort:** L, including the backup and role check.
- **Depends on:** L2, L3, and M6. Requires a confirmed backup and a reachability check from Railway to that database. The demo project is not the place to do this.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L4-U | Unit | Read-only policy | Evaluate the pilot allowlist against every registered tool and test SQL grants in a staging mirror. | Read tools are available, mutation tools are blocked and the DB role has no ledger write privileges. |
| L4-I | Integration / contract | Bot parity | Compare known closed-day totals, methods, expense IDs, budget and timezone from Telegram and MCP. | Results agree for the linked owner while Telegram remains available. |
| L4-A | Auth / scope | Two linked reads | Authenticate two independent read connections and attempt scoped writes and a cross-owner read. | Both read the same linked ledger and disallowed calls are refused. |
| L4-P | Persistence | Data preflight | Verify migration status, backup availability and restore evidence on a disposable copy. Snapshot fixture counts before and after the read-only suite. | Schema history is intact and read-only exercises change zero finance rows. |
| L4-S | Deployment smoke | Production pilot smoke | Confirm exact deployment SUCCESS and TLS database connectivity, then initialize both approved hosts and read a known period. | Both reads succeed with correct data and the bot remains online. |

### L5. Production writes

- **Goal:** After staging has covered concurrent and retried writes, enable expense write for one agent. One saved row shows up in Telegram and in the read-only agent. Repeating the same UUID does not insert a second row. Telegram keeps polling during the pilot. Stop polling only after the owner accepts the replacement and other Telegram users have an alternative. Roll back by revoking MCP write access or disabling MCP while Telegram uses the same database.
- **Effort:** L.
- **Depends on:** L4, M6, and L9. Switch to a least-privilege writer role only after approval. Give the pilot agent expense write and keep delete, settings write, and export separately gated. Leave delete disabled for any unattended agent, as the production plan already requires.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L5-U | Unit | Retry and approval policy | Run the normalized write and scope policy against a repeated UUID, changed body and a delete attempt. | Identical retry is allowed, changed body conflicts and delete stays gated. |
| L5-I | Integration / contract | Two-interface write | In staging record one approved synthetic expense, read it through the second host and Telegram, then replay the UUID. | All views show one matching row and updated pace. |
| L5-A | Auth / scope | Scope and rollback | With read-only and write-enabled grants, call create from both. Remove write scope and retry with the former writer. | Only the granted writer can create, and scope removal blocks its next write. |
| L5-P | Persistence | Concurrent restart | Race matching writes through separate staging replicas and replay after replacement. | The same ID remains stored once and rollback leaves the row readable in Telegram. |
| L5-S | Deployment smoke | Controlled production smoke | After approval record one user-approved expense, repeat its UUID, confirm both views, then exercise the rollback procedure as authorized. | One row is visible, Telegram keeps polling, and disabling MCP writes leaves the ledger usable. |

### L6. Month comparison

- **Goal:** A read tool that compares equal elapsed portions of this month and the previous month, using the rules already written in [context.md](context.md): totals, rupee difference, percentage only when the previous total is non-zero, January and short-February edges, timezone-aware boundaries. Category comparison is a separate later slice.
- **Effort:** M.
- **Depends on:** M1 (the date helper and `getExpensesBetween`). Can ship on staging before L4. No migration.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L6-U | Unit | Calendar math | Freeze Jan 10, Mar 31 in leap and non-leap years, and Kolkata midnight near a UTC day boundary. | January rolls into December, February clamps to its last day and all range edges follow local time. |
| L6-I | Integration / contract | Comparison parity | Seed current ₹150 and previous ₹100, then an empty previous period. Compare the proposed MCP result and Telegram /compare when available. | Difference is +₹50 and increase is 50%. With previous zero, percentage is absent. |
| L6-A | Auth / scope | Read scope | Compare as owner A while B has spending in both periods, then call without read. | Only A's rows contribute and the unscoped call is denied. |
| L6-P | Persistence | Stable stored inputs | Restart on unchanged fixtures and repeat with the same clock. | Both totals are unchanged and no comparison writes any rows. |
| L6-S | Deployment smoke | Staging comparison smoke | Ask the target host for month-to-month comparison using known staging fixtures. | It reports both resolved ranges, totals, direction and the applicable percentage. |

### L7. Restore a deleted expense

- **Goal:** Decide between a short-lived undo snapshot and a soft-delete column, then expose a restore tool that recreates or undeletes the owned row with its original id and `createdAt`. Unauthorized and already-used restores do nothing and do not reveal whether the id belongs to someone else. This is the MCP form of the “Undo delete” design in [context.md](context.md).
- **Effort:** L if it needs a migration and backfill rules; M if it is an explicit, server-side undo record with a short TTL and no history table.
- **Depends on:** M4. Coordinate restore and replay retention with L8 before enabling production delete. Verify the original row is restored at most once.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L7-U | Unit | Restore eligibility | Test expired, consumed and valid undo records against a fixed clock. | Only a valid unused restore is eligible. |
| L7-I | Integration / contract | Concurrent restore | Delete one fixture and send two restore requests concurrently. | At most one succeeds and original ID, createdAt and amount are preserved. |
| L7-A | Auth / scope | Restore ownership | Try the restore with B's grant and with A's grant missing the defined restore permission. | Both fail opaquely and neither consumes the valid restore. |
| L7-P | Persistence | Restart and expiry | Delete a fixture, restart before TTL and restore. Repeat after TTL with a different fixture. | The valid undo survives restart and the expired row stays deleted. |
| L7-S | Deployment smoke | Disposable release smoke | On staging delete and restore one fixture through the intended host, then list and export it. | It appears exactly once with the original ID, date and values. |

### L8. Idempotency after delete

- **Goal:** A create replay after a hard delete returns the original outcome or a conflict, instead of inserting a new row with the same id. Store the operation key, the owner, and a hash of the body outside the expense row.
- **Effort:** M.
- **Depends on:** M4. Needs a new table or an equivalent record. Atomically couple the record to create and delete outcomes. Define retention and reject conflicting payloads without disclosing ownership. A soft-delete design can use the retained row if it preserves replay semantics throughout the supported interval.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L8-U | Unit | Replay outcome | Table-test an original payload, changed payload and expired replay record against the documented retention policy. | Matching replay gives the retained outcome, changed payload conflicts, and expiration follows the explicit policy. |
| L8-I | Integration / contract | Delete/replay race | Race a retry against deletion of an existing fixture and retry again after deletion completes. | No request resurrects a deleted expense within the retention interval. |
| L8-A | Auth / scope | Replay ownership | Try A's used UUID via B and compare error shape to a collision with no available row. | The result exposes no information about A's expense or replay record. |
| L8-P | Persistence | Atomic retention | Inject failure between ledger and replay-record operations, recover, then restart and replay after a committed delete. | The transaction leaves no partial state and replay cannot resurrect the row. |
| L8-S | Deployment smoke | Cross-replica smoke | On disposable staging delete a fixture via one replica and replay via another. | Replica changes do not bypass replay protection. |

### L9. Audit and rate limits

- **Goal:** Per-connection limits on write and export calls, and an audit record of connection id, tool name, expense id when present, and outcome. No amounts, descriptions, or tokens in the log. This is the production version of the N6 log line.
- **Effort:** M.
- **Depends on:** M5 for fixture labels and L3 for real connection IDs. Implement and test quota and audit policy on staging before wiring OAuth grant IDs. Verify limits are shared across replicas before enabling writes.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L9-U | Unit | Limit and log format | Advance a fake clock across quota reset and serialize a synthetic event with a credential and body sentinel. | Limits reset on time and the record contains only allowed metadata. |
| L9-I | Integration / contract | Limit response | Exhaust one connection's write and export limits and capture the documented throttle responses. | Excess calls have no effect and the response tells clients when to retry. |
| L9-A | Auth / scope | Grant separation | Exhaust A's quota, then exercise B and a revoked credential. | B retains its own quota and revocation fails closed regardless of capacity. |
| L9-P | Persistence | Shared state | Consume quota on one replica, replace it and call again on another before reset. | Quota remains enforced across restarts and replicas. |
| L9-S | Deployment smoke | Staging rollout smoke | On staging trigger allow, deny and throttle outcomes from fixture connections and inspect sanitized records. | Outcomes carry the expected connection and operation identifiers and omit credentials and financial fields. |

### L10. What happens to the public demo

- **Goal:** After the read-only pilot works, either shut the demo service down or keep it as a clearly fake shared ledger for client experiments. If it stays, leave `demo: true`, document whichever persistence model is enabled, and keep its tokens different from staging and production. If it goes, delete the Railway service only when asked, and remove the public URL from the docs.
- **Effort:** S.
- **Depends on:** L4 so there is a replacement endpoint for real questions.

| ID | Type | Description | Steps | Expected result |
| --- | --- | --- | --- | --- |
| L10-U | Unit | Decision documentation | Validate the chosen keep or retire release checklist against the supported endpoint and store policy. | Required steps and references are present for the selected option. |
| L10-I | Integration / contract | Client migration | Follow the keep or retire guide with a fixture host connection. | Keep points to the fictional ledger and retire directs users to the authorized pilot. |
| L10-A | Auth / scope | Credential separation | On disposable equivalents, attempt to use a demo credential on staging and the pilot and verify retired credentials if applicable. | No demo credential authorizes access to real data, and retired access is unavailable. |
| L10-P | Persistence | Data lifecycle | Rehearse restart for keep or archive/delete policy for retire on an isolated fixture. | Keep matches the documented reset/retention policy. Retire handles only the intended demo storage. |
| L10-S | Deployment smoke | Endpoint verification | After the separately approved change, probe the demo health URL and the pilot. | Keep serves demo health, or retire has no functioning demo route. Pilot health and authorized reads still pass. |

## Suggested sequence

1. Start N1, N6, N7, N8 and N9 on the demo track. Document the currently verified behavior first and use release and regression checks on subsequent changes.
2. In parallel, start M1 and provision M3. Build M2 and the M5 authorization boundary while M1 stabilizes. Use synthetic fixtures throughout.
3. Implement M4 with M5 and M6 coverage per tool. Bring up M7 with authenticated access and keep M8 examples current. Start target-host OAuth discovery as soon as staging HTTPS is available.
4. Complete L1–L3 on staging, including independent revocation. Implement L9 against fixture credentials and then grant IDs. Require the staging acceptance suite, backup and database reachability checks before L4. Require audit, rate limits and tested rollback before L5.
5. Run L4, then L5 with Telegram still active. Keep production delete gated on the L7/L8 design and tests. L6 can ship independently after M1. Decide whether to keep the public demo at L10.
6. If continued demo use justifies it, schedule N2 → N3 → N4 → N5 with N7 coverage for every change. Keep a single replica with either process-local or single-writer file storage.

## Out of scope for this plan

Bank feeds, payments, and transfers stay out, matching the current app. The demo must not receive the live `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, or `GEMINI_API_KEY`. Rotating or printing the current Railway tokens is a separate, explicit operation, not part of implementing this document.
