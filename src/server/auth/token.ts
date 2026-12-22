import "server-only";

import { createHash, randomBytes } from "node:crypto";

const sessionCookie = "sessionId";
export const sessionMaxAge = 7 * 24 * 60 * 60;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isSessionToken(token: string): boolean {
  return token.length === 43 && /^[A-Za-z0-9_-]+$/.test(token)
    && Buffer.from(token, "base64url").toString("base64url") === token;
}

export function readSessionCookie(request: Request): string | null {
  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const prefix = `${sessionCookie}=`;
  const matches = cookies.map((cookie) => cookie.trim()).filter((cookie) => cookie.startsWith(prefix));
  if (matches.length !== 1) return null;

  const token = matches[0].slice(prefix.length);
  return isSessionToken(token) ? token : null;
}

export function serializeSessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${sessionCookie}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMaxAge}${secure}`;
}
