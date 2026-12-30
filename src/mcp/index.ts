import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma";
import { createApp } from "./app";
import { createAuthenticator } from "./config";

const authenticate = createAuthenticator(process.env.MCP_CREDENTIALS_JSON);
const connectionString = process.env.MCP_DATABASE_URL;
if (!connectionString) throw new Error("Set MCP_DATABASE_URL to the PostgreSQL runtime connection.");
const port = Number(process.env.PORT ?? 3334);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid MCP port.");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: 3000 }),
});
const server = createApp(prisma, authenticate).listen(port, process.env.MCP_HOST ?? "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => void prisma.$disconnect()));
}
