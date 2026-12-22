import { z } from "zod";

export { payRequestSchema } from "./assessment";

export const payResponseSchema = z.strictObject({ subscriptionStatus: z.literal("ACTIVE") });
export type PayResponse = z.infer<typeof payResponseSchema>;
