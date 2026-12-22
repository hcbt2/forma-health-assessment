import { createHash, randomBytes } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { GOLDEN_ACCEPTANCE_SAMPLE } from "../src/contracts/samples";

const demoUserId = "45edcc9e-8383-4d6a-b39f-6142f93cee05";
const dayMs = 24 * 60 * 60 * 1000;

export async function seedReadOnlyPaidDemoUser(db: PrismaClient) {
  const { input, baseDate, expected } = GOLDEN_ACCEPTANCE_SAMPLE;
  const submittedAt = new Date(baseDate);
  const frozenResult = {
    bmi: expected.bmi,
    dailyKcal: expected.dailyKcal,
    baseDate: submittedAt,
    targetDate: new Date(expected.targetDate),
    algorithmVersion: "1.0.0",
    curve: Array.from({ length: expected.curveLength }, (_, week) => ({
      date: new Date(submittedAt.getTime() + week * 7 * dayMs).toISOString().slice(0, 10),
      weightKg: expected.firstPoint.weightKg - week * 0.5,
    })),
  };
  const assessment = { ...input, status: "SUBMITTED", version: 1, submittedAt, preferences: {} } as const;
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");

  return db.$transaction(async (tx) => {
    await tx.user.createMany({ data: { id: demoUserId, isDemo: true }, skipDuplicates: true });
    // Lock only the dedicated demo user while refreshing the fixture and its session.
    await tx.user.update({ where: { id: demoUserId, isDemo: true }, data: { isDemo: true } });
    await tx.assessment.upsert({
      where: { userId: demoUserId },
      create: { userId: demoUserId, ...assessment, result: { create: frozenResult } },
      update: { ...assessment, result: { upsert: { create: frozenResult, update: frozenResult } } },
    });
    const activatedAt = new Date();
    await tx.subscription.upsert({
      where: { userId: demoUserId },
      create: { userId: demoUserId, subscriptionStatus: "ACTIVE", activatedAt },
      update: {},
    });
    await tx.subscription.updateMany({
      where: { userId: demoUserId, subscriptionStatus: "FREE" },
      data: { subscriptionStatus: "ACTIVE", activatedAt },
    });
    await tx.session.deleteMany({ where: { userId: demoUserId } });
    const expiresAt = new Date(Date.now() + 7 * dayMs);
    await tx.session.create({ data: { userId: demoUserId, tokenHash, expiresAt } });
    return { userId: demoUserId, token, expiresAt };
  });
}

async function main() {
  loadEnvConfig(process.cwd());
  const db = new PrismaClient();
  try {
    const { token, expiresAt } = await seedReadOnlyPaidDemoUser(db);
    console.log(JSON.stringify({ sessionId: token, expiresAt: expiresAt.toISOString() }));
  } finally {
    await db.$disconnect();
  }
}

if (typeof module !== "undefined" && require.main === module) {
  main().catch(() => {
    console.error("Failed to seed the read-only paid demo user.");
    process.exitCode = 1;
  });
}
