import { patchAssessmentRequestSchema } from "../../../contracts/assessment";
import { requireWriteOrigin } from "../../../server/auth/origin";
import { requireNonDemoWrite, requireSession } from "../../../server/auth/session";
import { readJson, withHttp } from "../../../server/http";
import { getAssessmentProgress, saveAssessmentStep } from "../../../server/services/assessment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withHttp("GET /api/assessment", async (request) => {
  const session = await requireSession(request);
  return { body: await getAssessmentProgress(session.userId) };
});

export const PATCH = withHttp("PATCH /api/assessment", async (request) => {
  requireWriteOrigin(request);
  const session = await requireSession(request);
  requireNonDemoWrite(session);
  const input = await readJson(request, patchAssessmentRequestSchema);
  return { body: await saveAssessmentStep(session.userId, input) };
});
