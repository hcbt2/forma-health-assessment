import "server-only";

import { findValidSession, requireNonDemoWrite } from "../auth/session";
import { generateSessionToken, hashSessionToken, serializeSessionCookie, sessionMaxAge } from "../auth/token";
import { prisma } from "../db/client";

export async function createOrReuseSession(request: Request) {
  const session = await findValidSession(request);
  if (session) {
    requireNonDemoWrite(session);
    const assessment = await prisma.assessment.findUniqueOrThrow({
      where: { userId: session.userId },
      select: { status: true },
    });
    return { status: 200, body: { status: assessment.status } };
  }

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + sessionMaxAge * 1000);
  // Prisma executes the nested writes as a single transaction.
  await prisma.user.create({
    data: {
      sessions: { create: { tokenHash: hashSessionToken(token), expiresAt } },
      assessment: { create: { status: "DRAFT", version: 0 } },
      subscription: { create: { subscriptionStatus: "FREE" } },
    },
    select: { id: true },
  });
  return { status: 201, body: { status: "DRAFT" }, headers: { "Set-Cookie": serializeSessionCookie(token) } };
}
