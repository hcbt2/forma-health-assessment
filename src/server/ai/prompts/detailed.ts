import "server-only";

import type { InsightPayload } from "../projection";
import { safetyInstructions } from "./brief";

export const DETAILED_PROMPT_VERSION = "detailed-v2";

export function buildDetailedPrompt(payload: InsightPayload) {
  return {
    promptVersion: DETAILED_PROMPT_VERSION,
    systemPrompt: safetyInstructions +
      '返回 {"summary":"摘要","nutrition":"饮食","movement":"运动","lifestyle":"生活习惯","firstWeek":["行动","行动","行动"]}。' +
      "摘要最多一百字，饮食、运动与生活习惯各最多一百六十字，首周行动恰好三条，每条最多六十字。" +
      "全文任何字段严禁出现任何阿拉伯数字或全角数字（例如不要写时长数字、组数数字或序号前缀），描述时长与频率请一律改用自然中文词（如简短、适量、数次、几组）。" +
      "若已提供 setting 为 home，给出居家徒手或常见家具即可完成的动作且不依赖健身房器械；若为 gym，给出健身房可执行动作；至少一条行动回应已选 barrier。" +
      "未提供 setting 或 barrier 时使用条件句给出可自由选择的温和通用建议，严禁断言用户缺时间、难以坚持或习惯去健身房。",
    userPrompt: JSON.stringify(payload),
  };
}
