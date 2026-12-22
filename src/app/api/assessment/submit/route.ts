import { submitAssessmentRequestSchema } from "../../../../contracts/assessment";
import { requireWriteOrigin } from "../../../../server/auth/origin";
import { requireNonDemoWrite, requireSession } from "../../../../server/auth/session";
import { readJson, withHttp } from "../../../../server/http";
import { submitAssessment } from "../../../../server/services/assessment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withHttp("POST /api/assessment/submit", async (request) => {
  requireWriteOrigin(request);
  const session = await requireSession(request);
  requireNonDemoWrite(session);
  const input = await readJson(request, submitAssessmentRequestSchema);
  return { body: await submitAssessment(session.userId, input) };
});
