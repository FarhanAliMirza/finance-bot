import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const scopeSchema = z.enum(["read", "write", "delete", "settings:write", "export"]);
export type Scope = z.infer<typeof scopeSchema>;
export type Principal = { userId: string; scopes: ReadonlySet<Scope> };

const digest = (value: string) => createHash("sha256").update(value).digest();
const token = z.string().regex(/^[A-Za-z0-9_-]{32,}$/);
const credentialsSchema = z.array(z.strictObject({
  token,
  userId: z.string().trim().min(1),
  scopes: z.array(scopeSchema).min(1),
})).min(1);

export function createAuthenticator(json: string | undefined) {
  const records = (() => {
    try {
      const parsed = credentialsSchema.parse(JSON.parse(json ?? ""));
      if (new Set(parsed.map((record) => record.token)).size === parsed.length) return parsed;
    } catch {
      // Configuration errors must never include credential values.
    }
    throw new Error("Set MCP_CREDENTIALS_JSON to distinct scoped credentials.");
  })();
  const credentials = records.map(({ token, userId, scopes }) => ({
    hash: digest(token), userId, scopes: new Set(scopes),
  }));

  return (authorization: string | undefined): Principal | undefined => {
    const bearer = /^Bearer ([A-Za-z0-9_-]{32,})$/i.exec(authorization ?? "")?.[1];
    if (!bearer) return undefined;
    const hash = digest(bearer);
    let principal: Principal | undefined;
    for (const credential of credentials) {
      if (timingSafeEqual(hash, credential.hash)) {
        principal = { userId: credential.userId, scopes: credential.scopes };
      }
    }
    return principal;
  };
}
