import "server-only";

import type { InsightPayload } from "../projection";

export const BRIEF_PROMPT_VERSION = "brief-v1";

export const safetyInstructions = "使用简体中文及温和语气，仅给出可选的日常习惯建议。仅输出指定 JSON。禁止数字、推算、疾病诊断、药物、极端饮食、达标承诺、链接和营销。";

export function buildBriefPrompt(payload: InsightPayload) {
  return {
    promptVersion: BRIEF_PROMPT_VERSION,
    systemPrompt: safetyInstructions + '仅返回 {"summary":"摘要"}，摘要最多一百字。不得臆测用户习惯，不提供日期、曲线或行动清单。',
    userPrompt: JSON.stringify(payload),
  };
}
