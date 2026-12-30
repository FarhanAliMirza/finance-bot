# Finance MCP prototype

This standalone demo exposes three finance tools over Streamable HTTP. It starts with three fictional expenses and stores new entries in memory until restart. All callers on one running instance share the same demo ledger. Use sample data for testing.

## Run locally

From the project root with Node.js 22.12 or newer, run these commands in PowerShell.

```powershell
cd mcp-prototype
npm ci
npm start
```

In your MCP client, add a Streamable HTTP server with the URL `http://127.0.0.1:3333/mcp`. Use this URL when the agent host runs on the same machine and can reach your loopback interface. A cloud-hosted agent needs an HTTPS endpoint it can reach.

Try asking your agent:

- “Use the finance tools to show what I spent today on food by UPI.” The initial total is ₹450 on the day the server starts in `Asia/Kolkata`.
- “Record a sample expense of ₹80 for coffee today, paid by UPI.” The agent should use a fresh UUID for the entry and reuse it if it retries.
- “List the last five demo expenses.” A second connected agent should be able to see the coffee entry.

The tools are `finance_list_expenses`, `finance_spending_summary`, and `finance_create_expense`. Summaries support `today`, `month`, and `all`, with category and payment method filters. Run `npm test` for a two-client MCP handshake, tool discovery, permission check, and shared-ledger smoke test.

## Try separate read and write access

Stop the running demo. Generate two distinct tokens in PowerShell, then restart it.

```powershell
$env:MCP_READ_TOKEN = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:MCP_WRITE_TOKEN = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm start
```

Configure one client to send `Authorization: Bearer <read token>` and the other to send `Authorization: Bearer <write token>`. The first discovers just the read tools. The second can also record an expense. This tests separate access to a shared ledger using demo tokens. Central OAuth and the existing PostgreSQL integration are described in the [production plan](../MCP_SERVER_PLAN.md).

## Try it from a cloud-hosted agent

For an optional Railway demo, set the service root directory to `/mcp-prototype`, the start command to `npm start`, and the healthcheck path to `/healthz`. Set `MCP_HOST=0.0.0.0` and configure at least one generated demo token as a Railway service variable. Use one replica to keep the in-memory ledger shared. Railway provides `PORT`. Generate a public HTTPS domain and connect a client that supports custom authorization headers to `https://<railway-domain>/mcp`. The demo rejects browser-origin requests and requires a token when listening on a network interface. [Railway public networking](https://docs.railway.com/networking/public-networking) · [Railway healthchecks](https://docs.railway.com/deployments/healthchecks)
