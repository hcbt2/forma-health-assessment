import { createSessionRequestSchema } from "../../../contracts/assessment";
import { readAiConfig } from "../../../server/ai/config";
import { readJson, withHttp } from "../../../server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withHttp("GET /api/health", () => {
  const { provider } = readAiConfig();
  return { body: { status: "ok", aiEnabled: provider !== null, aiProvider: provider?.name ?? null } };
});

export const POST = withHttp("POST /api/health", async (request) => {
  await readJson(request, createSessionRequestSchema);
  return { body: { status: "ok" } };
});
