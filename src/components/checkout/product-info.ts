export const PRODUCT_INFO = {
  name: "Forma 完整健康报告",
  mode: "一次性解锁",
  demoPrice: "¥19.90",
  actualCharge: "¥0.00",
  disclaimer: "仅供演示，不会扣款或自动续费",
} as const;

export const CHECKOUT_UNLOCK_FLASH_KEY = "forma:checkout:unlocked-flash";
export const SESSION_EXPIRED_NOTICE_KEY = "forma:session:expired-notice";

export const IMMEDIATE_UNLOCK_ITEMS = [
  {
    id: "energy",
    title: "每日维持能量估算",
    description: "基于身高、体重、年龄与每周运动天数估算维持当前体重的每日参考摄入量。",
  },
  {
    id: "timeline",
    title: "目标预测日期",
    description: "按每周 0.5 kg 独立线性情景推算达到目标体重的参考时间节点。",
  },
  {
    id: "curve",
    title: "每周预测曲线",
    description: "按周展示体重变化参考轨迹，支持触控、鼠标与键盘逐周查看详情。",
  },
] as const;

export const CONSENT_GATED_AI_ITEMS = [
  {
    id: "ai-detailed",
    title: "AI 详细解读与首周行动",
    description: "解锁后可自主选择是否授权生成，包含饮食、运动、作息建议与 3 件首周小事；不授权不影响查看完整报告。",
  },
] as const;
