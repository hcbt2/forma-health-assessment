"use client";

import type { Ref } from "react";
import { AlertCircle, CheckCircle2, Loader2, Lock, Pencil } from "lucide-react";
import type { Answers } from "../../contracts/assessment";
import {
  GOAL_LABELS,
  SEX_LABELS,
  STEP_META,
  formatNumber,
  formatPreferencesSummary,
  type StepNumber,
} from "./quiz-config";

type QuizReviewProps = {
  answers: Partial<Answers>;
  headingRef: Ref<HTMLHeadingElement>;
  onEditStep: (step: StepNumber) => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  submitError: string | null;
};

export function QuizReview({
  answers,
  headingRef,
  onEditStep,
  onSubmit,
  isSubmitting,
  submitError,
}: QuizReviewProps) {
  const rows: Array<{ step: StepNumber; label: string; value: string }> = [
    {
      step: 1,
      label: STEP_META[1].shortLabel,
      value: answers.goal ? GOAL_LABELS[answers.goal].label : "未填写",
    },
    {
      step: 2,
      label: STEP_META[2].shortLabel,
      value: answers.sex ? SEX_LABELS[answers.sex].label : "未填写",
    },
    {
      step: 3,
      label: STEP_META[3].shortLabel,
      value: answers.age !== undefined ? `${answers.age} 岁` : "未填写",
    },
    {
      step: 4,
      label: STEP_META[4].shortLabel,
      value: answers.heightCm !== undefined ? `${answers.heightCm} cm` : "未填写",
    },
    {
      step: 5,
      label: STEP_META[5].shortLabel,
      value: answers.weightKg !== undefined ? `${formatNumber(answers.weightKg)} kg` : "未填写",
    },
    {
      step: 6,
      label: STEP_META[6].shortLabel,
      value:
        answers.targetWeightKg !== undefined
          ? `${formatNumber(answers.targetWeightKg)} kg`
          : "未填写",
    },
    {
      step: 7,
      label: STEP_META[7].shortLabel,
      value:
        answers.workoutsPerWeek !== undefined ? `${answers.workoutsPerWeek} 天/周` : "未填写",
    },
    {
      step: 8,
      label: STEP_META[8].shortLabel,
      value: formatPreferencesSummary(answers.preferences),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-selected px-3 py-1 text-xs font-semibold text-primary">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>全部信息已保存</span>
        </span>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-bold tracking-tight text-ink outline-none"
        >
          核对你的测评信息
        </h1>
        <p className="text-base text-[#4A635C]">
          确认以下填写无误后再提交。如需调整，点击对应右侧的“修改”即可返回更改。
        </p>
      </div>

      <div
        role="note"
        className="flex items-start gap-2.5 rounded-2xl border border-[#D9E6DF] bg-[#F3F8F5] px-4 py-3 text-sm text-[#2A4A42]"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>提交后将锁定答案，无法再修改。你的草稿进度已保存在当前浏览器会话中。</p>
      </div>

      <dl className="divide-y divide-[#E7EFEA] rounded-2xl border border-[#D9E6DF] bg-white">
        {rows.map((row) => (
          <div
            key={row.step}
            className="flex items-center justify-between gap-3 px-4 py-3.5"
          >
            <div className="min-w-0">
              <dt className="text-sm text-[#4A635C]">{row.label}</dt>
              <dd className="mt-0.5 break-words text-base font-semibold text-ink">
                {row.value}
              </dd>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onEditStep(row.step)}
              aria-label={`修改${row.label}`}
              className="inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-xl border border-[#D9E6DF] bg-[#FAFAF7] px-3.5 text-sm font-medium text-primary transition-colors hover:bg-selected disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>修改</span>
            </button>
          </div>
        ))}
      </dl>

      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{submitError}</p>
        </div>
      )}

      <div className="space-y-2 pt-1">
        <button
          type="button"
          disabled={isSubmitting}
          aria-busy={isSubmitting ? "true" : "false"}
          onClick={onSubmit}
          className="primary-action"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>正在提交并生成报告…</span>
            </>
          ) : (
            <span>{submitError ? "重新提交并生成报告" : "确认提交并生成报告"}</span>
          )}
        </button>
        <p className="text-center text-sm text-[#4A635C]">
          提交后将立即生成你的免费健康摘要报告，核心数据将为你固定保存。
        </p>
      </div>
    </div>
  );
}
