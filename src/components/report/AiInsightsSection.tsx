"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ClipboardList,
  Loader2,
  RefreshCw,
  Sparkles,
  Utensils,
  Activity,
  Moon,
} from "lucide-react";
import type { ErrorEnvelope } from "../../contracts/errors";
import {
  insightsResponseSchema,
  type Brief,
  type Detailed,
  type InsightNotice,
  type Insights,
} from "../../contracts/insights";
import { AiConsentModal } from "./AiConsentModal";

type AiInsightsSectionProps = {
  reportAccess: "free" | "full";
  syncToken?: number;
};

type LoadedState =
  | { kind: "loading" }
  | { kind: "loaded"; insights: Insights; notice: InsightNotice }
  | { kind: "error"; message: string };

const POLL_INTERVAL_MS = 2000;
const POLL_MAX_MS = 30_000;
const MISMATCH_RETRY_MAX = 2;
const MISMATCH_RETRY_DELAY_MS = 300;

const GENERIC_FIRST_WEEK_HABITS = [
  {
    id: "weigh-in",
    title: "固定时段记录体重",
    detail: "每周选定 2–3 天在早晨空腹后记录体重，关注周均趋势而非单日波动。",
  },
  {
    id: "meal-log",
    title: "简短记录三餐与饮水",
    detail: "用手机备忘录记下大致餐食结构与饮水情况，先建立觉察再逐步调整。",
  },
  {
    id: "activity-check",
    title: "标注每周活动完成日",
    detail: "在日历上勾选实际完成散步或训练的日期，观察自己的真实节奏与阻碍。",
  },
] as const;

export function AiInsightsSection({ reportAccess, syncToken = 0 }: AiInsightsSectionProps) {
  const [loadState, setLoadState] = useState<LoadedState>({ kind: "loading" });
  const [modalOpen, setModalOpen] = useState(false);
  const [consentTier, setConsentTier] = useState<"brief" | "detailed" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [pollTimedOut, setPollTimedOut] = useState(false);

  const mountedRef = useRef(true);
  const latestAccessRef = useRef(reportAccess);
  const fetchSeqRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const mismatchRetryTimerRef = useRef<number | null>(null);
  const pollDeadlineRef = useRef<number>(0);

  latestAccessRef.current = reportAccess;

  const clearMismatchRetry = useCallback(() => {
    if (mismatchRetryTimerRef.current !== null) {
      window.clearTimeout(mismatchRetryTimerRef.current);
      mismatchRetryTimerRef.current = null;
    }
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (mountedRef.current) {
      setIsPolling(false);
    }
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setConsentTier(null);
  }, []);

  const fetchInsights = useCallback(
    async (options?: { silent?: boolean; mismatchRetry?: number }) => {
      clearMismatchRetry();
      const seq = ++fetchSeqRef.current;
      if (!options?.silent) {
        setLoadState((prev) => (prev.kind === "loaded" ? prev : { kind: "loading" }));
      }

      try {
        const response = await fetch("/api/report/insights", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });

        const payload = await response.json().catch(() => null);
        if (!mountedRef.current || seq !== fetchSeqRef.current) return null;

        if (!response.ok) {
          if (!options?.silent) {
            setLoadState({
              kind: "error",
              message: "当前未能读取 AI 解读状态，你可以稍后刷新或继续查看上方完整数值报告。",
            });
          }
          return null;
        }

        const parsed = insightsResponseSchema.safeParse(payload);
        if (!parsed.success) {
          if (!options?.silent) {
            setLoadState({
              kind: "error",
              message: "解读数据格式异常，已切换为通用说明展示。",
            });
          }
          return null;
        }

        // Discard stale free response if the report has already unlocked to full,
        // with a bounded retry count so it can never spin in an unbounded loop.
        if (latestAccessRef.current === "full" && parsed.data.insights.access === "free") {
          const retryCount = options?.mismatchRetry ?? 0;
          if (retryCount < MISMATCH_RETRY_MAX) {
            mismatchRetryTimerRef.current = window.setTimeout(() => {
              mismatchRetryTimerRef.current = null;
              if (!mountedRef.current) return;
              void fetchInsights({ silent: true, mismatchRetry: retryCount + 1 });
            }, MISMATCH_RETRY_DELAY_MS);
            return null;
          }
          setLoadState((prev) =>
            prev.kind === "loaded"
              ? prev
              : {
                  kind: "error",
                  message: "AI 解读权益状态同步稍有延迟，你可以稍后刷新或继续查看上方完整数值报告。",
                },
          );
          return null;
        }

        setLoadState({
          kind: "loaded",
          insights: parsed.data.insights,
          notice: parsed.data.notice,
        });

        const activeInsight =
          parsed.data.insights.access === "full"
            ? parsed.data.insights.detailed
            : parsed.data.insights.brief;

        if (activeInsight.state === "ready" || activeInsight.state === "failed") {
          stopPolling();
          setPollTimedOut(false);
        }

        return parsed.data;
      } catch {
        if (!mountedRef.current || seq !== fetchSeqRef.current) return null;
        if (!options?.silent) {
          setLoadState({
            kind: "error",
            message: "网络连接异常，未能读取 AI 解读状态，不影响上方报告查看。",
          });
        }
        return null;
      }
    },
    [clearMismatchRetry, stopPolling],
  );

  const startPolling = useCallback(() => {
    stopPolling();
    setPollTimedOut(false);
    setIsPolling(true);
    pollDeadlineRef.current = Date.now() + POLL_MAX_MS;

    const tick = async () => {
      if (!mountedRef.current) return;
      if (Date.now() >= pollDeadlineRef.current) {
        stopPolling();
        setPollTimedOut(true);
        return;
      }

      const data = await fetchInsights({ silent: true });
      if (!mountedRef.current) return;

      if (data) {
        const active =
          data.insights.access === "full" ? data.insights.detailed : data.insights.brief;
        if (active.state !== "running") {
          stopPolling();
          return;
        }
      }

      if (Date.now() + POLL_INTERVAL_MS >= pollDeadlineRef.current) {
        stopPolling();
        setPollTimedOut(true);
        return;
      }

      pollTimerRef.current = window.setTimeout(() => {
        void tick();
      }, POLL_INTERVAL_MS);
    };

    pollTimerRef.current = window.setTimeout(() => {
      void tick();
    }, POLL_INTERVAL_MS);
  }, [fetchInsights, stopPolling]);

  useEffect(() => {
    mountedRef.current = true;
    setFeedbackMessage(null);
    setModalOpen(false);
    setConsentTier(null);
    setLoadState({ kind: "loading" });
    clearMismatchRetry();
    stopPolling();

    void fetchInsights().then((data) => {
      if (!mountedRef.current || !data) return;
      const active =
        data.insights.access === "full" ? data.insights.detailed : data.insights.brief;
      if (active.state === "running") {
        startPolling();
      }
    });

    return () => {
      mountedRef.current = false;
      clearMismatchRetry();
      stopPolling();
    };
  }, [reportAccess, syncToken, clearMismatchRetry, fetchInsights, startPolling, stopPolling]);

  const openConsentModal = useCallback(() => {
    if (loadState.kind !== "loaded") return;
    const snapshotTier: "brief" | "detailed" =
      loadState.insights.access === "full" ? "detailed" : "brief";
    const expectedAccess = snapshotTier === "detailed" ? "full" : "free";
    if (latestAccessRef.current !== expectedAccess) {
      setFeedbackMessage("报告权益状态已更新，正在为你重新核对授权内容…");
      void fetchInsights();
      return;
    }
    setFeedbackMessage(null);
    setConsentTier(snapshotTier);
    setModalOpen(true);
  }, [fetchInsights, loadState]);

  const handleConfirmGenerate = useCallback(async () => {
    if (loadState.kind !== "loaded" || submitting || !consentTier) return;
    const expectedAccess = consentTier === "detailed" ? "full" : "free";
    if (
      loadState.insights.access !== expectedAccess ||
      latestAccessRef.current !== expectedAccess
    ) {
      closeModal();
      setFeedbackMessage("报告权益状态已更新，已为你重新核对授权内容，请重新确认。");
      void fetchInsights();
      return;
    }

    const targetTier: "brief" | "detailed" = consentTier;
    const noticeVersion = loadState.notice.noticeVersion;

    setSubmitting(true);
    setFeedbackMessage(null);
    setPollTimedOut(false);

    try {
      const response = await fetch("/api/report/insights", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier: targetTier,
          consent: true,
          noticeVersion,
        }),
      });

      const payload = await response.json().catch(() => null);
      if (!mountedRef.current) return;

      // If report access upgraded while a free POST was in flight, discard stale free response and re-fetch.
      if (latestAccessRef.current === "full" && targetTier === "brief") {
        closeModal();
        setSubmitting(false);
        void fetchInsights();
        return;
      }

      if (response.status === 200 || response.status === 202) {
        const parsed = insightsResponseSchema.safeParse(payload);
        closeModal();
        setSubmitting(false);

        if (parsed.success) {
          if (latestAccessRef.current === "full" && parsed.data.insights.access === "free") {
            void fetchInsights();
            return;
          }
          setLoadState({
            kind: "loaded",
            insights: parsed.data.insights,
            notice: parsed.data.notice,
          });
          const active =
            parsed.data.insights.access === "full"
              ? parsed.data.insights.detailed
              : parsed.data.insights.brief;
          if (response.status === 202 || active.state === "running") {
            startPolling();
          } else {
            stopPolling();
          }
          return;
        }

        // Unknown response shape after 200/202 -> reconcile via polling.
        startPolling();
        return;
      }

      const envelope = payload as ErrorEnvelope | null;
      const code = envelope?.error?.code;

      if (code === "NOTICE_OUTDATED") {
        setSubmitting(false);
        setFeedbackMessage("授权说明已更新，已为你刷新最新外发内容，请重新确认。");
        await fetchInsights({ silent: true });
        return;
      }

      closeModal();
      setSubmitting(false);

      if (code === "AI_DISABLED") {
        setFeedbackMessage("AI 解读服务当前暂未开放，以下为你展示通用说明。");
      } else if (code === "QUOTA_EXCEEDED") {
        setFeedbackMessage("当前解读次数已达上限，以下为你展示通用说明。");
      } else if (code === "DEMO_READ_ONLY") {
        setFeedbackMessage("当前为只读演示样本，不支持发起新的 AI 生成。");
      } else if (code === "AI_FAILED") {
        setFeedbackMessage("AI 解读生成未成功，已为你展示通用说明，核心报告与解锁功能不受影响。");
      } else {
        setFeedbackMessage(
          envelope?.error?.message ?? "AI 解读暂时不可用，已为你展示通用说明。",
        );
      }

      // Refresh latest server state so failed/remainingAttempts stay accurate.
      void fetchInsights({ silent: true });
    } catch {
      if (!mountedRef.current) return;
      closeModal();
      setSubmitting(false);
      // Unknown POST outcome: reconcile via GET polling without auto-reposting.
      setFeedbackMessage("请求响应中断，正在自动核对解读状态…");
      startPolling();
    }
  }, [closeModal, consentTier, fetchInsights, loadState, startPolling, stopPolling, submitting]);

  const activeTier: "brief" | "detailed" = reportAccess === "full" ? "detailed" : "brief";
  const isFull = reportAccess === "full";

  const renderGenericFallback = (reasonText?: string, showRetry?: boolean) => (
    <div
      data-testid="ai-fallback-section"
      className="space-y-4 rounded-2xl border border-[#D9E6DF] bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold text-ink">通用说明与基础记录建议</h2>
        </div>
        <span
          data-testid="generic-fallback-badge"
          className="rounded-full bg-[#F2F6F4] px-2.5 py-0.5 text-xs font-semibold text-[#4A635C]"
        >
          通用说明
        </span>
      </div>

      {reasonText && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[#E6DFC8] bg-[#FCFBF5] px-3.5 py-2.5 text-sm text-[#5C5338]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8A6D1D]" aria-hidden="true" />
          <span>{reasonText}</span>
        </div>
      )}

      <p className="text-sm leading-relaxed text-[#4A635C]">
        以上报告中的 BMI、目标差值、参考维持能量与线性预测日期均由服务端公式独立计算得出，不依赖 AI 服务。以下为未启用或未生成 AI 解读时的通用记录习惯参考，不构成个性化建议：
      </p>

      <ol className="space-y-3">
        {GENERIC_FIRST_WEEK_HABITS.map((habit, index) => (
          <li
            key={habit.id}
            className="flex items-start gap-3 rounded-xl bg-[#FAFAF7] p-4"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-selected text-xs font-bold text-primary">
              {index + 1}
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-ink">{habit.title}</p>
              <p className="text-sm leading-relaxed text-[#4A635C]">{habit.detail}</p>
            </div>
          </li>
        ))}
      </ol>

      {showRetry && (
        <div className="pt-1">
          <button
            type="button"
            onClick={openConsentModal}
            className="secondary-action sm:w-auto"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>重新授权并重试</span>
          </button>
        </div>
      )}
    </div>
  );

  const renderBriefReady = (content: Brief, subtitle?: string) => (
    <article
      data-testid="ai-brief-card"
      className="rounded-2xl border border-[#CBE4D8] bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold text-ink">AI 健康测评摘要</h2>
        </div>
        <span
          data-testid="ai-generated-badge"
          className="rounded-full bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary"
        >
          AI 生成
        </span>
      </div>
      {subtitle && <p className="mt-1.5 text-xs text-[#4A635C]">{subtitle}</p>}
      <p
        data-testid="ai-brief-summary"
        className="mt-3 text-base leading-relaxed text-ink"
      >
        {content.summary}
      </p>
      <p className="mt-3 text-xs text-[#4A635C]">
        以上内容由 AI 生成，仅供日常参考，不代替专业医疗或营养建议。
      </p>
    </article>
  );

  const renderDetailedReady = (content: Detailed) => (
    <section
      data-testid="ai-detailed-card"
      aria-label="AI 详细解读与首周行动"
      className="space-y-4 rounded-2xl border border-[#CBE4D8] bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold text-ink">AI 详细解读与首周行动</h2>
        </div>
        <span
          data-testid="ai-generated-badge"
          className="rounded-full bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary"
        >
          AI 生成
        </span>
      </div>

      <p
        data-testid="ai-detailed-summary"
        className="rounded-xl bg-[#F5F9F7] p-4 text-base leading-relaxed text-ink"
      >
        {content.summary}
      </p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-[#E7F1EC] bg-[#FAFAF7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Utensils className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3>饮食节奏</h3>
          </div>
          <p data-testid="ai-detailed-nutrition" className="mt-2 text-sm leading-relaxed text-[#4A635C]">
            {content.nutrition}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7F1EC] bg-[#FAFAF7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3>运动安排</h3>
          </div>
          <p data-testid="ai-detailed-movement" className="mt-2 text-sm leading-relaxed text-[#4A635C]">
            {content.movement}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7F1EC] bg-[#FAFAF7] p-4">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3>日常作息</h3>
          </div>
          <p data-testid="ai-detailed-lifestyle" className="mt-2 text-sm leading-relaxed text-[#4A635C]">
            {content.lifestyle}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 pt-1">
        <h3 className="text-sm font-bold text-ink">首周可先尝试的 3 件小事</h3>
        <ol data-testid="ai-detailed-first-week" className="space-y-2.5">
          {content.firstWeek.map((item, idx) => (
            <li
              key={idx}
              className="flex items-start gap-3 rounded-xl border border-[#E7F1EC] bg-white p-3.5"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-selected text-xs font-bold text-primary">
                {idx + 1}
              </span>
              <span className="text-sm leading-relaxed text-ink">{item}</span>
            </li>
          ))}
        </ol>
      </div>

      <p className="text-xs text-[#4A635C]">
        以上内容由 AI 生成，仅供日常习惯参考，不构成医疗诊断、药物建议或达标承诺。
      </p>
    </section>
  );

  const renderGenericStarterHabits = () => (
    <section
      aria-label="通用示例：首周记录习惯清单"
      data-testid="generic-first-week-habits"
      className="rounded-2xl border border-[#D9E6DF] bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold text-ink">通用示例：首周记录习惯清单</h2>
        </div>
        <span className="rounded-full bg-[#F2F6F4] px-2.5 py-0.5 text-xs font-semibold text-[#4A635C]">
          通用示例
        </span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-[#4A635C]">
        以下为未调用 AI 时的通用示例记录习惯，帮助你先观察当前生活节奏，不代表个性化方案。
      </p>
      <ol className="mt-4 space-y-3">
        {GENERIC_FIRST_WEEK_HABITS.map((habit, index) => (
          <li
            key={habit.id}
            className="flex items-start gap-3 rounded-xl bg-[#FAFAF7] p-4"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-selected text-xs font-bold text-primary">
              {index + 1}
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-ink">{habit.title}</p>
              <p className="text-sm leading-relaxed text-[#4A635C]">{habit.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );

  if (loadState.kind === "loading") {
    return (
      <section aria-label="AI 解读状态" className="mt-6 space-y-4">
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#D9E6DF] bg-white p-5 text-sm text-[#4A635C]">
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          <span>正在查询 AI 解读状态…</span>
        </div>
        {isFull && renderGenericStarterHabits()}
      </section>
    );
  }

  if (loadState.kind === "error") {
    return (
      <section aria-label="AI 解读" className="mt-6 space-y-4">
        {renderGenericFallback(loadState.message, false)}
      </section>
    );
  }

  const { insights, notice } = loadState;
  const activeInsight = insights.access === "full" ? insights.detailed : insights.brief;
  const showPreviousBrief =
    insights.access === "full" &&
    insights.detailed.state !== "ready" &&
    insights.brief.state === "ready";

  const canRetry = notice.enabled && notice.remainingAttempts > 0;

  return (
    <section aria-label="AI 解读" data-testid="ai-insights-section" className="mt-6 space-y-4">
      {/* If member has an earlier free brief but hasn't generated detailed yet, preserve it */}
      {showPreviousBrief &&
        insights.brief.state === "ready" &&
        renderBriefReady(insights.brief.content, "你此前已生成的免费摘要")}

      {/* Main Active Tier Card */}
      {activeInsight.state === "ready" ? (
        insights.access === "full" ? (
          renderDetailedReady((activeInsight as { state: "ready"; content: Detailed }).content)
        ) : (
          renderBriefReady((activeInsight as { state: "ready"; content: Brief }).content)
        )
      ) : activeInsight.state === "running" || isPolling ? (
        <>
          <div
            role="status"
            data-testid="ai-running-card"
            className="space-y-3 rounded-2xl border border-[#CBE4D8] bg-white p-6"
          >
            <div className="flex items-center gap-2.5 text-base font-semibold text-ink">
              <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
              <span>
                {isFull ? "正在生成 AI 详细解读…" : "正在生成 AI 摘要…"}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#4A635C]">
              正在等待模型返回并校验内容安全，生成期间你可以正常查看报告{isFull ? "" : "或继续解锁完整报告"}，离开页面再回来也会自动保留结果。
            </p>
            {pollTimedOut && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => void fetchInsights()}
                  className="secondary-action sm:w-auto"
                >
                  <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>刷新解读状态</span>
                </button>
              </div>
            )}
          </div>
          {isFull && renderGenericStarterHabits()}
        </>
      ) : !notice.enabled ? (
        renderGenericFallback(
          feedbackMessage ?? "AI 解读服务当前未启用，以下为你展示通用说明与记录建议。",
          false,
        )
      ) : activeInsight.state === "failed" || feedbackMessage ? (
        renderGenericFallback(
          feedbackMessage ??
            (canRetry
              ? "本次 AI 解读未能成功生成，已为你展示通用说明。你可以在确认后重试。"
              : "本次 AI 解读未能成功生成，且当前档位剩余重试次数已用完。"),
          canRetry,
        )
      ) : (
        <>
          <div
            data-testid="ai-cta-card"
            className="rounded-2xl border border-[#D9E6DF] bg-white p-6"
          >
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-ink">
                    {isFull ? "AI 详细解读与首周行动" : "AI 摘要解读（可选）"}
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-[#4A635C]">
                  {isFull
                    ? "需另行阅读外发数据说明并单独授权，生成涵盖饮食、运动、作息与首周 3 件小事的文字建议。"
                    : "需先查看外发数据说明并由你主动同意后才会生成，不授权也可完整查看报告。"}
                </p>
              </div>
              <div className="w-full md:w-auto md:min-w-[200px]">
                <button
                  type="button"
                  onClick={openConsentModal}
                  className="primary-action"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isFull ? "生成 AI 详细解读" : "生成 AI 摘要"}</span>
                </button>
              </div>
            </div>
          </div>
          {isFull && renderGenericStarterHabits()}
        </>
      )}

      <AiConsentModal
        open={modalOpen && consentTier !== null}
        tier={consentTier ?? activeTier}
        notice={notice}
        submitting={submitting}
        feedbackMessage={feedbackMessage}
        onClose={closeModal}
        onConfirm={() => void handleConfirmGenerate()}
      />
    </section>
  );
}
