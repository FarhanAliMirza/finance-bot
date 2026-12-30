# Finance MCP service

The MCP service uses the existing finance ledger and starts from `dist/mcp/index.js`. Its credential must map to the **existing** ledger owner ID (the Telegram user ID stored as `Expense.userId`). Keeping that ID preserves access to the imported expenses, budget, and timezone.

## Build the MCP image

From the repository root:

```powershell
docker build -f Dockerfile.mcp -t finance-mcp:local .
```

The image listens on `0.0.0.0` and uses `PORT` (default 3334). It also includes Prisma CLI and the migration history for Railway's pre-deploy command.

## Copy Neon to Railway

1. Add PostgreSQL in your Railway project. Use an empty database on a PostgreSQL major version at least as new as the Neon source. Use PostgreSQL client tools at least as new as the source, and the direct (unpooled) Neon URL. [Railway PostgreSQL](https://docs.railway.com/databases/postgresql)
2. Pause writers to Neon before the final copy. In PowerShell, with the Neon direct URL and Railway public PostgreSQL URL loaded into the process environment, run the commands below. The archive includes the Prisma migration history along with expenses, budget, and settings. Keep it somewhere private, outside the repo.

   ```powershell
   pg_dump --dbname="$env:NEON_DIRECT_URL" --format=custom --no-owner --no-acl --file=finance-neon.dump
   pg_restore --dbname="$env:RAILWAY_DATABASE_PUBLIC_URL" --single-transaction --exit-on-error --no-owner --no-acl finance-neon.dump
   ```

   Run the restore after the dump succeeds. Use Railway's TCP proxy for this copy when running PostgreSQL tools outside the Railway project. [Railway external connections](https://docs.railway.com/databases/postgresql#connecting-externally)
3. Deploy the MCP service using the settings below. Its pre-deploy step adds `Expense.title` and derives legacy titles from the first 60 characters of each description, with whitespace normalized. The descriptions themselves stay intact.
4. Compare expense counts and totals for your owner ID between Neon and Railway. Check several older expenses, their descriptions, and your budget and timezone through MCP. Keep the Neon copy and backup until you have verified the Railway service and confirmed all active clients use Railway.

## Railway MCP service settings

Create a separate service from the repository containing `Dockerfile.mcp`. Configure these variables on that service, replacing `Postgres` if your Railway database service has a different name.

```dotenv
RAILWAY_DOCKERFILE_PATH=Dockerfile.mcp
MCP_DATABASE_URL=${{Postgres.DATABASE_URL}}
DIRECT_URL=${{Postgres.DATABASE_URL}}
```

Set the pre-deploy command to `./node_modules/.bin/prisma migrate deploy --config prisma.config.ts` and the healthcheck path to `/healthz`. Use the image's default start command. [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles) and [deployment settings](https://docs.railway.com/platform/advanced-concepts).

Set `MCP_CREDENTIALS_JSON` as a service secret. Each entry binds a distinct random bearer to one existing ledger owner and explicitly granted scopes. Use at least 32 letters, digits, hyphens or underscores per bearer. For example, start with read access while validating the imported ledger:

```json
[
  {
    "token": "<inject generated bearer>",
    "userId": "<existing Expense.userId>",
    "scopes": ["read"]
  }
]
```

Configure your client to use Streamable HTTP at `https://<mcp-service-domain>/mcp` with the bearer in its credential store. Generate a Railway HTTPS domain if the client runs outside the project. The service currently uses scoped static bearers. Managed OAuth and account linking are separate work described in [MCP_SERVER_PLAN.md](../../MCP_SERVER_PLAN.md).

Read access includes list, summary, budget and settings reads, and expense preview. Expense create and update require `write`. Deletion requires `delete`. Budget and timezone setters require `settings:write`. Export requires `export`. For updates and deletes, pass the row's `snapshot` as `expected`. Reuse a create UUID for retries while the operation is unresolved. Hard deletion removes the create key, so replay protection ends when that row is deleted. CSV and XLSX exports return base64 file data and have limits of 366 days, 5,000 rows and 2 MiB before encoding.

## Local tests

Run `npm test`. To include the HTTP and persistence integration test, set `MCP_TEST_DATABASE_URL` to a migrated disposable PostgreSQL instance. The test generates isolated ledger owners and credentials and cleans up those owners' rows.
