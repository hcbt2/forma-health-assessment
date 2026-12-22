import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { errors, errorEnvelopeSchema, type ErrorCode } from "../../src/contracts/errors";
import { prisma as db } from "../../src/server/db/client";

vi.mock("server-only", () => ({}));

const assessmentUrl = new URL("/api/assessment", process.env.TEST_BASE_URL);
const submitUrl = new URL("/api/assessment/submit", assessmentUrl);
const reportUrl = new URL("/api/report", assessmentUrl);
const userIds = new Set<string>();
const answers = {
  goal: "lose", sex: "male", age: 25, heightCm: 175, weightKg: 80, targetWeightKg: 65, workoutsPerWeek: 3,
} as const;
const free = { access: "free", summary: { bmi: 26.12, deltaKg: -15 }, requiresPayment: true };

afterEach(async () => {
  if (!userIds.size) return;
  await db.user.deleteMany({ where: { id: { in: [...userIds] } } });
  userIds.clear();
});
afterAll(() => db.$disconnect());

async function seed(assessment: Prisma.AssessmentCreateWithoutUserInput = answers, isDemo = false) {
  const token = randomBytes(32).toString("base64url");
  const user = await db.user.create({
    data: {
      isDemo,
      assessment: { create: assessment },
      sessions: {
        create: {
          tokenHash: createHash("sha256").update(token).digest("hex"),
          expiresAt: new Date(Date.now() + 60_000),
        },
      },
    },
    include: { assessment: true },
  });
  userIds.add(user.id);
  const assessmentId = user.assessment!.id;
  return {
    userId: user.id,
    cookie: `sessionId=${token}`,
    assessmentId,
    read: () => db.assessment.findUniqueOrThrow({ where: { id: assessmentId }, include: { result: true } }),
  };
}

function submitRaw(cookie: string, body: string, headers: Record<string, string> = {}) {
  return fetch(submitUrl, {
    method: "POST", body,
    headers: { origin: submitUrl.origin, "content-type": "application/json", cookie, ...headers },
  });
}

function submit(cookie: string, version: number) {
  return submitRaw(cookie, JSON.stringify({ version }));
}

function report(cookie: string) {
  return fetch(reportUrl, { headers: { cookie }, cache: "no-store" });
}

async function expectError(response: Response, code: ErrorCode) {
  expect(response.status).toBe(errors[code].status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(errorEnvelopeSchema.parse(await response.json()).error).toMatchObject({
    code, requestId: response.headers.get("x-request-id"),
  });
}

async function expectRestricted(response: Response, body: object) {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const text = await response.text();
  expect(text).not.toMatch(/"(dailyKcal|targetDate|curve)"\s*:/);
  expect(JSON.parse(text)).toEqual(body);
}

function expectSubmitted(response: Response) {
  return expectRestricted(response, { status: "SUBMITTED", reportUrl: "/report" });
}

it("T05 freezes once across concurrent submissions and replays an old version", async () => {
  const user = await seed({ ...answers, version: 7 });
  const responses = await Promise.all([submit(user.cookie, 7), submit(user.cookie, 7)]);
  for (const response of responses) await expectSubmitted(response);
  const frozen = await user.read();
  expect(frozen).toMatchObject({ status: "SUBMITTED", version: 8, preferences: {}, submittedAt: expect.any(Date) });
  expect(frozen.result?.baseDate.toISOString().slice(0, 10)).toBe(frozen.submittedAt?.toISOString().slice(0, 10));
  expect(frozen.result?.algorithmVersion).toBe("1.0.0");
  expect(await db.assessmentResult.count({ where: { assessmentId: user.assessmentId } })).toBe(1);
  await expectSubmitted(await submit(user.cookie, 7));
  expect(await user.read()).toEqual(frozen);
});

it("T05 freezes the version that wins a save-versus-submit race", async () => {
  const user = await seed();
  const [saved, submitted] = await Promise.all([
    fetch(assessmentUrl, {
      method: "PATCH",
      headers: { cookie: user.cookie, origin: assessmentUrl.origin, "content-type": "application/json" },
      body: JSON.stringify({ step: 5, value: 75, version: 0 }),
    }),
    submit(user.cookie, 0),
  ]);
  const saveWon = saved.status === 200;
  if (saveWon) {
    expect(await saved.json()).toMatchObject({ status: "DRAFT", version: 1, answers: { weightKg: 75 } });
    await expectError(submitted, "STALE_VERSION");
    expect(await user.read()).toMatchObject({ status: "DRAFT", version: 1, result: null });
    await expectSubmitted(await submit(user.cookie, 1));
  } else {
    await expectError(saved, "ALREADY_SUBMITTED");
    await expectSubmitted(submitted);
  }

  const frozen = await user.read();
  expect(frozen.status).toBe("SUBMITTED");
  expect(frozen.version).toBe(saveWon ? 2 : 1);
  expect(Number(frozen.weightKg)).toBe(saveWon ? 75 : 80);
  expect(Number(frozen.result?.bmi)).toBe(saveWon ? 24.49 : 26.12);
  expect(frozen.result?.dailyKcal).toBe(saveWon ? 2327 : 2395);
  expect(frozen.result?.curve).toMatchObject(expect.arrayContaining([
    { date: frozen.result?.baseDate.toISOString().slice(0, 10), weightKg: saveWon ? 75 : 80 },
    { date: frozen.result?.targetDate.toISOString().slice(0, 10), weightKg: 65 },
  ]));
  await expectRestricted(await report(user.cookie), saveWon
    ? { ...free, summary: { bmi: 24.49, deltaKg: -10 } }
    : free);
});

it("T06 rejects incomplete drafts and reports without a frozen result", async () => {
  const user = await seed({ ...answers, workoutsPerWeek: undefined });
  await expectError(await report(user.cookie), "NOT_SUBMITTED");
  await expectError(await submit(user.cookie, 0), "INCOMPLETE");
  expect(await user.read()).toMatchObject({ status: "DRAFT", result: null, version: 0 });
});

it("rejects invalid stored preferences without freezing the draft", async () => {
  const user = await seed({ ...answers, preferences: { setting: ["park"] } });
  await expectError(await submit(user.cookie, 0), "INVALID_INPUT");
  expect(await user.read()).toMatchObject({ status: "DRAFT", result: null, version: 0 });
});

it("T06 rolls back the result insert when PostgreSQL rejects the version increment", async () => {
  const { submitAssessment } = await import("../../src/server/services/assessment");
  const version = 2_147_483_647;
  const user = await seed({ ...answers, version });
  const before = await user.read();
  await expect(submitAssessment(user.userId, { version })).rejects.toThrow(/integer out of range/i);
  expect(await user.read()).toEqual(before);
  expect(await db.assessmentResult.count({ where: { assessmentId: user.assessmentId } })).toBe(0);
});

it("T08 projects free reports and reads current subscription status on every request", async () => {
  const user = await seed();
  await expectSubmitted(await submit(user.cookie, 0));
  await expectRestricted(await report(user.cookie), free);
  await db.subscription.create({ data: { userId: user.userId } });
  await expectRestricted(await report(user.cookie), free);

  await db.subscription.update({
    where: { userId: user.userId }, data: { subscriptionStatus: "ACTIVE", activatedAt: new Date() },
  });
  const frozen = (await user.read()).result!;
  const response = await report(user.cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    access: "full", summary: free.summary, requiresPayment: false, dailyKcal: 2395,
    targetDate: frozen.targetDate.toISOString().slice(0, 10), curve: frozen.curve,
  });
  await db.assessmentResult.update({
    where: { assessmentId: user.assessmentId }, data: { curve: [{ date: "invalid", weightKg: 80 }] },
  });
  await expectError(await report(user.cookie), "INTERNAL_ERROR");
});

it("T18 normalizes skipped preferences and keeps them out of evaluation", async () => {
  const sevenSteps = await seed({ ...answers, version: 7 });
  expect((await sevenSteps.read()).preferences).toBeNull();
  await expectSubmitted(await submit(sevenSteps.cookie, 7));
  const frozen = await sevenSteps.read();
  expect(frozen.preferences).toEqual({});
  const reference = frozen.result!;
  for (const preferences of [{ setting: ["home"] }, { barrier: ["food"] }, { setting: ["gym"], barrier: ["time"] }]) {
    const user = await seed({ ...answers, preferences });
    await expectSubmitted(await submit(user.cookie, 0));
    const row = await user.read();
    expect(row.preferences).toEqual(preferences);
    const result = row.result!;
    const dateOffset = result.baseDate.getTime() - reference.baseDate.getTime();
    expect(result).toMatchObject({
      bmi: reference.bmi,
      dailyKcal: reference.dailyKcal,
      targetDate: new Date(reference.targetDate.getTime() + dateOffset),
      curve: (reference.curve as { date: string; weightKg: number }[]).map(({ date, weightKg }) => ({
        date: new Date(Date.parse(date) + dateOffset).toISOString().slice(0, 10), weightKg,
      })),
    });
  }
});

it("enforces origin, session and demo checks before parsing submit requests", async () => {
  const demo = await seed(answers, true);
  const expired = await seed();
  await db.session.updateMany({ where: { userId: expired.userId }, data: { expiresAt: new Date(0) } });
  await expectError(await submitRaw("", "{", { origin: "https://untrusted.example" }), "ORIGIN_DENIED");
  await expectError(await submitRaw("", "{"), "SESSION_INVALID");
  await expectError(await submitRaw(expired.cookie, "{"), "SESSION_INVALID");
  await expectError(await submitRaw(demo.cookie, "{"), "INVALID_JSON");
  await expectError(await report(expired.cookie), "SESSION_INVALID");
  await expectError(await report(demo.cookie), "NOT_SUBMITTED");
});

it("distinguishes malformed JSON, wrong content type and invalid versions", async () => {
  const user = await seed();
  await expectError(await submitRaw(user.cookie, "{"), "INVALID_JSON");
  await expectError(await submitRaw(user.cookie, "{}", { "content-type": "text/plain" }), "UNSUPPORTED_MEDIA_TYPE");
  for (const body of [{}, { version: -1 }, { version: 0.5 }, { version: "0" }, { version: 0, extra: true }]) {
    await expectError(await submitRaw(user.cookie, JSON.stringify(body)), "INVALID_INPUT");
  }
  await expectError(await submit(user.cookie, 1), "STALE_VERSION");
  expect(await user.read()).toMatchObject({ status: "DRAFT", result: null, version: 0 });
});
