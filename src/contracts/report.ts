import { z } from "zod";

export const summarySchema = z.strictObject({ bmi: z.number().positive(), deltaKg: z.number() });
export const curvePointSchema = z.strictObject({ date: z.iso.date(), weightKg: z.number() });
export const reportSchema = z.discriminatedUnion("access", [
  z.strictObject({ access: z.literal("free"), summary: summarySchema, requiresPayment: z.literal(true) }),
  z.strictObject({
    access: z.literal("full"), summary: summarySchema, requiresPayment: z.literal(false),
    dailyKcal: z.int().positive(), targetDate: z.iso.date(), curve: z.array(curvePointSchema).min(1),
  }),
]);
export type Summary = z.infer<typeof summarySchema>;
export type Report = z.infer<typeof reportSchema>;
