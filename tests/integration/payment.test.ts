import { afterAll, afterEach, expect, it, vi } from "vitest";
import { seedReadOnlyPaidDemoUser } from "../../prisma/seed";
import { POST } from "../../src/app/pay/route";
import { errors, errorEnvelopeSchema, type ErrorCode } from "../../src/contracts/errors";
import { GOLDEN_ACCEPTANCE_SAMPLE } from "../../src/contracts/samples";
import { generateSessionToken, hashSessionToken } from "../../src/server/auth/token";
import { prisma as db } from "../../src/server/db/client";

vi.mock("server-only", () => ({}));

const payUrl = new URL("/pay", process.env.TEST_BASE_URL);
const userIds = new Set<string>();

afterEach(async () => {
  vi.unstubAllEnvs();
  await db.user.deleteMany({ where: { id: { in: [...userIds] } } });
  userIds.clear();
});
afterAll(() => db.$disconnect());

async function seedUser() {
  const token = generateSessionToken();
  const { id, assessment } = await db.user.create({
    data: {
      assessment: { create: GOLDEN_ACCEPTANCE_SAMPLE.input },
      subscription: { create: {} },
      sessions: { create: { tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 300_000) } },
    },
    include: { assessment: true },
  });
  userIds.add(id);
  return { id, assessmentId: assessment!.id, cookie: `sessionId=${token}` };
}

function write(path: string, cookie: string, body: string, headers: Record<string, string> = {}, method = "POST") {
  return fetch(new URL(path, payUrl), {
    method, body, headers: { origin: payUrl.origin, "content-type": "application/json", cookie, ...headers },
  });
}

function pay(cookie: string, body = "{}", headers?: Record<string, string>) {
  return write("/pay", cookie, body, headers);
}

function read(path: string, cookie: string) {
  return fetch(new URL(path, payUrl), { headers: { cookie } });
}

function subscription(userId: string) {
  return db.subscription.findUniqueOrThrow({ where: { userId } });
}

async function expectError(response: Response, code: ErrorCode) {
  expect(response.status).toBe(errors[code].status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const requestId = response.headers.get("x-request-id");
  expect(requestId).toBeTruthy();
  expect(errorEnvelopeSchema.parse(await response.json()).error).toMatchObject({ code, requestId });
}

async function expectPaid(response: Response) {
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ subscriptionStatus: "ACTIVE" });
}

async function submit(cookie: string) {
  const response = await write("/api/assessment/submit", cookie, '{"version":0}');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "SUBMITTED", reportUrl: "/report" });
}

it("T06 rejects a draft and a submitted assessment with no frozen result", async () => {
  const user = await seedUser();
  await expectError(await pay(user.cookie), "NOT_SUBMITTED");
  expect(await subscription(user.id)).toMatchObject({ subscriptionStatus: "FREE", activatedAt: null });
  await submit(user.cookie);
  await db.assessmentResult.delete({ where: { assessmentId: user.assessmentId } });
  await expectError(await pay(user.cookie), "NOT_SUBMITTED");
  expect(await subscription(user.id)).toMatchObject({ subscriptionStatus: "FREE", activatedAt: null });
});

it("T07/T09 activates once during concurrent first calls and preserves the frozen result and other user's access", async () => {
  const buyer = await seedUser();
  const other = await seedUser();
  await Promise.all([submit(buyer.cookie), submit(other.cookie)]);
  const result = () => db.assessmentResult.findUniqueOrThrow({ where: { assessmentId: buyer.assessmentId } });
  const frozen = await result();
  const otherSubscription = await subscription(other.id);
  expect(otherSubscription.subscriptionStatus).toBe("FREE");

  for (const response of await Promise.all(Array.from({ length: 4 }, () => pay(buyer.cookie)))) {
    await expectPaid(response);
  }
  const activated = await subscription(buyer.id);
  expect(activated).toMatchObject({ subscriptionStatus: "ACTIVE", activatedAt: expect.any(Date) });
  for (let attempt = 0; attempt < 2; attempt++) {
    await expectPaid(await pay(buyer.cookie));
    expect(await subscription(buyer.id)).toEqual(activated);
  }
  expect(await result()).toEqual(frozen);
  expect(await subscription(other.id)).toEqual(otherSubscription);

  const full = await read("/api/report", buyer.cookie);
  expect(full.status).toBe(200);
  expect(await full.json()).toEqual({
    access: "full", requiresPayment: false, summary: { bmi: 26.12, deltaKg: -15 },
    dailyKcal: frozen.dailyKcal, targetDate: frozen.targetDate.toISOString().slice(0, 10), curve: frozen.curve,
  });
  const free = await read("/api/report", other.cookie);
  expect(free.status).toBe(200);
  expect(await free.json()).toEqual({
    access: "free", requiresPayment: true, summary: { bmi: 26.12, deltaKg: -15 },
  });
});

it("T09 handles concurrent activation when the subscription row is absent", async () => {
  const user = await seedUser();
  await submit(user.cookie);
  await db.subscription.delete({ where: { userId: user.id } });
  for (const response of await Promise.all([pay(user.cookie), pay(user.cookie)])) {
    await expectPaid(response);
  }
  const activated = await subscription(user.id);
  expect(activated).toMatchObject({ subscriptionStatus: "ACTIVE", activatedAt: expect.any(Date) });
  await expectPaid(await pay(user.cookie));
  expect(await subscription(user.id)).toEqual(activated);
});

it("T09 checks the disabled switch before origin, authentication and JSON", async () => {
  const user = await seedUser();
  await submit(user.cookie);
  vi.stubEnv("DEMO_PAY_ENABLED", "false");
  vi.stubEnv("APP_ORIGIN", payUrl.origin);
  await expectError(await POST(new Request(payUrl, {
    method: "POST", body: "{}", headers: { origin: payUrl.origin, "content-type": "application/json", cookie: user.cookie },
  })), "PAY_DISABLED");
  await expectError(await POST(new Request(payUrl, { method: "POST", body: "{" })), "PAY_DISABLED");
  expect(await subscription(user.id)).toMatchObject({ subscriptionStatus: "FREE", activatedAt: null });
});

it("T07 enforces origin, valid sessions, JSON media type and a strictly empty object", async () => {
  const user = await seedUser();
  await submit(user.cookie);
  const invalidToken = generateSessionToken();
  await db.session.create({
    data: { userId: user.id, tokenHash: hashSessionToken(invalidToken), expiresAt: new Date(0) },
  });
  await expectError(await pay("", "{", { origin: "https://untrusted.example" }), "ORIGIN_DENIED");
  await expectError(await pay("", "{"), "SESSION_INVALID");
  await expectError(await pay(`sessionId=${invalidToken}`, "{"), "SESSION_INVALID");
  await db.session.update({
    where: { tokenHash: hashSessionToken(invalidToken) },
    data: { expiresAt: new Date(Date.now() + 300_000), revokedAt: new Date() },
  });
  await expectError(await pay(`sessionId=${invalidToken}`, "{"), "SESSION_INVALID");
  await expectError(await pay(user.cookie, "{", { "content-type": "text/plain" }), "UNSUPPORTED_MEDIA_TYPE");
  await expectError(await pay(user.cookie, "{"), "INVALID_JSON");
  for (const key of ["price", "product", "userId", "orderId", "status", "subscriptionStatus", "__proto__"]) {
    await expectError(await pay(user.cookie, JSON.stringify({ [key]: "forged" })), "INVALID_INPUT");
  }
  for (const body of ["null", "[]", "false"]) {
    await expectError(await pay(user.cookie, body), "INVALID_INPUT");
  }
  expect(await subscription(user.id)).toMatchObject({ subscriptionStatus: "FREE", activatedAt: null });
});

it("T07 refreshes the dedicated paid sample and allows only reads with its fresh session", async () => {
  const startedAt = Date.now();
  const initial = await seedReadOnlyPaidDemoUser(db);
  userIds.add(initial.userId);
  const firstSubscription = await subscription(initial.userId);
  const demo = await seedReadOnlyPaidDemoUser(db);
  expect(demo.userId).toBe(initial.userId);
  expect(demo.token).not.toBe(initial.token);
  const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
  expect(demo.expiresAt.getTime()).toBeGreaterThanOrEqual(startedAt + sessionLifetime);
  expect(demo.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + sessionLifetime);
  expect(await subscription(demo.userId)).toEqual(firstSubscription);
  expect(await db.session.findMany({ where: { userId: demo.userId } })).toMatchObject([
    { tokenHash: hashSessionToken(demo.token), expiresAt: demo.expiresAt, revokedAt: null },
  ]);

  const cookie = `sessionId=${demo.token}`;
  await expectError(await read("/api/assessment", `sessionId=${initial.token}`), "SESSION_INVALID");
  const assessment = await read("/api/assessment", cookie);
  expect(assessment.status).toBe(200);
  expect(await assessment.json()).toMatchObject({ status: "SUBMITTED" });

  const { expected, baseDate } = GOLDEN_ACCEPTANCE_SAMPLE;
  const stored = await db.user.findUniqueOrThrow({
    where: { id: demo.userId }, include: { assessment: { include: { result: true } } },
  });
  expect(stored).toMatchObject({
    isDemo: true, assessment: { result: { algorithmVersion: "1.0.0", baseDate: new Date(baseDate) } },
  });
  const report = await read("/api/report", cookie);
  expect(report.status).toBe(200);
  const curve = Array.from({ length: expected.curveLength }, (_, week) => ({
    date: new Date(Date.UTC(2026, 0, 1 + 7 * week)).toISOString().slice(0, 10),
    weightKg: (160 - week) / 2,
  }));
  expect(await report.json()).toEqual({
    access: "full", requiresPayment: false, summary: { bmi: expected.bmi, deltaKg: expected.deltaKg },
    dailyKcal: expected.dailyKcal, targetDate: expected.targetDate, curve,
  });
  await expectError(await write("/api/assessment", cookie, "{", {}, "PATCH"), "DEMO_READ_ONLY");
  await expectError(await write("/api/assessment/submit", cookie, "{"), "DEMO_READ_ONLY");
  await expectError(await pay(cookie, "{"), "DEMO_READ_ONLY");
});
