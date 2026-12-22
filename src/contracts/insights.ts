import { z } from "zod";
import { progressSchema, answersSchema, preferencesSchema } from "./assessment";

const text = (max: number) => z.string().min(1).max(max).refine((value) => value.trim().length > 0);
export const briefSchema = z.strictObject({ summary: text(100) });
export const detailedSchema = briefSchema.extend({
  nutrition: text(160),
  movement: text(160),
  lifestyle: text(160),
  firstWeek: z.tuple([text(60), text(60), text(60)]),
});
export function insightSchema<T extends z.ZodType>(content: T) {
  return z.discriminatedUnion("state", [
    z.strictObject({ state: z.enum(["idle", "running", "failed"]) }),
    z.strictObject({ state: z.literal("ready"), content }),
  ]);
}
const brief = insightSchema(briefSchema);
export const insightsSchema = z.discriminatedUnion("access", [
  z.strictObject({ access: z.literal("free"), brief }),
  z.strictObject({ access: z.literal("full"), brief, detailed: insightSchema(detailedSchema) }),
]);

const payload = preferencesSchema.extend({
  goal: answersSchema.shape.goal,
  activityBand: z.enum(["low", "medium", "high", "veryHigh"]),
  changeBand: z.enum(["none", "small", "large"]),
});
export const insightNoticeSchema = z.strictObject({
  enabled: z.boolean(),
  provider: z.string(),
  policyUrl: z.url(),
  noticeVersion: z.string(),
  payload,
  retentionText: z.string(),
  remainingAttempts: z.int().nonnegative(),
});
export const insightsResponseSchema = z.strictObject({
  insights: insightsSchema,
  notice: insightNoticeSchema,
});
export type Brief = z.infer<typeof briefSchema>;
export type Detailed = z.infer<typeof detailedSchema>;
export type Insight<T> = { state: "idle" | "running" | "failed" } | { state: "ready"; content: T };
export type Insights = z.infer<typeof insightsSchema>;
export type InsightNotice = z.infer<typeof insightNoticeSchema>;

export const reviewProgressSchema = progressSchema.extend({ briefNotice: insightNoticeSchema.optional() });
