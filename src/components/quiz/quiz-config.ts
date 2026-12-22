import {
  stepDefinitions,
  validateTargetWeight,
  type Answers,
  type Progress,
} from "../../contracts/assessment";

export type StepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type QuizView = StepNumber | "review";

export const GOAL_LABELS: Record<Answers["goal"], { label: string; description: string }> = {
  lose: { label: "减重", description: "稳步降低体重，减轻身体负担" },
  maintain: { label: "维持体重", description: "保持当前体重与日常节奏" },
  gain: { label: "增重", description: "循序渐进增加体重与力量" },
};

export const SEX_LABELS: Record<Answers["sex"], { label: string; description: string }> = {
  male: { label: "男性", description: "对应 Mifflin–St Jeor 公式中的男性常数" },
  female: { label: "女性", description: "对应 Mifflin–St Jeor 公式中的女性常数" },
};

export const SETTING_LABELS: Record<NonNullable<Answers["preferences"]["setting"]>, string> = {
  home: "居家",
  outdoors: "户外",
  gym: "健身房",
};

export const BARRIER_LABELS: Record<NonNullable<Answers["preferences"]["barrier"]>, string> = {
  time: "时间不足",
  consistency: "难以坚持",
  food: "饮食管理困难",
};

export const STEP_META: Record<
  StepNumber,
  {
    field: keyof Answers;
    shortLabel: string;
    heading: string;
    helper: string;
    unit?: string;
    placeholder?: string;
  }
> = {
  1: {
    field: "goal",
    shortLabel: "测评目标",
    heading: "你的核心目标是什么？",
    helper: "选择最符合你当下想法的方向，提交前随时可以返回修改。",
  },
  2: {
    field: "sex",
    shortLabel: "生理性别",
    heading: "你的生理性别是？",
    helper: "仅用于静息能量估算公式（Mifflin–St Jeor）的生理常数，不作其他用途。",
  },
  3: {
    field: "age",
    shortLabel: "年龄",
    heading: "你今年几岁？",
    helper: "本演示测评面向 19–78 岁成年人，请填写整数年龄。",
    unit: "岁",
    placeholder: "例如 28",
  },
  4: {
    field: "heightCm",
    shortLabel: "身高",
    heading: "你的身高是多少？",
    helper: "请填写 130–220 之间的整数厘米数。",
    unit: "cm",
    placeholder: "例如 172",
  },
  5: {
    field: "weightKg",
    shortLabel: "当前体重",
    heading: "你目前的体重是多少？",
    helper: "请填写 35–250 kg 之间的数值，最多保留一位小数。",
    unit: "kg",
    placeholder: "例如 70.5",
  },
  6: {
    field: "targetWeightKg",
    shortLabel: "目标体重",
    heading: "你的目标体重是多少？",
    helper: "请填写 35–250 kg 之间的数值，最多保留一位小数。",
    unit: "kg",
    placeholder: "例如 65",
  },
  7: {
    field: "workoutsPerWeek",
    shortLabel: "每周运动天数",
    heading: "你每周大概运动几天？",
    helper: "包含快走、跑步、力量训练或球类等中等以上强度活动（0–7 天整数）。",
    unit: "天/周",
    placeholder: "0 到 7",
  },
  8: {
    field: "preferences",
    shortLabel: "可选偏好",
    heading: "补充两项可选偏好",
    helper:
      "这两项完全可选，可单选、全选或取消，也支持直接跳过。即使不启用 AI 解读，你依然可以提交并查看完整数值测评。",
  },
};

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}

export function getTargetWeightHint(goal: Answers["goal"] | undefined, weightKg: number | undefined): string {
  if (!goal || weightKg === undefined) return STEP_META[6].helper;
  const tenths = Math.round(weightKg * 10);
  if (goal === "maintain") {
    return `已为你预填当前体重 ${formatNumber(weightKg)} kg，请确认后继续。`;
  }
  if (goal === "lose") {
    const minByRatio = Math.ceil(tenths * 0.7) / 10;
    const minAllowed = Math.max(35, minByRatio);
    return `减重目标须低于当前体重 ${formatNumber(weightKg)} kg，且降幅不超过 30%（建议范围 ${formatNumber(minAllowed)}–${formatNumber((tenths - 1) / 10)} kg，最多一位小数）。`;
  }
  const maxByRatio = Math.floor(tenths * 1.3) / 10;
  const maxAllowed = Math.min(250, maxByRatio);
  return `增重目标须高于当前体重 ${formatNumber(weightKg)} kg，且增幅不超过 30%（建议范围 ${formatNumber((tenths + 1) / 10)}–${formatNumber(maxAllowed)} kg，最多一位小数）。`;
}

export function parseStrictInteger(
  raw: string,
  min: number,
  max: number,
  label: string,
  unit: string,
): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: `请填写${label}。` };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: `${label}请填写 ${min}–${max} ${unit} 之间的整数。` };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return { ok: false, message: `${label}需在 ${min}–${max} ${unit} 之间。` };
  }
  return { ok: true, value: parsed };
}

export function parseStrictWeight(
  raw: string,
  label: string,
): { ok: true; value: number } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: `请填写${label}。` };
  }
  if (!/^\d+(?:\.\d)?$/.test(trimmed)) {
    return { ok: false, message: `${label}请填写 35–250 kg 之间的数字，最多保留一位小数。` };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 35 || parsed > 250) {
    return { ok: false, message: `${label}需在 35–250 kg 之间。` };
  }
  return { ok: true, value: Math.round(parsed * 10) / 10 };
}

export function validateStep6Client(
  raw: string,
  goal: Answers["goal"] | undefined,
  weightKg: number | undefined,
): { ok: true; value: number } | { ok: false; message: string } {
  const parsed = parseStrictWeight(raw, "目标体重");
  if (!parsed.ok) return parsed;
  if (goal && weightKg !== undefined) {
    const targetError = validateTargetWeight(goal, weightKg, parsed.value);
    if (targetError === "INVALID_TARGET") {
      if (goal === "maintain") {
        return {
          ok: false,
          message: `选择“维持体重”时，目标体重须与当前体重 ${formatNumber(weightKg)} kg 相同。`,
        };
      }
      if (goal === "lose") {
        return {
          ok: false,
          message: `减重目标须低于当前体重 ${formatNumber(weightKg)} kg，且降幅不超过 30%。`,
        };
      }
      return {
        ok: false,
        message: `增重目标须高于当前体重 ${formatNumber(weightKg)} kg，且增幅不超过 30%。`,
      };
    }
  }
  return parsed;
}

export function normalizePreferences(prefs: Answers["preferences"]): Answers["preferences"] {
  const normalized: Answers["preferences"] = {};
  if (prefs.setting) normalized.setting = prefs.setting;
  if (prefs.barrier) normalized.barrier = prefs.barrier;
  return normalized;
}

export function stepValuesEqual(
  step: StepNumber,
  a: unknown,
  b: unknown,
): boolean {
  if (a === undefined || b === undefined) return false;
  if (step === 5 || step === 6) {
    return typeof a === "number" && typeof b === "number" && Math.round(a * 10) === Math.round(b * 10);
  }
  if (step === 8) {
    if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
    const pa = a as Answers["preferences"];
    const pb = b as Answers["preferences"];
    return (pa.setting ?? undefined) === (pb.setting ?? undefined)
      && (pa.barrier ?? undefined) === (pb.barrier ?? undefined);
  }
  return a === b;
}

export function getStepField(step: StepNumber): keyof Answers {
  return stepDefinitions[step - 1].field;
}

export function formatPreferencesSummary(prefs: Answers["preferences"] | undefined): string {
  if (!prefs) return "未填写";
  const parts: string[] = [];
  if (prefs.setting) parts.push(`场景：${SETTING_LABELS[prefs.setting]}`);
  if (prefs.barrier) parts.push(`困难：${BARRIER_LABELS[prefs.barrier]}`);
  return parts.length > 0 ? parts.join(" · ") : "已跳过";
}

export function deriveInitialView(progress: Progress): QuizView {
  if (progress.nextStep === null) return "review";
  return progress.nextStep as StepNumber;
}
