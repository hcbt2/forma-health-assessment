import { payRequestSchema } from "../../contracts/payment";
import { requireWriteOrigin } from "../../server/auth/origin";
import { requireNonDemoWrite, requireSession } from "../../server/auth/session";
import { AppError, readJson, withHttp } from "../../server/http";
import { activateDemoSubscription } from "../../server/services/payment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withHttp("POST /pay", async (request) => {
  if (process.env.DEMO_PAY_ENABLED !== "true") throw new AppError("PAY_DISABLED");
  requireWriteOrigin(request);
  const session = await requireSession(request);
  requireNonDemoWrite(session);
  await readJson(request, payRequestSchema);
  return { body: await activateDemoSubscription(session.userId) };
});
