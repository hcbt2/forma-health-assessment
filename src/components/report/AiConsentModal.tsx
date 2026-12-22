"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, ExternalLink, ShieldAlert, Sparkles, X } from "lucide-react";
import type { InsightNotice } from "../../contracts/insights";

type AiConsentModalProps = {
  open: boolean;
  tier: "brief" | "detailed";
  notice: InsightNotice;
  submitting: boolean;
  feedbackMessage?: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

const GOAL_LABELS: Record<InsightNotice["payload"]["goal"], string> = {
  lose: "减重 (lose)",
  maintain: "维持 (maintain)",
  gain: "增重 (gain)",
};

const ACTIVITY_LABELS: Record<InsightNotice["payload"]["activityBand"], string> = {
  low: "较低：每周 0–1 天 (low)",
  medium: "中等：每周 2–3 天 (medium)",
  high: "较高：每周 4–5 天 (high)",
  veryHigh: "很高：每周 6–7 天 (veryHigh)",
};

const CHANGE_LABELS: Record<InsightNotice["payload"]["changeBand"], string> = {
  none: "无变化 (none)",
  small: "小幅调整 (small)",
  large: "较大幅度 (large)",
};

const SETTING_LABELS: Record<NonNullable<InsightNotice["payload"]["setting"]>, string> = {
  home: "居家 (home)",
  outdoors: "户外 (outdoors)",
  gym: "健身房 (gym)",
};

const BARRIER_LABELS: Record<NonNullable<InsightNotice["payload"]["barrier"]>, string> = {
  time: "时间不足 (time)",
  consistency: "难以坚持 (consistency)",
  food: "饮食管理困难 (food)",
};

export function AiConsentModal({
  open,
  tier,
  notice,
  submitting,
  feedbackMessage,
  onClose,
  onConfirm,
}: AiConsentModalProps) {
  const [agreed, setAgreed] = useState(false);
  const titleId = useId();
  const descId = useId();
  const checkboxId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const previousScrollYRef = useRef<number>(0);
  const submittingRef = useRef(submitting);
  const onCloseRef = useRef(onClose);

  submittingRef.current = submitting;
  onCloseRef.current = onClose;

  useEffect(() => {
    // When the notice version refreshes (e.g., 409 NOTICE_OUTDATED), require explicit re-confirmation.
    setAgreed(false);
  }, [notice.noticeVersion]);

  useEffect(() => {
    if (!open) {
      setAgreed(false);
      return;
    }

    setAgreed(false);
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousScrollYRef.current = window.scrollY;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;

      const restoreTarget = previousFocusRef.current;
      const savedScrollY = previousScrollYRef.current;
      if (restoreTarget && document.contains(restoreTarget)) {
        restoreTarget.focus({ preventScroll: true });
      }
      if (window.scrollY !== savedScrollY) {
        window.scrollTo({ top: savedScrollY, behavior: "instant" });
      }
    };
  }, [open]);

  if (!open) return null;

  const isDetailed = tier === "detailed";
  const payloadItems: Array<{ key: string; label: string; value: string }> = [
    { key: "goal", label: "健康目标 (goal)", value: GOAL_LABELS[notice.payload.goal] },
    {
      key: "activityBand",
      label: "运动频率分组 (activityBand)",
      value: ACTIVITY_LABELS[notice.payload.activityBand],
    },
    {
      key: "changeBand",
      label: "目标幅度分组 (changeBand)",
      value: CHANGE_LABELS[notice.payload.changeBand],
    },
  ];

  if (notice.payload.setting) {
    payloadItems.push({
      key: "setting",
      label: "运动场景偏好 (setting)",
      value: SETTING_LABELS[notice.payload.setting],
    });
  }

  if (notice.payload.barrier) {
    payloadItems.push({
      key: "barrier",
      label: "主要困难偏好 (barrier)",
      value: BARRIER_LABELS[notice.payload.barrier],
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-testid="ai-consent-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-3 sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="max-h-[90dvh] w-full max-w-[520px] overflow-y-auto rounded-2xl border border-[#D9E6DF] bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>独立授权说明</span>
            </span>
            <h2 id={titleId} className="mt-2 text-xl font-bold text-ink">
              {isDetailed ? "授权生成 AI 详细解读" : "授权生成 AI 摘要"}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="关闭授权弹窗"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#4A635C] hover:bg-[#F2F6F4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p id={descId} className="mt-2 text-sm leading-relaxed text-[#4A635C]">
          {isDetailed
            ? "生成用途：将以下脱敏分组与你主动选择的偏好发送给外部大模型，生成饮食、运动、作息参考建议与首周 3 件小事。"
            : "生成用途：仅将以下脱敏分组信息发送给外部大模型，为你生成一段简短的日常参考摘要。"}
        </p>

        {feedbackMessage && (
          <div
            role="status"
            data-testid="ai-consent-feedback"
            className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2.5 text-sm text-[#5C3D06]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{feedbackMessage}</span>
          </div>
        )}

        {/* Provider & Retention Details */}
        <dl className="mt-4 space-y-2 rounded-xl border border-[#D9E6DF] bg-[#F5F9F7] p-4 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="font-medium text-[#4A635C]">模型服务商</dt>
            <dd data-testid="ai-consent-provider" className="font-semibold text-ink">
              {notice.provider}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="font-medium text-[#4A635C]">数据保存期限</dt>
            <dd data-testid="ai-consent-retention" className="text-right text-ink">
              {notice.retentionText}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="font-medium text-[#4A635C]">服务商数据政策</dt>
            <dd>
              <a
                href={notice.policyUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="ai-consent-policy-link"
                className="inline-flex items-center gap-1 font-medium text-primary underline hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span>查看隐私与数据政策</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </dd>
          </div>
        </dl>

        {/* Exact Outbound Whitelist Payload */}
        <div className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-primary">
            本次将发送的全部字段与值
          </h3>
          <dl
            data-testid="ai-consent-payload"
            className="divide-y divide-[#E7F1EC] rounded-xl border border-[#D9E6DF] bg-white px-3.5 py-1 text-sm"
          >
            {payloadItems.map((item) => (
              <div
                key={item.key}
                data-testid={`ai-consent-payload-${item.key}`}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2.5"
              >
                <dt className="text-[#4A635C]">{item.label}</dt>
                <dd className="font-semibold text-ink">{item.value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-[#4A635C]">
            不会发送你的年龄、性别、身高、体重、精确指标数值、目标日期、会话标识或任何未填写的偏好项。
          </p>
        </div>

        {/* Non-Medical & Fictitious Data Disclaimer */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#E6DFC8] bg-[#FCFBF5] p-3.5 text-xs leading-relaxed text-[#5C5338]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6D1D]" aria-hidden="true" />
          <p>
            重要提示：演示环境请仅使用虚构数据。AI 生成内容可能存在偏差或疏漏，仅供日常参考，不能替代专业医疗诊断或营养指导。本次同意仅对当前报告、当前档位及本次调用有效。
          </p>
        </div>

        {/* Unchecked-by-default Explicit Consent Checkbox */}
        <label
          htmlFor={checkboxId}
          className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-[#D9E6DF] bg-[#FAFAF7] p-3.5 text-sm text-ink"
        >
          <input
            id={checkboxId}
            type="checkbox"
            checked={agreed}
            disabled={submitting}
            onChange={(event) => setAgreed(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#9CB8AD] text-primary focus:ring-2 focus:ring-primary"
          />
          <span className="leading-relaxed">
            我已阅读并了解以上外发字段与提示，同意本次由 {notice.provider} 生成
            {isDetailed ? " AI 详细解读" : " AI 摘要"}。
          </span>
        </label>

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            disabled={!agreed || submitting}
            onClick={onConfirm}
            className="primary-action sm:flex-1"
          >
            {submitting ? "正在提交授权…" : "同意并生成"}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="secondary-action sm:flex-1"
          >
            暂不生成
          </button>
        </div>
      </div>
    </div>
  );
}
