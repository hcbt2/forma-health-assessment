import { createSessionRequestSchema } from "../../../contracts/assessment";
import { requireWriteOrigin } from "../../../server/auth/origin";
import { readJson, withHttp } from "../../../server/http";
import { createOrReuseSession } from "../../../server/services/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withHttp("POST /api/session", async (request) => {
  requireWriteOrigin(request);
  await readJson(request, createSessionRequestSchema);
  return createOrReuseSession(request);
});
