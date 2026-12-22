import { requireSession } from "../../../server/auth/session";
import { withHttp } from "../../../server/http";
import { getReport } from "../../../server/services/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withHttp("GET /api/report", async (request) => {
  const session = await requireSession(request);
  return { body: await getReport(session.userId) };
});
