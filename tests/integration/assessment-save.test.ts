import { reviewProgressSchema } from "../../src/contracts/insights";
import { createHash, randomBytes } from "node:crypto";
import { PrismaClient, type Prisma } from "@prisma/client";
import { afterAll, afterEach, expect, it } from "vitest";
import { errorEnvelopeSchema, errors, type ErrorCode } from "../../src/contracts/errors";

const db = new PrismaClient();
const url = new URL("/api/assessment", process.env.TEST_BASE_URL);
const userIds = new Set<string>();

afterEach(async () => {
  if (userIds.size === 0) return;
  await db.user.deleteMany({ where: { id: { in: [...userIds] } } });
  userIds.clear();
});
afterAll(() => db.$disconnect());

async function seed(answers: Prisma.AssessmentCreateWithoutUserInput = {}, isDemo = false) {
  const token = randomBytes(32).toString("base64url");
  const user = await db.user.create({
    data: {
      isDemo,
      assessment: { create: answers },
      sessions: {
        create: {
          tokenHash: createHash("sha256").update(token).digest("hex"),
          expiresAt: new Date(Date.now() + 60_000),
        },
      },
    },
  });
  userIds.add(user.id);
  return {
    cookie: `sessionId=${token}`,
    readRow: () => db.assessment.findUniqueOrThrow({ where: { userId: user.id } }),
  };
}

function patchRaw(cookie: string, body: string, overrides: Record<string, string> = {}) {
  return fetch(url, {
    method: "PATCH",
    headers: { origin: url.origin, "content-type": "application/json", cookie, ...overrides },
    body,
  });
}

function patch(cookie: string, step: number, value: unknown, version: number) {
  return patchRaw(cookie, JSON.stringify({ step, value, version }));
}

async function progress(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-request-id")).toMatch(/^[\da-f-]{36}$/i);
  return reviewProgressSchema.parse(await response.json());
}

async function expectError(response: Response, code: ErrorCode, field?: string) {
  expect(response.status).toBe(errors[code].status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const { error } = errorEnvelopeSchema.parse(await response.json());
  expect(error).toEqual({
    code, message: errors[code].message, requestId: response.headers.get("x-request-id"),
    ...(field === undefined ? {} : { field }),
  });
}

it("saves each step in order and recovers confirmed progress through a fresh GET", async () => {
  const { cookie, readRow } = await seed();
  const values = ["lose", "female", 19, 220, 80.1, 65.1, 0, {}];
  let latest;
  for (const [index, value] of values.entries()) {
    latest = await progress(await patch(cookie, index + 1, value, index));
    expect(latest).toMatchObject({ status: "DRAFT", version: index + 1, nextStep: index === 7 ? null : index + 2 });
    const recovered = await fetch(url, { headers: { cookie }, cache: "no-store" });
    expect(await progress(recovered)).toEqual(latest);
    if (index === 6) expect((await readRow()).preferences).toBeNull();
  }
  expect(latest?.answers).toEqual({
    goal: "lose", sex: "female", age: 19, heightCm: 220, weightKg: 80.1,
    targetWeightKg: 65.1, workoutsPerWeek: 0, preferences: {},
  });
  expect((await readRow()).preferences).toEqual({});
});

const weighIn = { goal: "lose", sex: "female", age: 32, heightCm: 165, weightKg: 80 } as const;
const requiredAnswers = { ...weighIn, targetWeightKg: 65, workoutsPerWeek: 4 };

it("enforces origin, session, and demo restrictions before parsing the body", async () => {
  const { cookie, readRow } = await seed({}, true);
  const before = await readRow();
  await expectError(await patchRaw("", "{", { origin: "https://untrusted.example" }), "ORIGIN_DENIED");
  await expectError(await patchRaw("", "{"), "SESSION_INVALID");
  await expectError(await patchRaw(cookie, "{"), "INVALID_JSON");
  expect(await readRow()).toEqual(before);
});

it("distinguishes malformed JSON from invalid values and preserves the entire row", async () => {
  const { cookie, readRow } = await seed(weighIn);
  const before = await readRow();
  await expectError(await patchRaw(cookie, "{}", { "content-type": "text/plain" }), "UNSUPPORTED_MEDIA_TYPE");
  await expectError(await patchRaw(cookie, '{"step":5,"value":NaN,"version":0}'), "INVALID_JSON");
  await expectError(await patchRaw(cookie, '{"step":5,"value":1e999,"version":0}'), "INVALID_INPUT", "value");
  for (const value of [null, true, [], "80", 80.01, 34.9, 250.1, undefined]) {
    await expectError(await patch(cookie, 5, value, 0), "INVALID_INPUT", "value");
  }
  for (const [body, field] of [
    [{ step: "5", value: 80, version: 0 }, "step"],
    [{ step: 5, value: 80, version: -1 }, "version"],
    [{ step: 5, value: 80, version: "0" }, "version"],
    [{ step: 5, value: 80, version: 0, extra: true }, "body"],
    [{ step: 1, value: "other", version: 0 }, "value"],
  ] as const) {
    await expectError(await patchRaw(cookie, JSON.stringify(body)), "INVALID_INPUT", field);
  }
  expect(await readRow()).toEqual(before);
});

it("rejects invalid target relationships and accepts the exact 30 percent boundary", async () => {
  const { cookie, readRow } = await seed(weighIn);
  const before = await readRow();
  for (const value of [80, 80.1, 55.9]) {
    await expectError(await patch(cookie, 6, value, 0), "INVALID_TARGET", "value");
  }
  expect(await readRow()).toEqual(before);
  const saved = await progress(await patch(cookie, 6, 56, 0));
  expect(saved).toMatchObject({ version: 1, answers: { targetWeightKg: 56 }, nextStep: 7 });
});

it.each([
  { step: 1, invalidatingValue: "gain", repairedTarget: 85 },
  { step: 5, invalidatingValue: 65, repairedTarget: 60.1 },
])("clears the invalidated target when revising step $step and retains subsequent answers", async ({
  step, invalidatingValue, repairedTarget,
}) => {
  const { cookie, readRow } = await seed({ ...requiredAnswers, preferences: { setting: ["home"] } });
  if (step === 5) {
    const kept = await progress(await patch(cookie, 5, 75, 0));
    expect(kept).toMatchObject({ version: 1, nextStep: null, answers: { targetWeightKg: 65 } });
  }
  const version = step === 5 ? 1 : 0;
  const invalidated = await progress(await patch(cookie, step, invalidatingValue, version));
  expect(invalidated).toMatchObject({
    version: version + 1, nextStep: 6, answers: { workoutsPerWeek: 4, preferences: { setting: ["home"] } },
  });
  expect(invalidated.answers).not.toHaveProperty("targetWeightKg");
  expect(await readRow()).toMatchObject({ version: version + 1, targetWeightKg: null, workoutsPerWeek: 4 });
  const repaired = await progress(await patch(cookie, 6, repairedTarget, version + 1));
  expect(repaired).toMatchObject({ version: version + 2, nextStep: null, answers: { targetWeightKg: repairedTarget } });
});

it("requires each unfilled step in order, including preferences after a repaired target", async () => {
  const { cookie, readRow } = await seed();
  await expectError(await patch(cookie, 2, "female", 0), "STEP_OUT_OF_ORDER");
  expect(await readRow()).toMatchObject({ version: 0, sex: null });

  const later = await seed(requiredAnswers);
  const invalidated = await progress(await patch(later.cookie, 1, "maintain", 0));
  expect(invalidated.nextStep).toBe(6);
  await expectError(await patch(later.cookie, 8, {}, 1), "STEP_OUT_OF_ORDER");
  const repaired = await progress(await patch(later.cookie, 6, 80, 1));
  expect(repaired).toMatchObject({ nextStep: 8, answers: { workoutsPerWeek: 4 } });
});

it("handles non-ahead replays and rejects ahead replays or stale edits", async () => {
  const { cookie, readRow } = await seed();
  await progress(await patch(cookie, 1, "lose", 0));
  const current = await progress(await patch(cookie, 2, "female", 1));
  const before = await readRow();
  expect(await progress(await patch(cookie, 1, "lose", 0))).toEqual(current);
  expect(await progress(await patch(cookie, 1, "lose", 2))).toEqual(current);
  await expectError(await patch(cookie, 1, "lose", 3), "STALE_VERSION");
  await expectError(await patch(cookie, 1, "gain", 1), "STALE_VERSION");
  expect(await readRow()).toEqual(before);
});

it("rejects an already submitted assessment ahead of version and replay checks", async () => {
  const { cookie, readRow } = await seed({
    ...requiredAnswers, preferences: {}, version: 9, status: "SUBMITTED", submittedAt: new Date(),
  });
  const before = await readRow();
  await expectError(await patch(cookie, 1, "lose", 0), "ALREADY_SUBMITTED");
  await expectError(await patch(cookie, 1, "gain", 10), "ALREADY_SUBMITTED");
  expect(await readRow()).toEqual(before);
});

it("replaces preferences, compares fields independently of key order, and rejects unknown keys", async () => {
  const { cookie, readRow } = await seed(requiredAnswers);
  const first = await progress(await patch(cookie, 8, { setting: ["home", "gym"], barrier: ["time"] }, 0));
  expect(first).toMatchObject({ version: 1, nextStep: null });
  expect(await progress(await patch(cookie, 8, { barrier: ["time"], setting: ["gym", "home"] }, 0))).toEqual(first);
  const single = await progress(await patch(cookie, 8, { barrier: ["food"] }, 1));
  expect(single.answers.preferences).toEqual({ barrier: ["food"] });
  const cleared = await progress(await patch(cookie, 8, {}, 2));
  expect(cleared).toMatchObject({ version: 3, nextStep: null });
  expect(await progress(await patch(cookie, 8, {}, 2))).toEqual(cleared);
  const before = await readRow();
  expect(before.preferences).toEqual({});
  await expectError(await patch(cookie, 8, { setting: ["park"] }, 3), "INVALID_INPUT", "value.setting.0");
  await expectError(await patch(cookie, 8, { barrier: ["time"], extra: true }, 3), "INVALID_INPUT", "value");
  expect(await readRow()).toEqual(before);
});

it.each([false, true])("serializes concurrent same-version saves (same payload: %s)", async (same) => {
  const { cookie, readRow } = await seed();
  const responses = await Promise.all([
    patchRaw(cookie, '{"step":1,"value":"lose","version":0}', { connection: "close" }),
    patchRaw(cookie, JSON.stringify({ step: 1, value: same ? "lose" : "gain", version: 0 }), { connection: "close" }),
  ]);
  const [success, other] = responses.sort((a, b) => a.status - b.status);
  const saved = await progress(success);
  if (same) {
    expect(await progress(other)).toEqual(saved);
  } else {
    await expectError(other, "STALE_VERSION");
  }
  expect(saved.version).toBe(1);
  expect(await readRow()).toMatchObject({ version: 1, goal: saved.answers.goal });
});
