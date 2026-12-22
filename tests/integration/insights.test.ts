import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { setTimeout as delay } from "node:timers/promises";
import { POST } from "../../src/app/api/report/insights/route";
import { POST as pay } from "../../src/app/pay/route";
import type { Answers } from "../../src/contracts/assessment";
import { errors, type ErrorCode } from "../../src/contracts/errors";
import { GOLDEN_ACCEPTANCE_SAMPLE, SYNTHETIC_PREFERENCE_SAMPLES } from "../../src/contracts/samples";
import * as aiConfig from "../../src/server/ai/config";
import { buildInsightPrompt } from "../../src/server/ai/prompts";
import { FakeProvider, type ProviderInput } from "../../src/server/ai/provider";
import { generateSessionToken, hashSessionToken } from "../../src/server/auth/token";
import { prisma as db } from "../../src/server/db/client";
import { authorizeInsight, generateInsight, getInsights } from "../../src/server/services/insights";
import { registerTestSpanExporter, type ExportedSpan } from "../../src/server/telemetry";

vi.mock("server-only", () => ({}));

const base = new URL(process.env.TEST_BASE_URL!);
const url = new URL("/api/report/insights", base);
const userIds: string[] = [];
const spans: ExportedSpan[] = [];
const config = aiConfig.readAiConfig();
const consent = { tier: "brief", consent: true, noticeVersion: config.noticeVersion } as const;
let unregister: () => void;

beforeEach(() => {
  spans.length = 0;
  unregister = registerTestSpanExporter((span) => { spans.push(span); });
  vi.stubEnv("APP_ORIGIN", base.origin);
});
afterEach(async () => {
  unregister();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await db.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
});
afterAll(() => db.$disconnect());

async function seed(preferences: Answers["preferences"] = {}, options: {
  paid?: boolean; demo?: boolean; draft?: boolean;
} = {}) {
  const token = generateSessionToken();
  const user = await db.user.create({
    data: {
      assessment: { create: { ...GOLDEN_ACCEPTANCE_SAMPLE.input, preferences } },
      subscription: { create: options.paid ? { subscriptionStatus: "ACTIVE", activatedAt: new Date() } : {} },
      sessions: { create: { tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 300_000) } },
    },
    include: { assessment: true },
  });
  userIds.push(user.id);
  const cookie = `sessionId=${token}`;
  if (!options.draft) {
    expect((await fetch(new URL("/api/assessment/submit", base), request("/api/assessment/submit", cookie, { version: 0 }))).status)
      .toBe(200);
  }
  if (options.demo) await db.user.update({ where: { id: user.id }, data: { isDemo: true } });
  const result = await db.assessmentResult.findUnique({ where: { assessmentId: user.assessment!.id } });
  return { id: user.id, cookie, resultId: result?.id ?? "" };
}

function request(path: string, cookie: string, body: unknown, origin = base.origin) {
  return new Request(new URL(path, base), {
    method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
function post(cookie: string, body: unknown = consent, origin?: string) {
  return request(url.pathname, cookie, body, origin);
}
function read(cookie: string, path = url.pathname) {
  return fetch(new URL(path, base), { headers: { cookie } });
}
function row(resultId: string, tier: "BRIEF" | "DETAILED" = "BRIEF") {
  return db.aiInsight.findUnique({ where: { resultId_tier: { resultId, tier } } });
}
async function expectError(response: Response, code: ErrorCode) {
  expect(response.status).toBe(errors[code].status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ error: { code, requestId: response.headers.get("x-request-id") } });
}
function intercept(provider: FakeProvider, dailyLimit = config.dailyLimit) {
  vi.spyOn(aiConfig, "readAiConfig").mockReturnValue({ ...config, provider, dailyLimit });
}

it("T13 enforces consent, ownership, session, origin, submission and entitlement over HTTP", async () => {
  const [free, demo, draft] = await Promise.all([seed(), seed({}, { demo: true, paid: true }), seed({}, { draft: true })]);
  expect(await (await read(demo.cookie)).json()).toMatchObject({ insights: { access: "full" } });
  await expectError(await read(draft.cookie), "NOT_SUBMITTED");
  await expectError(await fetch(post("", consent, "https://untrusted.example")), "ORIGIN_DENIED");
  await expectError(await fetch(post("")), "SESSION_INVALID");
  await expectError(await fetch(post(demo.cookie)), "INSIGHT_FORBIDDEN");
  await expectError(await fetch(post(draft.cookie)), "NOT_SUBMITTED");
  for (const [body, code] of [
    [{ ...consent, consent: false }, "INSIGHT_FORBIDDEN"],
    [{ ...consent, consent: "true" }, "INVALID_INPUT"],
    [{ ...consent, tier: "premium" }, "INVALID_INPUT"],
    [{ ...consent, tier: "detailed" }, "INSIGHT_FORBIDDEN"],
    [{ ...consent, userId: demo.id }, "INVALID_INPUT"],
    [{ ...consent, noticeVersion: "old" }, "NOTICE_OUTDATED"],
  ] as const) await expectError(await fetch(post(free.cookie, body)), code);
  expect((await (await read(free.cookie)).json()).insights).toEqual({ access: "free", brief: { state: "idle" } });
  expect(await row(free.resultId)).toBeNull();
  expect(await row(demo.resultId, "DETAILED")).toBeNull();
  const success = await fetch(post(free.cookie));
  expect(success.status).toBe(200);
  expect(await success.json()).toMatchObject({ insights: { access: "free", brief: { state: "ready" } } });
});

it("T12/T18/T20 sends the displayed whitelist and keeps historical template versions", async () => {
  const calls: ProviderInput[] = [];
  const fake = new FakeProvider(undefined, { onCall: (input) => { calls.push(input); } });
  const injected = { ...config, provider: fake };
  const detailed = { ...consent, tier: "detailed" } as const;
  const movement: string[] = [];
  const updatedPrompt = (...args: Parameters<typeof buildInsightPrompt>) => ({
    ...buildInsightPrompt(...args), promptVersion: "detailed-v4",
  });
  for (const [name, preferences] of Object.entries(SYNTHETIC_PREFERENCE_SAMPLES)) {
    const user = await seed(preferences, { paid: true });
    const authorized = await authorizeInsight(user.id, detailed, injected);
    const before = await getInsights(user.id, injected);
    const created = await generateInsight(authorized, name === "C" ? updatedPrompt : undefined);
    const payload = { goal: "lose", activityBand: "medium", changeBand: "large", ...preferences };
    expect(before.notice.payload).toStrictEqual(payload);
    expect(calls.at(-1)?.payload).toStrictEqual(payload);
    expect(JSON.parse(calls.at(-1)!.userPrompt)).toStrictEqual(payload);
    const { insights } = created.body;
    if (insights.access !== "full" || insights.detailed.state !== "ready") throw new Error("missing detailed output");
    movement.push(insights.detailed.content.movement);
    expect(insights.detailed.content.firstWeek).toHaveLength(3);
    const saved = await row(user.resultId, "DETAILED");
    expect(saved?.promptVersion).toBe(name === "C" ? "detailed-v4" : "detailed-v3");
    const callCount = calls.length;
    expect((await generateInsight(authorized, updatedPrompt)).status).toBe(200);
    expect(calls).toHaveLength(callCount);
    expect(await row(user.resultId, "DETAILED")).toEqual(saved);
  }
  expect(movement[0]).toContain("扶椅起坐");
  expect(movement[1]).toContain("骑车");
  expect(movement[2]).toMatch(/^如果/);
});

it("T14 serializes duplicate claims, exposes an expired lease, and blocks a stale write", async () => {
  const user = await seed();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<{ rawText: string }>();
  let calls = 0;
  const fake = new FakeProvider(undefined, { generate: async () => {
    if (++calls === 1) {
      started.resolve();
      return finish.promise;
    }
    return { rawText: '{"summary":"可以按自己的节奏活动。"}' };
  } });
  intercept(fake);
  const first = POST(post(user.cookie));
  try {
    await Promise.race([started.promise, first.then(async (response) => {
      throw new Error(`Expected an active model call, got ${response.status} ${await response.text()}`);
    })]);
    const initial = await row(user.resultId);
    expect(initial).toMatchObject({ status: "RUNNING", attemptCount: 1 });
    expect(initial!.leaseUntil!.getTime() - initial!.consentedAt.getTime()).toBe(30_000);
    expect((await POST(post(user.cookie))).status).toBe(202);
    expect(calls).toBe(1);
    await db.aiInsight.update({ where: { id: initial!.id }, data: { leaseUntil: new Date(0) } });
    expect((await getInsights(user.id)).insights.brief).toEqual({ state: "failed" });
    expect((await POST(post(user.cookie))).status).toBe(200);
    const winner = await row(user.resultId);
    expect(winner).toMatchObject({ attemptCount: 2, content: { summary: "可以按自己的节奏活动。" } });
    expect(winner?.attemptId).not.toBe(initial?.attemptId);
    finish.resolve({ rawText: '{"summary":"旧请求返回的建议。"}' });
    expect((await first).status).toBe(200);
    expect(await row(user.resultId)).toEqual(winner);
    expect((await POST(post(user.cookie))).status).toBe(200);
    expect(calls).toBe(2);
  } finally {
    finish.resolve({ rawText: '{"summary":"可以散步。"}' });
    await first;
  }
});

it("T14 reuses a stale worker's READY commit queued ahead of a retry claim", async () => {
  const user = await seed();
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<{ rawText: string }>();
  const content = { summary: "Keep a regular walking routine." };
  const called = vi.fn();
  intercept(new FakeProvider(undefined, { onCall: called, generate: () => {
    started.resolve();
    return finish.promise;
  } }));
  const lockKey = `${user.resultId}:BRIEF`;
  const waitForQueued = async (count: number) => {
    for (const deadline = Date.now() + 2_000; Date.now() < deadline;) {
      const [locks] = await db.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_locks
        WHERE locktype = 'advisory' AND objsubid = 1 AND NOT granted
          AND objid::bigint = (hashtext(${lockKey})::bigint & 4294967295::bigint)`;
      if (locks.waiting === count) return;
      await delay(10);
    }
    throw new Error(`Expected ${count} queued insight lock acquisition(s)`);
  };

  const first = POST(post(user.cookie));
  let retry: Promise<Response> | undefined;
  try {
    await Promise.race([started.promise, first.then(({ status }) => {
      throw new Error(`Expected an active model call, got ${status}`);
    })]);
    const initial = await row(user.resultId);
    expect(initial).toMatchObject({ status: "RUNNING", attemptCount: 1 });
    const day = new Date(initial!.consentedAt.toISOString().slice(0, 10));
    const usage = await db.aiDailyUsage.findUniqueOrThrow({ where: { day } });
    await db.aiInsight.update({ where: { id: initial!.id }, data: { leaseUntil: new Date(0) } });

    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtext(${lockKey}))`;
      finish.resolve({ rawText: JSON.stringify(content) });
      await Promise.race([waitForQueued(1), first.then(({ status }) => {
        throw new Error(`Stale worker completed with ${status} while the claim lock was held`);
      })]);
      retry = POST(post(user.cookie));
      await waitForQueued(2);
    });

    expect((await first).status).toBe(200);
    const cached = await retry!;
    expect(cached.status).toBe(200);
    expect(await cached.json()).toMatchObject({
      insights: { brief: { state: "ready", content } }, notice: { remainingAttempts: 2 },
    });
    expect(await row(user.resultId)).toMatchObject({
      status: "READY", content, attemptId: initial!.attemptId, attemptCount: 1, leaseUntil: null,
    });
    expect(await db.aiDailyUsage.findUnique({ where: { day } })).toEqual(usage);
    expect(called).toHaveBeenCalledTimes(1);
  } finally {
    finish.resolve({ rawText: JSON.stringify(content) });
    await Promise.all([first, retry]);
  }
});

it("T14 reserves global quota atomically across users and preserves the losing user's attempts", async () => {
  const users = await Promise.all([seed(), seed()]);
  const day = new Date(new Date().toISOString().slice(0, 10));
  const start = (await db.aiDailyUsage.findUnique({ where: { day } }))?.calls ?? 0;
  const called = vi.fn();
  intercept(new FakeProvider(undefined, { onCall: called }), start + 1);
  const replies = await Promise.all(users.map((user) => POST(post(user.cookie))));
  expect(replies.map(({ status }) => status).sort()).toEqual([200, 429]);
  const loser = users[replies.findIndex(({ status }) => status === 429)];
  await expectError(replies.find(({ status }) => status === 429)!, "QUOTA_EXCEEDED");
  expect(await row(loser.resultId)).toBeNull();
  expect((await getInsights(loser.id)).notice.remainingAttempts).toBe(3);
  expect(await db.aiDailyUsage.findUnique({ where: { day } })).toMatchObject({ calls: start + 1 });
  expect(called).toHaveBeenCalledTimes(1);
});

it("T12/T14/T16/T19 classifies failures, rejects invalid output, and enforces three attempts", async () => {
  const user = await seed();
  for (const fault of ["upstream_timeout", "upstream_rate_limit", "content_rejected"] as const) {
    intercept(new FakeProvider(undefined, { fault }));
    await expectError(await POST(post(user.cookie)), "AI_FAILED");
    expect(await row(user.resultId)).toMatchObject({ status: "FAILED", errorCode: fault, content: null, leaseUntil: null });
    expect(spans).toContainEqual(expect.objectContaining({ attributes: expect.objectContaining({ errorCategory: fault }) }));
  }
  const called = vi.fn();
  intercept(new FakeProvider(undefined, { onCall: called }));
  await expectError(await POST(post(user.cookie)), "QUOTA_EXCEEDED");
  expect(called).not.toHaveBeenCalled();
  expect(await row(user.resultId)).toMatchObject({ attemptCount: 3 });
});

it("T16 leaves report and payment available and supports manual retry", async () => {
  const user = await seed(SYNTHETIC_PREFERENCE_SAMPLES.A);
  vi.spyOn(aiConfig, "readAiConfig").mockReturnValue({ ...config, provider: null });
  await expectError(await POST(post(user.cookie)), "AI_DISABLED");
  expect(await row(user.resultId)).toBeNull();
  intercept(new FakeProvider(undefined, { fault: "format_error" }));
  await expectError(await POST(post(user.cookie)), "AI_FAILED");
  expect(await row(user.resultId)).toMatchObject({ content: null, errorCode: "format_error" });
  expect((await read(user.cookie, "/api/report")).status).toBe(200);
  intercept(new FakeProvider());
  expect((await POST(post(user.cookie))).status).toBe(200);
  expect((await pay(request("/pay", user.cookie, {}))).status).toBe(200);
  expect((await getInsights(user.id)).insights).toMatchObject({
    access: "full", brief: { state: "ready" }, detailed: { state: "idle" },
  });
});

it("T16/T19 classifies a failed READY write and allows a later retry", async () => {
  const user = await seed();
  const provider = new FakeProvider(undefined, { onCall: vi.fn().mockImplementationOnce(() => {
    vi.spyOn(db, "$transaction").mockRejectedValueOnce(new Error("private SQL write details"));
  }) });
  intercept(provider);
  await expectError(await POST(post(user.cookie)), "AI_FAILED");
  expect(await row(user.resultId)).toMatchObject({
    status: "FAILED", errorCode: "persist_error", content: null, leaseUntil: null, attemptCount: 1,
  });
  expect(spans).toContainEqual(expect.objectContaining({
    name: "insight.persist", attributes: expect.objectContaining({ errorCategory: "persist_error" }),
  }));
  expect(JSON.stringify(spans)).not.toContain("private SQL write details");
  expect((await POST(post(user.cookie))).status).toBe(200);
});

it("keeps a free generation in its original tier when payment finishes during the model call", async () => {
  const user = await seed(SYNTHETIC_PREFERENCE_SAMPLES.B);
  const fake = new FakeProvider();
  intercept(new FakeProvider(undefined, { generate: async (input) => {
    expect((await pay(request("/pay", user.cookie, {}))).status).toBe(200);
    return fake.generate(input);
  } }));
  const generated = await POST(post(user.cookie));
  expect(generated.status).toBe(200);
  expect(await generated.json()).toMatchObject({
    insights: { access: "full", brief: { state: "ready" }, detailed: { state: "idle" } },
  });
  expect(await row(user.resultId)).toMatchObject({ status: "READY", attemptCount: 1 });
  expect(await row(user.resultId, "DETAILED")).toBeNull();
  await expectError(await POST(post(user.cookie)), "INSIGHT_FORBIDDEN");
});

it("T19 exports sanitized parent-child spans and tolerates synchronous and async exporter failures", async () => {
  const user = await seed();
  const called = vi.fn();
  intercept(new FakeProvider(undefined, {
    onCall: called,
    generate: async () => ({ rawText: '{"summary":"敏感哨兵正文，可以慢慢散步。"}', inputTokens: 27, outputTokens: 13 }),
  }));
  const undoSync = registerTestSpanExporter(() => { throw new Error("private exporter failure"); });
  const undoAsync = registerTestSpanExporter(async () => { throw new Error("private async exporter failure"); });
  try {
    const denied = await POST(post(user.cookie, { ...consent, consent: false }));
    const query = new URL(url);
    query.searchParams.set("sentinel", "private-query-data");
    const generated = await POST(request(query.pathname + query.search, user.cookie, consent));
    expect(generated.status).toBe(200);
    const cached = await POST(post(user.cookie));
    expect(cached.status).toBe(200);
    expect((await pay(request("/pay", user.cookie, {}))).status).toBe(200);
    expect(called).toHaveBeenCalledTimes(1);
    const group = (response: Response) => spans.filter(({ attributes }) =>
      attributes.requestId === response.headers.get("x-request-id"));
    expect(group(denied).map(({ name }) => name)).toEqual(["auth.check", "POST /api/report/insights"]);
    expect(group(cached).map(({ name }) => name)).toEqual(["auth.check", "insight.claim", "POST /api/report/insights"]);
    const trace = group(generated);
    expect(trace.map(({ name }) => name)).toEqual([
      "auth.check", "insight.claim", "model.generate", "output.validate", "insight.persist", "POST /api/report/insights",
    ]);
    const root = trace.at(-1)!.attributes;
    for (const child of trace.slice(0, -1)) {
      expect(child.attributes).toMatchObject({ traceId: root.traceId, parentSpanId: root.spanId });
    }
    expect(trace[2].attributes).toMatchObject({ inputTokens: 27, outputTokens: 13, promptVersion: "brief-v1" });
    const exported = JSON.stringify(spans);
    for (const sensitive of [user.id, user.cookie, "敏感哨兵正文", "private-query-data", "private exporter failure"]) {
      expect(exported).not.toContain(sensitive);
    }
  } finally {
    undoSync();
    undoAsync();
  }
});
