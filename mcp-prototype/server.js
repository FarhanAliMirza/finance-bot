import { createHash, timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const timezone = "Asia/Kolkata";
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone });
const category = z.enum([
  "Food", "Travel", "Utilities", "Shopping", "Medical", "Subscription",
  "Entertainment", "Gift", "Investment", "Other",
]);
const paymentMethod = z.enum(["Cash", "Card", "UPI"]);
const period = z.enum(["today", "month", "all"]).default("month");
const expenseInput = {
  id: z.uuid().describe("Use a new UUID for each expense. Reuse it when retrying the same operation."),
  date: z.iso.date().describe(`Expense date as YYYY-MM-DD in ${timezone}.`),
  amount: z.number().positive().max(1_000_000_000).multipleOf(0.01),
  category,
  description: z.string().trim().min(1).max(200),
  paymentMethod,
};

function sampleExpenses(date) {
  return [
    { id: "00000000-0000-4000-8000-000000000001", date, amount: 450, category: "Food", description: "Sample groceries", paymentMethod: "UPI" },
    { id: "00000000-0000-4000-8000-000000000002", date, amount: 120, category: "Travel", description: "Sample taxi", paymentMethod: "Cash" },
    { id: "00000000-0000-4000-8000-000000000003", date, amount: 299, category: "Subscription", description: "Sample music subscription", paymentMethod: "Card" },
  ];
}

function result(data) {
  const structuredContent = { demo: true, currency: "INR", timezone, ...data };
  return { structuredContent, content: [{ type: "text", text: JSON.stringify(structuredContent) }] };
}

function createMcp(expenses, canWrite, today) {
  const server = new McpServer({ name: "finance-mcp-prototype", version: "0.1.0" });
  const readOnly = { readOnlyHint: true };

  server.registerTool("finance_list_expenses", {
    description: "List recent expenses from the shared demo ledger.",
    annotations: readOnly,
    inputSchema: { limit: z.number().int().min(1).max(50).default(5) },
  }, ({ limit }) => {
    const recent = Array.from(expenses.values()).reverse();
    recent.sort((a, b) => b.date.localeCompare(a.date));
    return result({ expenses: recent.slice(0, limit) });
  });

  server.registerTool("finance_spending_summary", {
    description: "Calculate total spending and expense count from the demo ledger, optionally filtered by category or payment method.",
    annotations: readOnly,
    inputSchema: { period, category: category.optional(), paymentMethod: paymentMethod.optional() },
  }, (filters) => {
    const start = { today, month: `${today.slice(0, 7)}-01`, all: "0000-01-01" }[filters.period];
    const matches = Array.from(expenses.values()).filter((expense) =>
      expense.date >= start && expense.date <= today &&
      (!filters.category || expense.category === filters.category) &&
      (!filters.paymentMethod || expense.paymentMethod === filters.paymentMethod)
    );
    const total = matches.reduce((sum, expense) => sum + Math.round(expense.amount * 100), 0) / 100;
    return result({ period: filters.period, total, count: matches.length });
  });

  if (canWrite) {
    server.registerTool("finance_create_expense", {
      description: "Record a confirmed expense in the shared demo ledger. The entry lasts until the server restarts.",
      annotations: { destructiveHint: false, idempotentHint: true },
      inputSchema: expenseInput,
    }, (expense) => {
      const existing = expenses.get(expense.id);
      if (existing && !isDeepStrictEqual(expense, existing)) {
        return { isError: true, content: [{ type: "text", text: "This ID is already used by a different expense." }] };
      }
      if (expense.date > today || (!existing && expenses.size >= 1000)) {
        return { isError: true, content: [{ type: "text", text: "Use a date through today and keep the demo ledger under 1,000 entries." }] };
      }
      expenses.set(expense.id, expense);
      return result({ expense, created: !existing });
    });
  }

  return server;
}

function digest(value) {
  return createHash("sha256").update(value).digest();
}

export function createApp({ readToken, writeToken, clock = () => new Date() } = {}) {
  const credentials = [readToken, writeToken].filter((token) => token !== undefined);
  if (credentials.some((token) => !/^[a-zA-Z0-9_-]{32,}$/.test(token)) ||
      (readToken && readToken === writeToken)) {
    throw new Error("Use distinct demo tokens with at least 32 letters, digits, underscores, or hyphens.");
  }
  const readHash = readToken && digest(readToken);
  const writeHash = writeToken && digest(writeToken);
  const expenses = new Map(sampleExpenses(calendar.format(clock())).map((expense) => [expense.id, expense]));
  const app = express();

  app.get("/healthz", (_req, res) => res.json({ status: "ok", demo: true }));
  app.all("/mcp", (req, res, next) => {
    if (req.headers.origin !== undefined) {
      return res.status(403).json({ error: "Browser origins are disabled for this demo." });
    }
    if (credentials.length === 0) {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host ?? "")) {
        return res.status(403).json({ error: "Use the loopback URL." });
      }
      res.locals.canWrite = true;
      return next();
    }

    const token = /^Bearer ([a-zA-Z0-9_-]+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const tokenHash = token && digest(token);
    const canWrite = tokenHash && writeHash && timingSafeEqual(tokenHash, writeHash);
    const canRead = tokenHash && readHash && timingSafeEqual(tokenHash, readHash);
    if (!canRead && !canWrite) {
      return res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "A demo token is required." });
    }
    res.locals.canWrite = Boolean(canWrite);
    next();
  });

  app.post("/mcp", express.json({ limit: "32kb" }), async (req, res) => {
    const server = createMcp(expenses, res.locals.canWrite, calendar.format(clock()));
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.once("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_req, res) => res.set("Allow", "POST").sendStatus(405));
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.MCP_HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 3333);
  const readToken = process.env.MCP_READ_TOKEN;
  const writeToken = process.env.MCP_WRITE_TOKEN;
  if (host !== "127.0.0.1" && !readToken && !writeToken) {
    throw new Error("Set MCP_READ_TOKEN or MCP_WRITE_TOKEN before binding to a network interface.");
  }
  createApp({ readToken, writeToken }).listen(port, host, () => {
    console.log(`Finance MCP demo listening on http://${host}:${port}/mcp`);
  });
}
