import "server-only";

import { payResponseSchema } from "../../contracts/payment";
import { prisma } from "../db/client";
import { AppError } from "../http";

export async function activateDemoSubscription(userId: string) {
  return prisma.$transaction(async (tx) => {
    const assessment = await tx.assessment.findUnique({
      where: { userId },
      select: { status: true, result: { select: { id: true } } },
    });
    if (assessment?.status !== "SUBMITTED" || !assessment.result) {
      throw new AppError("NOT_SUBMITTED");
    }

    const data = { subscriptionStatus: "ACTIVE", activatedAt: new Date() } as const;
    const updated = await tx.subscription.updateMany({
      where: { userId, subscriptionStatus: "FREE" },
      data,
    });
    if (updated.count === 0) {
      const where = { userId };
      const existing = await tx.subscription.findUnique({ where });
      if (!existing) {
        // PostgreSQL skips a concurrent insert without aborting the transaction.
        const inserted = await tx.subscription.createMany({ data: { userId, ...data }, skipDuplicates: true });
        if (inserted.count === 0 && (await tx.subscription.findUnique({ where }))?.subscriptionStatus !== "ACTIVE") {
          throw new AppError("INTERNAL_ERROR");
        }
      } else if (existing.subscriptionStatus !== "ACTIVE") {
        throw new AppError("INTERNAL_ERROR");
      }
    }
    return payResponseSchema.parse({ subscriptionStatus: "ACTIVE" });
  }, { isolationLevel: "ReadCommitted" });
}
