import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, expect, it } from "vitest";
import { errorEnvelopeSchema, type ErrorCode } from "../../src/contracts/errors";
import { progressSchema } from "../../src/contracts/assessment";

const db = new PrismaClient();
const sessionUrl = new URL("/api/session", process.env.TEST_BASE_URL);
const assessmentUrl = new URL("/api/assessment", process.env.TEST_BASE_URL);
const userIds = new Set<string>();

afterEach(async () => {
  if (userIds.size === 0) return;
  await db.user.deleteMany({ where: { id: { in: [...userIds] } } });
  userIds.clear();
});
afterAll(() => db.$disconnect());

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const sessionCookie = (token: string) => `sessionId=${token}`;
const getProgress = (cookie?: string) => fetch(assessmentUrl, { headers: cookie ? { cookie } : {} });

function postSession(cookie?: string, body = "{}", overrides?: Record<string, string | null>) {
  const headers = new Headers({ origin: sessionUrl.origin, "content-type": "application/json" });
  if (cookie !== undefined) headers.set("cookie", cookie);
  for (const [name, value] of Object.entries(overrides ?? {})) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return fetch(sessionUrl, { method: "POST", headers, body });
}

function expectStatus(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const requestId = response.headers.get("x-request-id");
  expect(requestId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  return requestId;
}

async function expectError(response: Response, status: number, code: ErrorCode, field?: string) {
  const requestId = expectStatus(response, status);
  expect(response.headers.has("set-cookie")).toBe(false);
  const { error } = errorEnvelopeSchema.parse(await response.json());
  expect(error).toMatchObject({ code, requestId });
  expect(error.field).toBe(field);
}

async function expectCreated(response: Response) {
  const header = response.headers.get("set-cookie");
  const match = /^sessionId=([\w-]{43}); HttpOnly; SameSite=Lax; Path=\/; Max-Age=604800(?:; Secure)?$/.exec(header ?? "");
  expect(match).not.toBeNull();
  const token = match![1];
  const session = await db.session.findUniqueOrThrow({
    where: { tokenHash: digest(token) },
    include: { user: { include: { assessment: true, subscription: true, sessions: true } } },
  });
  userIds.add(session.userId);
  expectStatus(response, 201);
  expect(await response.json()).toEqual({ status: "DRAFT" });
  return { token, session };
}

async function seedSession(state: "valid" | "expired" | "revoked", isDemo = false) {
  const token = randomBytes(32).toString("base64url");
  const user = await db.user.create({
    data: {
      isDemo, assessment: { create: {} }, subscription: { create: {} },
      sessions: {
        create: {
          tokenHash: digest(token),
          expiresAt: new Date(Date.now() + (state === "expired" ? -60_000 : 60_000)),
          revokedAt: state === "revoked" ? new Date() : null,
        },
      },
    },
  });
  userIds.add(user.id);
  return { token, userId: user.id };
}

it("creates a fresh anonymous session and reads its empty draft", async () => {
  const start = Date.now();
  const { token, session } = await expectCreated(await postSession());
  expect(session.id).not.toBe(token);
  expect(await db.session.findUnique({ where: { tokenHash: token } })).toBeNull();
  expect(session.expiresAt.getTime()).toBeGreaterThanOrEqual(start + 604_800_000);
  expect(session.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 604_800_000);
  expect(session.revokedAt).toBeNull();
  expect(session.user.isDemo).toBe(false);
  expect(session.user.sessions).toHaveLength(1);
  expect(session.user.assessment).toMatchObject({ status: "DRAFT", version: 0, preferences: null });
  expect(session.user.subscription).toMatchObject({ subscriptionStatus: "FREE", activatedAt: null });
  const progress = await getProgress(sessionCookie(token));
  expectStatus(progress, 200);
  expect(progressSchema.parse(await progress.json())).toEqual({
    status: "DRAFT", version: 0, answers: {}, nextStep: 1,
  });
});

it("reuses a valid session without resetting progress, rotating its Cookie, or extending expiry", async () => {
  const { token, session } = await expectCreated(await postSession());
  const cookie = sessionCookie(token);
  const where = { userId: session.userId };
  const draft = await db.assessment.update({ where, data: { goal: "lose", version: 1 } });
  const reused = await postSession(cookie);
  expectStatus(reused, 200);
  expect(reused.headers.has("set-cookie")).toBe(false);
  expect(await reused.json()).toEqual({ status: "DRAFT" });
  expect(await db.assessment.findUniqueOrThrow({ where })).toEqual(draft);
  const draftResponse = await getProgress(cookie);
  expectStatus(draftResponse, 200);
  expect(progressSchema.parse(await draftResponse.json())).toEqual({
    status: "DRAFT", version: 1, answers: { goal: "lose" }, nextStep: 2,
  });

  const answers = {
    goal: "lose", sex: "female", age: 32, heightCm: 165, weightKg: 70.3,
    targetWeightKg: 62.5, workoutsPerWeek: 0, preferences: {},
  } as const;
  const submitted = await db.assessment.update({
    where, data: { ...answers, status: "SUBMITTED", version: 9, submittedAt: new Date() },
  });
  const repeated = await postSession(cookie);
  expectStatus(repeated, 200);
  expect(repeated.headers.has("set-cookie")).toBe(false);
  expect(await repeated.json()).toEqual({ status: "SUBMITTED" });
  expect(await db.assessment.findUniqueOrThrow({ where })).toEqual(submitted);
  expect(await db.session.findMany({ where })).toEqual([expect.objectContaining({
    id: session.id, tokenHash: session.tokenHash, expiresAt: session.expiresAt, revokedAt: null,
  })]);
  expect(await db.subscription.findUniqueOrThrow({ where })).toEqual(session.user.subscription);
  const progress = await getProgress(cookie);
  expectStatus(progress, 200);
  expect(progressSchema.parse(await progress.json())).toEqual({
    status: "SUBMITTED", version: 9, answers, nextStep: null,
  });
});

it("uniformly rejects absent, malformed, and unknown credentials on reads", async () => {
  await expectError(await getProgress(), 401, "SESSION_INVALID");
  for (const token of ["invalid", randomBytes(32).toString("base64url")]) {
    await expectError(await getProgress(sessionCookie(token)), 401, "SESSION_INVALID");
    await expectCreated(await postSession(sessionCookie(token)));
  }
});

it.each(["expired", "revoked"] as const)("rejects a %s Cookie on read and creates an independent session on write", async (state) => {
  const { token, userId } = await seedSession(state);
  const cookie = sessionCookie(token);
  const oldSession = await db.session.findUniqueOrThrow({ where: { tokenHash: digest(token) } });
  await expectError(await getProgress(cookie), 401, "SESSION_INVALID");
  const created = await expectCreated(await postSession(cookie));
  expect(created.session.userId).not.toBe(userId);
  expect(await db.session.findUniqueOrThrow({ where: { id: oldSession.id } })).toEqual(oldSession);
});

it("requires the trusted Origin, JSON and a strict empty body for writes", async () => {
  for (const origin of [null, "null", sessionUrl.origin + "/", "https://untrusted.example"]) {
    await expectError(await postSession(undefined, "{}", { origin }), 403, "ORIGIN_DENIED");
  }
  for (const contentType of [null, "text/plain"]) {
    await expectError(await postSession(undefined, "{}", { "content-type": contentType }), 415, "UNSUPPORTED_MEDIA_TYPE");
  }
  await expectError(await postSession(undefined, "{"), 400, "INVALID_JSON");
  for (const field of ["userId", "status", "subscriptionStatus"]) {
    await expectError(await postSession(undefined, JSON.stringify({ [field]: "forged" })), 422, "INVALID_INPUT", "body");
  }
  await expectCreated(await postSession(undefined, "{}", { "content-type": "application/json; charset=utf-8" }));
});

it("allows a demo session to read but blocks session creation or reuse", async () => {
  const { token, userId } = await seedSession("valid", true);
  const cookie = sessionCookie(token);
  const progress = await getProgress(cookie);
  expectStatus(progress, 200);
  expect(progressSchema.parse(await progress.json())).toEqual({
    status: "DRAFT", version: 0, answers: {}, nextStep: 1,
  });
  await expectError(await postSession(cookie), 403, "DEMO_READ_ONLY");
  expect(await db.session.count({ where: { userId } })).toBe(1);
});

