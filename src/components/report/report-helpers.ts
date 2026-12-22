export type BmiBand = {
  label: string;
  toneClass: string;
  description: string;
};

export function describeBmi(bmi: number): BmiBand {
  if (bmi < 18.5) {
    return {
      label: "偏轻范围",
      toneClass: "bg-[#EEF4F8] text-[#28536B] border-[#CFE0EA]",
      description: "当前体重指数略低于常规参考范围，建议结合日常营养与力量训练综合评估。",
    };
  }
  if (bmi < 24) {
    return {
      label: "常规参考范围",
      toneClass: "bg-selected text-primary border-[#CBE4D8]",
      description: "当前体重指数位于常见成年人参考区间内，保持稳定规律的生活节奏即可。",
    };
  }
  if (bmi < 28) {
    return {
      label: "略高于常规范围",
      toneClass: "bg-amber-50 text-[#6B4700] border-amber-200",
      description: "当前体重指数略高于常规参考范围，适合通过循序渐进的饮食与运动习惯调整。",
    };
  }
  return {
    label: "高于常规范围",
    toneClass: "bg-amber-50 text-[#6B4700] border-amber-200",
    description: "当前体重指数明显高于常规参考范围，建议以温和、可持续的节奏逐步改善。",
  };
}

export function formatBmi(bmi: number): string {
  return bmi.toFixed(2);
}

export function formatDeltaKg(deltaKg: number): {
  signedText: string;
  directionLabel: string;
  detailText: string;
} {
  const abs = Math.abs(deltaKg);
  const absFormatted = Number.isInteger(abs) ? String(abs) : abs.toFixed(1);

  if (deltaKg < 0) {
    return {
      signedText: `-${absFormatted} kg`,
      directionLabel: "减重目标",
      detailText: `距离目标体重还需减少 ${absFormatted} kg`,
    };
  }
  if (deltaKg > 0) {
    return {
      signedText: `+${absFormatted} kg`,
      directionLabel: "增重目标",
      detailText: `距离目标体重还需增加 ${absFormatted} kg`,
    };
  }
  return {
    signedText: "0 kg",
    directionLabel: "维持目标",
    detailText: "当前体重已与目标体重一致，重点在于保持稳定状态",
  };
}
