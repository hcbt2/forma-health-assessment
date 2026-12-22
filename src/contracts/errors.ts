import { z } from "zod";

export const errors = {
  INVALID_JSON: { status: 400, message: "请求正文不是有效的 JSON" },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "请使用 JSON 格式发送请求" },
  SESSION_INVALID: { status: 401, message: "会话已失效，请从首页重新进入" },
  ORIGIN_DENIED: { status: 403, message: "请求来源不受信任" },
  DEMO_READ_ONLY: { status: 403, message: "演示样本仅供查看" },
  INSIGHT_FORBIDDEN: { status: 403, message: "当前无法生成这项解读，请确认授权和报告权益" },
  PAY_DISABLED: { status: 404, message: "模拟支付暂未开放" },
  STEP_OUT_OF_ORDER: { status: 409, message: "请先完成前面的步骤" },
  INCOMPLETE: { status: 409, message: "请先完成必填问题" },
  NOT_SUBMITTED: { status: 409, message: "请先提交测评" },
  STALE_VERSION: { status: 409, message: "进度已更新，请重新载入" },
  ALREADY_SUBMITTED: { status: 409, message: "测评已提交，请重新载入" },
  NOTICE_OUTDATED: { status: 409, message: "授权说明已更新，请重新确认" },
  INVALID_INPUT: { status: 422, message: "请检查填写内容和格式" },
  INVALID_TARGET: { status: 422, message: "请确认目标体重的方向和变化幅度" },
  QUOTA_EXCEEDED: { status: 429, message: "解读次数已达上限" },
  INTERNAL_ERROR: { status: 500, message: "服务暂时无法处理请求，请稍后重试" },
  AI_FAILED: { status: 502, message: "解读生成失败，请稍后重试" },
  AI_DISABLED: { status: 503, message: "解读服务暂未开放" },
} as const;
export type ErrorCode = keyof typeof errors;
export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.custom<ErrorCode>((code) => typeof code === "string" && Object.hasOwn(errors, code)),
    message: z.string(),
    requestId: z.uuid(),
    field: z.string().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;
