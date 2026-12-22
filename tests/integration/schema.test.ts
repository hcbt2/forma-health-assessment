import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";

const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
afterAll(() => db.$disconnect());

const check = (query: PromiseLike<unknown>) => expect(query).rejects.toThrow(/PostgresError \{ code: "23514"/);
const unique = (query: PromiseLike<unknown>) => expect(query).rejects.toMatchObject({ code: "P2002" });

it("在空 schema 应用迁移并部署七张业务表", async () => {
  const tables = await db.$queryRaw<{ tablename: string; rowsecurity: boolean }[]>`
    SELECT tablename, rowsecurity FROM pg_tables
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `;
  expect(tables.map(({ tablename }) => tablename)).toEqual([
    "ai_daily_usage", "ai_insights", "assessment_results", "assessments",
    "sessions", "subscriptions", "users",
  ]);
  expect(tables.every(({ rowsecurity }) => rowsecurity)).toBe(true);
  expect(await db.$queryRaw`
    SELECT policyname FROM pg_policies
    WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
  `).toEqual([]);
  expect(await db.$queryRaw`
    SELECT table_name, grantee, privilege_type FROM information_schema.table_privileges
    WHERE table_schema = current_schema() AND table_name <> '_prisma_migrations'
      AND grantee IN ('anon', 'authenticated')
  `).toEqual([]);
});

it("数据库执行写入约束、唯一键和用户删除级联", async () => {
  const user = await db.user.create({ data: {} });
  const userId = user.id;
  const day = new Date("2026-01-01");
  try {
    const session = { userId, tokenHash: randomUUID(), expiresAt: new Date("2026-02-01") };
    await db.session.create({ data: session });
    await unique(db.session.create({ data: session }));

    const assessment = await db.assessment.create({ data: { userId } });
    const where = { id: assessment.id };
    await unique(db.assessment.create({ data: { userId } }));
    const invalidUpdates: Prisma.AssessmentUpdateInput[] = [
      { version: -1 }, { age: 18 }, { age: 79 }, { heightCm: 129 }, { heightCm: 221 },
      { weightKg: 34.9 }, { weightKg: 250.1 }, { targetWeightKg: 34.9 }, { targetWeightKg: 250.1 },
      { workoutsPerWeek: -1 }, { workoutsPerWeek: 8 }, { preferences: Prisma.JsonNull },
      { preferences: [] }, { submittedAt: day }, { status: "SUBMITTED", submittedAt: day },
      { goal: "lose", weightKg: 80, targetWeightKg: 55.9 },
      { goal: "lose", weightKg: 80, targetWeightKg: 81 },
    ];
    for (const data of invalidUpdates) await check(db.assessment.update({ where, data }));
    const answers = {
      goal: "lose", sex: "male", age: 25, heightCm: 175,
      weightKg: 80, targetWeightKg: 56, workoutsPerWeek: 3, preferences: {},
    } as const;
    await check(db.assessment.update({ where, data: { ...answers, status: "SUBMITTED" } }));
    await db.assessment.update({ where, data: { ...answers, status: "SUBMITTED", submittedAt: day } });

    const resultData = {
      assessmentId: assessment.id, bmi: 26.12, dailyKcal: 2395, targetDate: new Date("2026-07-30"),
      curve: [{ date: "2026-01-01", weightKg: 80 }], algorithmVersion: "sample", baseDate: day,
    };
    for (const invalid of [{ bmi: 0 }, { dailyKcal: 0 }, { targetDate: new Date("2025-12-31") }, { curve: [] }, { curve: {} }]) {
      await check(db.assessmentResult.create({ data: { ...resultData, ...invalid } }));
    }
    const result = await db.assessmentResult.create({ data: resultData });
    await unique(db.assessmentResult.create({ data: resultData }));

    await check(db.subscription.create({ data: { userId, subscriptionStatus: "ACTIVE" } }));
    await check(db.subscription.create({ data: { userId, activatedAt: day } }));
    await db.subscription.create({ data: { userId, subscriptionStatus: "ACTIVE", activatedAt: day } });
    await unique(db.subscription.create({ data: { userId } }));

    const insight = {
      resultId: result.id, tier: "BRIEF", provider: "sample", model: "sample",
      promptVersion: "1", noticeVersion: "1", consentedAt: day,
      attemptCount: 1, attemptId: randomUUID(),
    } as const;
    await check(db.aiInsight.create({ data: { ...insight, status: "READY" } }));
    await check(db.aiInsight.create({ data: { ...insight, status: "READY", content: Prisma.JsonNull } }));
    await check(db.aiInsight.create({ data: { ...insight, status: "FAILED", content: {} } }));
    await check(db.aiInsight.create({ data: { ...insight, status: "RUNNING" } }));
    await check(db.aiInsight.create({ data: { ...insight, status: "FAILED", attemptCount: 0 } }));
    const ready = { ...insight, status: "READY", content: { summary: "记录一项可以开始的习惯。" } } as const;
    await db.aiInsight.create({ data: ready });
    await unique(db.aiInsight.create({ data: ready }));
    await db.aiInsight.create({ data: { ...insight, tier: "DETAILED", status: "RUNNING", leaseUntil: day } });

    await check(db.aiDailyUsage.create({ data: { day, calls: -1 } }));
    await db.aiDailyUsage.create({ data: { day } });
    await unique(db.aiDailyUsage.create({ data: { day } }));

    await db.user.delete({ where: { id: userId } });
    expect(await Promise.all([
      db.session.count({ where: { userId } }), db.assessment.count({ where: { userId } }),
      db.assessmentResult.count({ where: { assessmentId: assessment.id } }),
      db.subscription.count({ where: { userId } }), db.aiInsight.count({ where: { resultId: result.id } }),
    ])).toEqual([0, 0, 0, 0, 0]);
    expect(await db.aiDailyUsage.findUniqueOrThrow({ where: { day } })).toMatchObject({ calls: 0 });
  } finally {
    await db.user.deleteMany({ where: { id: userId } });
    await db.aiDailyUsage.deleteMany({ where: { day } });
  }
});
