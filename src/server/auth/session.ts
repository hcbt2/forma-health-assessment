import "server-only";

import { prisma } from "../db/client";
import { AppError } from "../http";
import { hashSessionToken, readSessionCookie } from "./token";

export async function findValidSession(request: Request) {
  const token = readSessionCookie(request);
  if (!token) return null;

  return prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token), expiresAt: { gt: new Date() }, revokedAt: null },
    select: { id: true, userId: true, user: { select: { isDemo: true } } },
  });
}

export async function requireSession(request: Request) {
  const session = await findValidSession(request);
  if (!session) throw new AppError("SESSION_INVALID");
  return session;
}

export function requireNonDemoWrite(session: { user: { isDemo: boolean } }): void {
  if (session.user.isDemo) throw new AppError("DEMO_READ_ONLY");
}
