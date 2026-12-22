import "server-only";

import type { InsightPayload, Tier } from "../projection";
import { buildBriefPrompt } from "./brief";
import { buildDetailedPrompt } from "./detailed";

export { BRIEF_PROMPT_VERSION } from "./brief";
export { DETAILED_PROMPT_VERSION } from "./detailed";
export const NOTICE_VERSION = "insight-notice-v2";

export function buildInsightPrompt(tier: Tier, payload: InsightPayload) {
  return tier === "brief" ? buildBriefPrompt(payload) : buildDetailedPrompt(payload);
}
