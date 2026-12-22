import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import fc from "fast-check";
import ts from "typescript";
import { expect, it } from "vitest";
import * as contracts from "../../src/contracts";

const {
  GOLDEN_ACCEPTANCE_SAMPLE, SYNTHETIC_PREFERENCE_SAMPLES, answersSchema, curvePointSchema,
  createSessionRequestSchema, patchAssessmentRequestSchema, payRequestSchema, postInsightsRequestSchema,
  preferencesSchema, reportSchema, submitAssessmentRequestSchema, validateTargetWeight,
} = contracts;

it("marks every server TypeScript file as server-only", () => {
  const directory = join(process.cwd(), "src", "server");
  const sources = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"));
  expect(sources.length).toBeGreaterThan(0);
  for (const entry of sources) {
    const path = join(entry.parentPath, entry.name);
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    expect(source.statements.some((statement) => ts.isImportDeclaration(statement)
      && !statement.importClause && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === "server-only"), path).toBe(true);
  }
});

it("按步骤精确校验值与上下界", () => {
  const cases = [
    { step: 1, valid: ["lose", "maintain", "gain"], invalid: ["reduce", 1] },
    { step: 2, valid: ["male", "female"], invalid: ["other", 1] },
    { step: 3, valid: [19, 78], invalid: [18, 79, 25.5, "25"] },
    { step: 4, valid: [130, 220], invalid: [129, 221, 175.5, "175"] },
    { step: 5, valid: [35, 80.1, 250], invalid: [34.9, 250.1, 80.01, 80.00000000001, "80"] },
    { step: 6, valid: [35, 79.9, 250], invalid: [34.9, 250.1, 79.99, "79.9"] },
    { step: 7, valid: [0, 7], invalid: [-1, 8, 3.5, "3"] },
    { step: 8, valid: [{}, { setting: ["outdoors"] }, { barrier: ["food"] }],
      invalid: [{ setting: ["work"] }, { barrier: null }, { extra: "time" }] },
  ];
  for (const { step, valid, invalid } of cases) {
    for (const value of valid) expect(patchAssessmentRequestSchema.safeParse({ step, value, version: 0 }).success).toBe(true);
    for (const value of [...invalid, null, false, [], NaN, Infinity, undefined]) {
      expect(patchAssessmentRequestSchema.safeParse({ step, value, version: 0 }).success).toBe(false);
    }
  }
  for (const step of [0, 9, "5", 1.5]) {
    expect(patchAssessmentRequestSchema.safeParse({ step, value: 80, version: 0 }).success).toBe(false);
  }
  expect(patchAssessmentRequestSchema.safeParse({ step: 5, value: 80, version: 0, extra: true }).success).toBe(false);
});

it("请求对象拒绝额外键、错误版本和未同意", () => {
  for (const schema of [createSessionRequestSchema, payRequestSchema]) {
    expect(schema.safeParse({}).success).toBe(true);
    for (const invalid of [{ extra: true }, null, [], false]) expect(schema.safeParse(invalid).success).toBe(false);
  }
  for (const version of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, "0", null, false]) {
    expect(submitAssessmentRequestSchema.safeParse({ version }).success).toBe(false);
    expect(patchAssessmentRequestSchema.safeParse({ step: 5, value: 80, version }).success).toBe(false);
  }
  expect(submitAssessmentRequestSchema.safeParse({ version: Number.MAX_SAFE_INTEGER }).success).toBe(true);
  expect(submitAssessmentRequestSchema.safeParse({ version: 0, extra: true }).success).toBe(false);

  const post = { tier: "brief", consent: true, noticeVersion: "1" };
  expect(postInsightsRequestSchema.safeParse(post).success).toBe(true);
  for (const invalid of [{ consent: false }, { tier: "other" }, { noticeVersion: 1 }, { extra: 1 }]) {
    expect(postInsightsRequestSchema.safeParse({ ...post, ...invalid }).success).toBe(false);
  }
});

it("十分之一千克精确区分目标方向和百分之三十边界", () => {
  expect(validateTargetWeight("lose", 80, 56)).toBeNull();
  expect(validateTargetWeight("gain", 80, 104)).toBeNull();
  expect(validateTargetWeight("maintain", 80.1, 80.1)).toBeNull();
  expect(validateTargetWeight("lose", 80, 55.9)).toBe("INVALID_TARGET");
  expect(validateTargetWeight("gain", 80, 104.1)).toBe("INVALID_TARGET");
  expect(validateTargetWeight("lose", 80, 80.1)).toBe("INVALID_TARGET");
  expect(validateTargetWeight("gain", 80, 79.9)).toBe("INVALID_TARGET");
  expect(validateTargetWeight("maintain", 80, 80.1)).toBe("INVALID_TARGET");
  expect(validateTargetWeight("lose", 80, 79.99)).toBe("INVALID_TARGET");
});

it("属性测试覆盖双向目标边界和两位小数拒绝", () => {
  fc.assert(fc.property(fc.integer({ min: 51, max: 192 }), (mass) => {
    const lower = (mass * 7) / 10;
    const upper = (mass * 13) / 10;
    expect(validateTargetWeight("lose", mass, lower)).toBeNull();
    expect(validateTargetWeight("gain", mass, upper)).toBeNull();
    expect(validateTargetWeight("lose", mass, (mass * 7 - 1) / 10)).toBe("INVALID_TARGET");
    expect(validateTargetWeight("gain", mass, (mass * 13 + 1) / 10)).toBe("INVALID_TARGET");
    expect(patchAssessmentRequestSchema.safeParse({ step: 5, value: mass + 0.01, version: 0 }).success).toBe(false);
  }));
});

it("固定样本与三组偏好可用，免费报告拒绝付费字段", () => {
  const { input, baseDate, expected } = GOLDEN_ACCEPTANCE_SAMPLE;
  expect(baseDate).toBe("2026-01-01");
  expect(expected).toEqual({
    bmi: 26.12, ree: 1773.75, dailyKcal: 2395, deltaKg: -15, days: 210,
    targetDate: "2026-07-30", curveLength: 31,
    firstPoint: { date: "2026-01-01", weightKg: 80 },
    secondPoint: { date: "2026-01-08", weightKg: 79.5 },
    lastPoint: { date: "2026-07-30", weightKg: 65 },
  });
  expect(SYNTHETIC_PREFERENCE_SAMPLES).toEqual({
    A: { setting: ["home"], barrier: ["time"] }, B: { setting: ["gym"], barrier: ["time"] }, C: {},
  });
  for (const preferences of Object.values(SYNTHETIC_PREFERENCE_SAMPLES)) {
    expect(preferencesSchema.safeParse(preferences).success).toBe(true);
    expect(answersSchema.safeParse({ ...input, preferences }).success).toBe(true);
  }
  for (const point of [expected.firstPoint, expected.secondPoint, expected.lastPoint]) {
    expect(curvePointSchema.safeParse(point).success).toBe(true);
  }
  expect(validateTargetWeight(input.goal, input.weightKg, input.targetWeightKg)).toBeNull();
  const free = { access: "free", summary: { bmi: expected.bmi, deltaKg: expected.deltaKg }, requiresPayment: true };
  expect(reportSchema.safeParse(free).success).toBe(true);
  expect(reportSchema.safeParse({ ...free, dailyKcal: expected.dailyKcal }).success).toBe(false);
});

it("共享契约在纯 Node 中加载且无服务端依赖", () => {
  const directory = join(process.cwd(), "src", "contracts");
  const sources = readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.[cm]?tsx?$/.test(name));
  expect(sources.length).toBeGreaterThan(0);
  for (const name of sources) {
    expect(readFileSync(join(directory, name), "utf8")).not.toMatch(/@prisma\/client|server-only|src\/server|\.\.\/server/);
  }
  expect(Object.keys(contracts).filter((name) => /prisma|secret|apiKey|Row$|evaluate/i.test(name))).toEqual([]);
});

it("公开进度与解读结构拒绝行字段及越权内容", () => {
  const progress = { status: "DRAFT", version: 1, answers: { goal: "lose" }, nextStep: 2 };
  expect(contracts.progressSchema.safeParse(progress).success).toBe(true);
  expect(contracts.progressSchema.safeParse({ ...progress, answers: { userId: "sample" } }).success).toBe(false);

  const brief = { state: "ready", content: { summary: "可以先记录一项日常习惯。" } };
  const detailed = {
    state: "ready", content: {
      ...brief.content, nutrition: "留意用餐规律", movement: "选择方便的运动场景",
      lifestyle: "留出休息时间", firstWeek: ["记录习惯", "选择场景", "回顾感受"],
    },
  };
  const notice = {
    enabled: true, provider: "示例服务商", policyUrl: "https://example.com/policy",
    noticeVersion: "1", payload: { goal: "lose", activityBand: "medium", changeBand: "large" },
    retentionText: "随演示数据清理", remainingAttempts: 3,
  };
  expect(contracts.insightsResponseSchema.safeParse({
    insights: { access: "full", brief, detailed }, notice,
  }).success).toBe(true);
  expect(contracts.insightsSchema.safeParse({ access: "free", brief, detailed }).success).toBe(false);
  expect(contracts.detailedSchema.safeParse({ ...detailed.content, firstWeek: ["一项"] }).success).toBe(false);
  expect(contracts.briefSchema.safeParse({ summary: " " }).success).toBe(false);
  expect(contracts.insightNoticeSchema.safeParse({
    ...notice, payload: { ...notice.payload, age: 25 },
  }).success).toBe(false);
});
