import express, { type ErrorRequestHandler } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { PrismaClient } from "../../generated/prisma";
import type { Principal } from "./config";
import { createFinanceServer } from "./tools";

export function createApp(
  prisma: PrismaClient,
  authenticate: (header: string | undefined) => Principal | undefined,
  clock: () => Date = () => new Date(),
) {
  const app = express();
  app.disable("x-powered-by");

  app.get("/healthz", async (_req, res) => {
    try {
      await prisma.expense.findFirst({ select: { title: true } });
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });

  app.all("/mcp", (req, res, next) => {
    if (req.headers.origin !== undefined) {
      res.status(403).json({ error: "Origin is not allowed." });
      return;
    }
    const principal = authenticate(req.headers.authorization);
    if (!principal) {
      res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "Authentication required." });
      return;
    }
    res.locals.principal = principal;
    next();
  });

  app.post("/mcp", express.json({ limit: "32kb" }), async (req, res) => {
    const server = createFinanceServer(prisma, res.locals.principal, clock());
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.once("close", () => void server.close().catch(() => undefined));
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_req, res) => res.set("Allow", "POST").sendStatus(405));

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(new Error("MCP request failed."));
    const status = error.status === 400 || error.status === 413 ? error.status : 500;
    res.status(status).json({ error: "MCP request failed." });
  };
  app.use(handleError);
  return app;
}
