import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { expect, test } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { createApp } from "./app";
import { createAuthenticator, type Scope } from "./config";

test("staging credentials are fail-closed, distinct and owner-bound", () => {
  const token = randomBytes(32).toString("hex");
  const credential = { token, userId: "fixture", scopes: ["read"] };
  for (const invalid of [undefined, "{}", JSON.stringify([credential, credential])]) {
    expect(() => createAuthenticator(invalid)).toThrow("Set MCP_CREDENTIALS_JSON");
  }
  const authenticate = createAuthenticator(JSON.stringify([credential]));
  expect(authenticate(undefined)).toBeUndefined();
  expect(authenticate("Bearer " + randomBytes(32).toString("hex"))).toBeUndefined();
  expect(authenticate("Bearer " + token)).toEqual({ userId: "fixture", scopes: new Set(["read"]) });
});

const testUrl = process.env.MCP_TEST_DATABASE_URL;

test.skipIf(!testUrl)("scoped MCP clients share persistent Postgres rows only within their owner", async () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl }) });
  const userId = randomUUID();
  const otherId = randomUUID();
  const connectAs = (owner: string, scopes: Scope[]) => ({ userId: owner, scopes, token: randomBytes(32).toString("hex") });
  const writer = connectAs(userId, ["read", "write", "delete", "settings:write", "export"]);
  const reader = connectAs(userId, ["read"]);
  const other = connectAs(otherId, writer.scopes);
  const authenticate = createAuthenticator(JSON.stringify([reader, writer, other]));
  const clients: Client[] = [];
  const now = new Date("2026-11-30T00:15:00Z");
  const listen = async () => {
    const server = createApp(db, authenticate, () => now).listen(0, "127.0.0.1");
    await once(server, "listening");
    return server;
  };
  let server = await listen();
  const base = () => "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const connect = async (token: string) => {
    const client = new Client({ name: "fixture", version: "1" });
    clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(base() + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }));
    return client;
  };
  const call = (client: Client, tool: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name: "finance_" + tool, arguments: args });
  const close = () => new Promise<void>((resolve, reject) =>
    server.close((error) => error ? reject(error) : resolve()));

  try {
    expect(await fetch(base() + "/healthz").then((res) => res.json())).toEqual({ status: "ok" });
    expect((await fetch(base() + "/mcp", { method: "POST" })).status).toBe(401);
    expect((await fetch(base() + "/mcp", { method: "POST", headers: { Origin: "https://example.org" } })).status).toBe(403);
    const writeClient = await connect(writer.token);
    const readClient = await connect(reader.token);
    const otherClient = await connect(other.token);
    expect((await writeClient.listTools()).tools).toHaveLength(11);
    expect((await readClient.listTools()).tools.map(({ name }) => name).sort()).toEqual([
      "finance_get_budget", "finance_get_settings", "finance_list_expenses",
      "finance_preview_expense", "finance_spending_summary",
    ]);
    const expense = { id: randomUUID(), amount: 450.25, category: "Food", description: "Groceries", date: "2026-11-30", paymentMethod: "UPI" };
    expect((await call(readClient, "create_expense", expense)).isError).toBe(true);
    expect((await call(readClient, "export_expenses")).isError).toBe(true);
    expect((await call(writeClient, "create_expense", { ...expense, date: "2026-02-30" })).isError).toBe(true);
    expect((await call(readClient, "preview_expense", { amount: 200 })).structuredContent).toMatchObject({ proposal: { amount: 200 }, missing: ["category", "description", "paymentMethod", "date"] });
    expect(await db.expense.count({ where: { userId } })).toBe(0);
    const attempts = await Promise.all([call(writeClient, "create_expense", expense), call(writeClient, "create_expense", expense)]);
    expect(attempts.map((result) => result.structuredContent)).toEqual(expect.arrayContaining([
      expect.objectContaining({ created: true }), expect.objectContaining({ created: false }),
    ]));
    expect((await call(otherClient, "create_expense", expense)).isError).toBe(true);
    const saved = attempts[0].structuredContent?.expense as { snapshot: Record<string, unknown> };
    const reviewed = { id: expense.id, expected: saved.snapshot };
    expect((await call(otherClient, "delete_expense", reviewed)).isError).toBe(true);
    expect((await call(otherClient, "update_expense", { ...reviewed, patch: { amount: 99 } })).isError).toBe(true);
    expect((await call(otherClient, "list_expenses")).structuredContent).toMatchObject({ expenses: [] });
    expect((await call(readClient, "spending_summary", { period: "week", category: "Food", paymentMethod: "UPI" })).structuredContent).toMatchObject({
      currency: "INR", timezone: "Asia/Kolkata", range: { from: "2026-11-30", to: "2026-11-30" }, total: 450.25, count: 1,
    });
    const legacy = await db.expense.create({ data: { userId, amount: 20, category: "Other", title: "Legacy", description: "Legacy", createdAt: now } });
    const page = await call(readClient, "list_expenses", { limit: 1 });
    const next = await call(readClient, "list_expenses", { limit: 1, cursor: page.structuredContent?.nextCursor });
    const listed = [page, next].flatMap((result) => (result.structuredContent?.expenses ?? []) as { id: string; paymentMethod: string }[]);
    expect(listed).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: expense.id, paymentMethod: "UPI" }),
      expect.objectContaining({ id: legacy.id, paymentMethod: "Unspecified" }),
    ]));
    expect((await call(writeClient, "set_budget", { monthlyBudget: 1000, expected: null })).structuredContent).toMatchObject({ monthlyBudget: 1000 });
    expect((await call(writeClient, "set_budget", { monthlyBudget: 1200, expected: null })).isError).toBe(true);
    expect((await call(readClient, "get_budget")).structuredContent).toMatchObject({ budget: { pace: { spent: 470.25, remaining: 529.75 } } });
    expect((await call(writeClient, "set_timezone", { timezone: "Asia/Kolkata", expected: null })).structuredContent).toMatchObject({ effectiveTimezone: "Asia/Kolkata" });
    expect((await call(readClient, "get_settings")).structuredContent).toMatchObject({ expectedTimezone: "Asia/Kolkata" });
    const csv = (await call(writeClient, "export_expenses")).structuredContent;
    expect(csv).toMatchObject({ rowCount: 2, mimeType: "text/csv; charset=utf-8" });
    expect(Buffer.from(String(csv?.data), "base64").toString()).toContain("Legacy,Unspecified");
    const xlsx = (await call(writeClient, "export_expenses", { format: "xlsx" })).structuredContent;
    expect(Buffer.from(String(xlsx?.data), "base64").subarray(0, 2).toString()).toBe("PK");
    expect((await call(writeClient, "export_expenses", { period: { from: "2025-01-01", to: "2026-11-30" } })).isError).toBe(true);

    await Promise.all(clients.splice(0).map((client) => client.close()));
    await close();
    server = await listen();
    const reconnected = await connect(writer.token);
    expect((await call(reconnected, "create_expense", expense)).structuredContent).toMatchObject({ created: false });
    const update = await call(reconnected, "update_expense", { ...reviewed, patch: { amount: 450 } });
    expect(update.structuredContent).toMatchObject({ expense: { amount: 450 } });
    expect((await call(reconnected, "delete_expense", reviewed)).isError).toBe(true);
    const updated = update.structuredContent?.expense as { snapshot: Record<string, unknown> };
    expect((await call(reconnected, "delete_expense", { ...reviewed, expected: updated.snapshot })).structuredContent).toMatchObject({ deleted: true });
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    if (server.listening) await close();
    const where = { userId: { in: [userId, otherId] } };
    try {
      await db.$transaction([db.expense.deleteMany({ where }), db.userBudget.deleteMany({ where }), db.userSettings.deleteMany({ where })]);
    } finally {
      await db.$disconnect();
    }
  }
}, 20_000);
