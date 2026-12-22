import "server-only";

import type { InsightPayload } from "../projection";
import { safetyInstructions } from "./brief";

export const DETAILED_PROMPT_VERSION = "detailed-v3";

export function buildDetailedPrompt(payload: InsightPayload) {
  return {
    promptVersion: DETAILED_PROMPT_VERSION,
    systemPrompt: safetyInstructions +
      '返回 {"summary":"摘要","nutrition":"饮食","movement":"运动","lifestyle":"生活习惯","firstWeek":["行动","行动","行动"]}。' +
      "摘要最多一百字，饮食、运动与生活习惯各最多一百六十字，首周行动恰好三条，每条最多六十字。" +
      "全文任何字段严禁出现任何阿拉伯数字或全角数字（例如不要写时长数字、组数数字或序号前缀），描述时长与频率请一律改用自然中文词（如简短、适量、数次、几组）。" +
      "setting 和 barrier 可各含多个偏好。综合它们写一套简短方案，居家、户外或健身房建议互为替代，至少一条行动回应已选困难，不逐项堆叠，不自报模型或服务名。" +
      "未提供 setting 或 barrier 时使用条件句给出可自由选择的温和通用建议，严禁断言用户缺时间、难以坚持或习惯去健身房。",
    userPrompt: JSON.stringify(payload),
  };
}
