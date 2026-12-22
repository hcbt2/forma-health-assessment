import { Prisma } from "@prisma/client";
import { afterEach, expect, it, vi } from "vitest";
import { createSessionRequestSchema } from "../../src/contracts/assessment";
import { requireWriteOrigin } from "../../src/server/auth/origin";
import {
  generateSessionToken, hashSessionToken, isSessionToken, readSessionCookie, serializeSessionCookie,
} from "../../src/server/auth/token";
import { projectProgress } from "../../src/server/domain/progress";
import { readJson, withHttp } from "../../src/server/http";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllEnvs());

const url = "https://forma.example";
const token = "A".repeat(43);

it("generates canonical 32-byte tokens and hashes them using SHA-256", () => {
  const first = generateSessionToken();
  expect(isSessionToken(first)).toBe(true);
  expect(Buffer.from(first, "base64url")).toHaveLength(32);
  expect(generateSessionToken()).not.toBe(first);
  expect(hashSessionToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  for (const invalid of ["", token + "=", token.slice(1), token.slice(1) + "B", token.slice(1) + "+"]) {
    expect(isSessionToken(invalid)).toBe(false);
  }
});

it("reads only an unambiguous, valid sessionId Cookie", () => {
  const read = (cookie?: string) => readSessionCookie(new Request(url, { headers: cookie ? { cookie } : {} }));
  expect(read()).toBeNull();
  expect(read(`other=1; sessionId=${token}; theme=dark`)).toBe(token);
  expect(read(`otherSessionId=${token}`)).toBeNull();
  expect(read(`sessionId=${token}; sessionId=${token}`)).toBeNull();
  expect(read(`sessionId="${token}"`)).toBeNull();
  expect(read("sessionId=%41")).toBeNull();
});

it("serializes a seven-day HttpOnly Cookie and adds Secure in production", () => {
  const cookie = `sessionId=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`;
  vi.stubEnv("NODE_ENV", "development");
  expect(serializeSessionCookie(token)).toBe(cookie);
  vi.stubEnv("NODE_ENV", "production");
  expect(serializeSessionCookie(token)).toBe(`${cookie}; Secure`);
});

it("requires the exact configured Origin and fails closed when unset", () => {
  const guard = (origin?: string) => requireWriteOrigin(new Request(url, { headers: origin ? { origin } : {} }));
  vi.stubEnv("APP_ORIGIN", url);
  expect(() => guard(url)).not.toThrow();
  for (const origin of [undefined, "null", url + "/", "http://forma.example", url + ".invalid"]) {
    expect(() => guard(origin)).toThrow(expect.objectContaining({ code: "ORIGIN_DENIED" }));
  }
  vi.stubEnv("APP_ORIGIN", undefined);
  expect(() => guard(url)).toThrow(expect.objectContaining({ code: "ORIGIN_DENIED" }));
});

it.each(["userId", "status", "subscriptionStatus"])("rejects forged %s as an invalid body", async (field) => {
  const request = new Request(url, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ [field]: "forged" }),
  });
  await expect(readJson(request, createSessionRequestSchema)).rejects.toMatchObject({
    code: "INVALID_INPUT", field: "body",
  });
});

it("preserves custom response headers and the HTTP wrapper's request and cache headers", async () => {
  const response = await withHttp("POST /test", (_, { requestId }) => ({
    body: { ok: true, requestId },
    headers: { "Set-Cookie": serializeSessionCookie(token), "x-request-id": "override", "cache-control": "public" },
  }))(new Request(url));
  expect(response.headers.get("set-cookie")).toBe(serializeSessionCookie(token));
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-request-id")).not.toBe("override");
  expect(await response.json()).toEqual({ ok: true, requestId: response.headers.get("x-request-id") });
});

const blank = {
  status: "DRAFT", version: 0, goal: null, sex: null, age: null, heightCm: null,
  weightKg: null, targetWeightKg: null, workoutsPerWeek: null, preferences: null,
} as const;
const filled = {
  goal: "lose", sex: "female", age: 32, heightCm: 165, weightKg: new Prisma.Decimal("70.3"),
  targetWeightKg: new Prisma.Decimal("62.5"), workoutsPerWeek: 0, preferences: {},
} as const;

it("projects only answered fields and finds the first gap, including step 8", () => {
  expect(projectProgress(blank)).toEqual({ status: "DRAFT", version: 0, answers: {}, nextStep: 1 });
  expect(projectProgress({ ...blank, goal: "lose", workoutsPerWeek: 0 })).toEqual({
    status: "DRAFT", version: 0, answers: { goal: "lose", workoutsPerWeek: 0 }, nextStep: 2,
  });
  const answerFields = Object.keys(filled) as (keyof typeof filled)[];
  for (const [index, field] of answerFields.entries()) {
    expect(projectProgress({ ...blank, ...filled, [field]: null }).nextStep).toBe(index + 1);
  }
});

it("converts Decimal weights and treats empty preferences as a completed step", () => {
  const answers = { ...filled, weightKg: 70.3, targetWeightKg: 62.5 };
  expect(projectProgress({ ...blank, ...filled, version: 8 })).toEqual({
    status: "DRAFT", version: 8, answers, nextStep: null,
  });
  expect(projectProgress({ ...blank, ...filled, status: "SUBMITTED", version: 9 })).toEqual({
    status: "SUBMITTED", version: 9, answers, nextStep: null,
  });
});

