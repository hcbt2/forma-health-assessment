import "server-only";

import { reportSchema } from "../../contracts/report";
import { prisma } from "../db/client";
import { AppError } from "../http";

export async function getReport(userId: string) {
  const [assessment, subscription] = await Promise.all([
    prisma.assessment.findUnique({
      where: { userId },
      select: { status: true, weightKg: true, targetWeightKg: true, result: true },
    }),
    prisma.subscription.findUnique({ where: { userId }, select: { subscriptionStatus: true } }),
  ]);
  if (assessment?.status !== "SUBMITTED" || !assessment.result) throw new AppError("NOT_SUBMITTED");

  const { result, weightKg, targetWeightKg } = assessment;
  if (weightKg === null || targetWeightKg === null) throw new AppError("INTERNAL_ERROR");
  const summary = { bmi: Number(result.bmi), deltaKg: targetWeightKg.minus(weightKg).toNumber() };
  if (subscription?.subscriptionStatus !== "ACTIVE") {
    return reportSchema.parse({ access: "free", summary, requiresPayment: true });
  }

  return reportSchema.parse({
    access: "full",
    summary,
    requiresPayment: false,
    dailyKcal: result.dailyKcal,
    targetDate: result.targetDate.toISOString().slice(0, 10),
    curve: result.curve,
  });
}
