"use client";

import type { Ref } from "react";
import { AlertCircle, CheckCircle2, Loader2, Lock, Pencil } from "lucide-react";
import type { InsightNotice } from "../../contracts/insights";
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
  briefNotice?: InsightNotice;
  briefConsent: boolean;
  onBriefConsentChange: (checked: boolean) => void;
};

export function QuizReview({
  answers,
  headingRef,
  onEditStep,
  onSubmit,
  isSubmitting,
  submitError, briefNotice, briefConsent, onBriefConsentChange,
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
          请确认以下信息。
        </p>
      </div>

      <div
        role="note"
        className="flex items-start gap-2.5 rounded-2xl border border-[#D9E6DF] bg-[#F3F8F5] px-4 py-3 text-sm text-[#2A4A42]"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>提交后无法修改。</p>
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

      {briefNotice?.enabled && (
        <div className="space-y-2 border-t border-[#D9E6DF] py-4 text-sm">
          <label className="flex min-h-touch items-center gap-3">
            <input type="checkbox" checked={briefConsent} disabled={isSubmitting}
              onChange={event => onBriefConsentChange(event.target.checked)} />
            同意使用第三方 AI 服务生成免费解读
          </label>
          <details>
            <summary className="cursor-pointer text-primary">了解发送的数据</summary>
            <p>仅发送测评目标（{GOAL_LABELS[briefNotice.payload.goal].label}）、活动频率分组（{({low:"较少",medium:"适中",high:"较多",veryHigh:"频繁"})[briefNotice.payload.activityBand]}）和目标变化幅度（{({none:"无变化",small:"较小",large:"较大"})[briefNotice.payload.changeBand]}）。</p>
            <p>{briefNotice.retentionText}</p>
            <a className="text-primary underline" href={briefNotice.policyUrl} target="_blank" rel="noreferrer">隐私与数据政策</a>
          </details>
        </div>
      )}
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
            <span>{submitError ? "重新提交" : "提交并查看免费报告"}</span>
          )}
        </button>
      </div>
    </div>
  );
}
