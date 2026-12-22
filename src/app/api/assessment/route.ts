import { getBriefNotice } from "../../../server/services/insights";
import { answersSchema, patchAssessmentRequestSchema } from "../../../contracts/assessment";
import { requireWriteOrigin } from "../../../server/auth/origin";
import { requireSession } from "../../../server/auth/session";
import { readJson, withHttp } from "../../../server/http";
import { getAssessmentProgress, saveAssessmentStep } from "../../../server/services/assessment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withBriefNotice(progress: Awaited<ReturnType<typeof getAssessmentProgress>>) {
  const answers = answersSchema.safeParse(progress.answers);
  if (progress.status === "DRAFT" && progress.nextStep === null && answers.success) {
    return { ...progress, briefNotice: getBriefNotice(answers.data) };
  }
  return progress;
}

export const GET = withHttp("GET /api/assessment", async (request) => {
  const session = await requireSession(request);
  return { body: withBriefNotice(await getAssessmentProgress(session.userId)) };
});

export const PATCH = withHttp("PATCH /api/assessment", async (request) => {
  requireWriteOrigin(request);
  const session = await requireSession(request);
  const input = await readJson(request, patchAssessmentRequestSchema);
  return { body: withBriefNotice(await saveAssessmentStep(session.userId, input)) };
});
