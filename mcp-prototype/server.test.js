import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "./server.js";

test("two MCP clients share a demo ledger but have distinct permissions", async (t) => {
  const readToken = "read_test_token_12345678901234567890";
  const writeToken = "write_test_token_12345678901234567890";
  const http = createApp({ readToken, writeToken, clock: () => new Date("2026-11-25T20:00:00Z") })
    .listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => new Promise((resolve) => http.close(resolve)));
  const base = `http://127.0.0.1:${http.address().port}`;
  const url = new URL("/mcp", base);

  async function connect(name, token) {
    const client = new Client({ name, version: "1.0.0" });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }));
    return client;
  }

  async function call(client, name, args = {}) {
    return client.callTool({ name, arguments: args });
  }

  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(url, { method: "POST" })).status, 401);
  assert.equal((await fetch(url, { method: "POST", headers: { Origin: "https://example.org" } })).status, 403);

  const reader = await connect("reader", readToken);
  const writer = await connect("writer", writeToken);
  assert.equal((await reader.listTools()).tools.length, 2);
  assert.equal((await writer.listTools()).tools.length, 3);

  const filter = { period: "today", category: "Food", paymentMethod: "UPI" };
  const summarize = () => call(reader, "finance_spending_summary", filter);
  assert.equal((await summarize()).structuredContent.total, 450);

  const expense = {
    id: "00000000-0000-4000-8000-000000000010",
    date: "2026-11-26",
    amount: 50.29,
    category: "Food",
    description: "Sample coffee",
    paymentMethod: "UPI",
  };
  assert.equal((await call(reader, "finance_create_expense", expense)).isError, true);
  assert.equal((await call(writer, "finance_create_expense", { ...expense, date: "2026-02-30" })).isError, true);
  assert.equal((await call(writer, "finance_create_expense", expense)).structuredContent.created, true);
  assert.equal((await call(writer, "finance_create_expense", expense)).structuredContent.created, false);
  assert.equal((await call(writer, "finance_create_expense", { ...expense, amount: 51 })).isError, true);
  assert.equal((await summarize()).structuredContent.total, 500.29);
  const { expenses } = (await call(reader, "finance_list_expenses", { limit: 1 })).structuredContent;
  assert.deepEqual(expenses, [expense]);
});
