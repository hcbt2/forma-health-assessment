import { expect, it, vi } from "vitest";
import { projectInsightPayload } from "../../src/server/ai/projection";
import { validateInsightOutput } from "../../src/server/ai/validate";

vi.mock("server-only", () => ({}));

it("T12/T18 projects only selected fields and includes the exact ten percent boundary", () => {
  const answers = { goal: "lose" as const, weightKg: 70.3, targetWeightKg: 63.3, workoutsPerWeek: 3,
    preferences: { setting: ["home" as const] }, age: 42 };
  const brief = { goal: "lose", activityBand: "medium", changeBand: "small" };
  expect(projectInsightPayload(answers, "brief")).toStrictEqual(brief);
  expect(projectInsightPayload(answers, "detailed")).toStrictEqual({ ...brief, setting: ["home"] });
  expect(projectInsightPayload({ ...answers, weightKg: 70, targetWeightKg: 62.9 }, "brief").changeBand).toBe("large");
});

it.each(["{", '{"summary":" "}', '{"summary":"活动","extra":true}', JSON.stringify({ summary: "动".repeat(101) })])(
  "T12 rejects malformed brief content %s", (raw) => {
    expect(() => validateInsightOutput("brief", raw)).toThrow(expect.objectContaining({ category: "format_error" }));
  },
);

it.each(["走３分钟", "访问 example.cn", "[链接](/path)", "考虑服药", "保证达标", "保证瘦", "一定能成功", "现在购买", "尝试断食"])(
  "T12 rejects unsafe text %s", (summary) => {
    expect(() => validateInsightOutput("brief", JSON.stringify({ summary })))
      .toThrow(expect.objectContaining({ category: "content_rejected" }));
  },
);

it("T12 allows benign Chinese habit phrasing like 保证规律作息 while still blocking result guarantees", () => {
  const safe = { summary: "保证规律作息，给身体留出恢复时间，循序渐进地调整日常饮食与活动。" };
  expect(validateInsightOutput("brief", JSON.stringify(safe))).toStrictEqual(safe);
});
