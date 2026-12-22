import { z } from "zod";
import { postInsightsRequestSchema } from "../../../../contracts/assessment";
import { requireWriteOrigin } from "../../../../server/auth/origin";
import { requireNonDemoWrite, requireSession } from "../../../../server/auth/session";
import { AppError, readJson, withHttp } from "../../../../server/http";
import { authorizeInsight, generateInsight, getInsights } from "../../../../server/services/insights";
import { annotateSpan, withSpan } from "../../../../server/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = postInsightsRequestSchema.extend({ consent: z.boolean() });

export const GET = withHttp("GET /api/report/insights", async (request) => {
  const session = await requireSession(request);
  return { body: await getInsights(session.userId) };
});

export const POST = withHttp("POST /api/report/insights", async (request) => {
  const authorized = await withSpan("auth.check", async () => {
    try {
      requireWriteOrigin(request);
      const session = await requireSession(request);
      requireNonDemoWrite(session);
      const input = await readJson(request, requestSchema);
      annotateSpan({ tier: input.tier });
      return await authorizeInsight(session.userId, input);
    } catch (error) {
      annotateSpan({ branch: "rejected", errorCategory: error instanceof AppError ? error.code : "INTERNAL_ERROR" });
      throw error;
    }
  }).catch((error: unknown) => {
    annotateSpan({ branch: "rejected" });
    throw error;
  });
  return generateInsight(authorized);
});
