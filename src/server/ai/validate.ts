import "server-only";

import { briefSchema, detailedSchema, type Brief, type Detailed } from "../../contracts/insights";
import type { Tier } from "./projection";

export class InsightOutputError extends Error {
  constructor(readonly category: "format_error" | "content_rejected") {
    super(category);
  }
}

const unsafe = /[0-9０-９]|(?:https?|ftp):\/\/|www\.|!?\[[^\]]*\]\s*(?:\(|\[)|[a-z0-9-]+\.(?:com|cn|net|org|io)\b|诊断|确诊|处方|药物|服药|吃药|用药|减肥药|断食|绝食|极低热量|催吐|泻药|治疗|治愈|临床|保证(?:达标|见效|有效|成功|瘦|减重|减轻|降重|下降|增重|实现|完成)|一定能|必定|承诺|肯定瘦|稳瘦|绝对达标|购买|优惠|限时|客服|加微信/i;

export function validateInsightOutput(tier: Tier, raw: string): Brief | Detailed {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new InsightOutputError("format_error");
  }
  const parsed = tier === "brief" ? briefSchema.safeParse(body) : detailedSchema.safeParse(body);
  if (!parsed.success) throw new InsightOutputError("format_error");
  const texts: string[] = Object.values(parsed.data).flat();
  if (texts.some((value) => unsafe.test(value.normalize("NFKC")))) {
    throw new InsightOutputError("content_rejected");
  }
  return parsed.data;
}
