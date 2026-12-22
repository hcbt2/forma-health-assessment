"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Flame,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import type { ErrorEnvelope } from "../../contracts/errors";
import { reportSchema, type Report } from "../../contracts/report";
import {
  CHECKOUT_UNLOCK_FLASH_KEY,
  SESSION_EXPIRED_NOTICE_KEY,
} from "../checkout/product-info";
import { AiInsightsSection } from "./AiInsightsSection";
import { PaywallModal } from "./PaywallModal";
import { describeBmi, formatBmi, formatDeltaKg } from "./report-helpers";
import { TrendChart } from "./TrendChart";

type ReportViewState =
  | { kind: "loading" }
  | { kind: "redirecting"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; report: Report };

const LOCKED_BENEFITS = [
  {
    id: "energy",
    title: "每日维持能量估算",
    subtitle: "结合你的身高、体重、年龄与每周运动频率，估算维持当前体重的每日参考摄入量。",
    icon: Flame,
  },
  {
    id: "timeline",
    title: "目标预测日期",
    subtitle: "按每周 0.5 kg 的独立线性情景，推算达到目标体重的参考时间节点。",
    icon: Calendar,
  },
  {
    id: "trend",
    title: "每周变化趋势图",
    subtitle: "从提交日开始按周展示体重变化参考轨迹，直观了解每个阶段的推进节奏。",
    icon: TrendingUp,
  },
  {
    id: "ai-plan",
    title: "AI 详细解读与首周行动",
    subtitle: "解锁后可另行授权生成饮食、运动、作息建议与 3 件可立刻上手的首周小事。",
    icon: Sparkles,
  },
] as const;

function consumeSessionFlag(key: string): boolean {
  try {
    const value = window.sessionStorage.getItem(key);
    if (value !== null) {
      window.sessionStorage.removeItem(key);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage environments.
  }
}

export function ReportClient() {
  const router = useRouter();
  const [state, setState] = useState<ReportViewState>({ kind: "loading" });
  const [showPaywall, setShowPaywall] = useState(false);
  const [showUnlockBanner, setShowUnlockBanner] = useState(false);
  const [reportSyncToken, setReportSyncToken] = useState(0);

  const requestIdRef = useRef(0);
  const pendingUnlockFlashRef = useRef(false);
  const unlockedSectionRef = useRef<HTMLElement | null>(null);
  const focusedUnlockedRef = useRef(false);
  const mountedRef = useRef(true);

  const setStateSync = useCallback((next: ReportViewState) => {
    if (mountedRef.current) {
      setState(next);
    }
  }, []);

  const loadReport = useCallback(
    async (options?: { silent?: boolean }) => {
      const reqId = ++requestIdRef.current;
      if (!options?.silent) {
        setStateSync({ kind: "loading" });
      }

      try {
        const response = await fetch("/api/report", {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });

        const payload = await response.json().catch(() => null);
        if (reqId !== requestIdRef.current || !mountedRef.current) return;

        if (response.status === 401) {
          writeSessionFlag(SESSION_EXPIRED_NOTICE_KEY, "1");
          setStateSync({ kind: "redirecting", message: "未检测到有效测评会话，正在返回首页…" });
          router.replace("/");
          return;
        }

        if (response.status === 409) {
          const envelope = payload as ErrorEnvelope | null;
          if (envelope?.error?.code === "NOT_SUBMITTED") {
            setStateSync({ kind: "redirecting", message: "测评尚未提交，正在返回问卷继续完成…" });
            router.replace("/quiz");
            return;
          }
        }

        if (!response.ok) {
          if (!options?.silent) {
            setStateSync({
              kind: "error",
              message: "网络连接异常或服务暂时不可用，未能加载你的测评报告，请重试。",
            });
          }
          return;
        }

        const parsed = reportSchema.safeParse(payload);

        if (!parsed.success) {
          if (!options?.silent) {
            setStateSync({
              kind: "error",
              message: "报告数据格式异常，请稍后重试。",
            });
          }
          return;
        }

        if (parsed.data.access === "full") {
          setShowPaywall(false);
          if (pendingUnlockFlashRef.current) {
            pendingUnlockFlashRef.current = false;
            setShowUnlockBanner(true);
          }
        } else {
          // A latest valid free response (e.g., session rotated to a new free user)
          // replaces any prior full report and clears old full-report transient state.
          pendingUnlockFlashRef.current = false;
          focusedUnlockedRef.current = false;
          setShowUnlockBanner(false);
        }

        setStateSync({ kind: "ready", report: parsed.data });
        if (options?.silent) {
          setReportSyncToken((prev) => prev + 1);
        }
      } catch {
        if (reqId !== requestIdRef.current || !mountedRef.current) return;
        if (!options?.silent) {
          setStateSync({
            kind: "error",
            message: "网络连接异常，未能加载你的测评报告，请检查网络后重试。",
          });
        }
      }
    },
    [router, setStateSync],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (consumeSessionFlag(CHECKOUT_UNLOCK_FLASH_KEY)) {
      pendingUnlockFlashRef.current = true;
    }

    void loadReport();

    const handleVisibilityOrPageShow = () => {
      if (document.visibilityState === "visible") {
        void loadReport({ silent: true });
      }
    };

    window.addEventListener("pageshow", handleVisibilityOrPageShow);
    document.addEventListener("visibilitychange", handleVisibilityOrPageShow);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("pageshow", handleVisibilityOrPageShow);
      document.removeEventListener("visibilitychange", handleVisibilityOrPageShow);
    };
  }, [loadReport]);

  useEffect(() => {
    if (
      showUnlockBanner &&
      state.kind === "ready" &&
      state.report.access === "full" &&
      !focusedUnlockedRef.current
    ) {
      focusedUnlockedRef.current = true;
      window.requestAnimationFrame(() => {
        unlockedSectionRef.current?.focus();
      });
    }
  }, [showUnlockBanner, state]);

  if (state.kind === "loading" || state.kind === "redirecting") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col justify-center px-5 py-8">
        <div className="flex items-center gap-3 rounded-2xl border border-[#D9E6DF] bg-white p-6 text-base text-[#4A635C]">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
          <span>{state.kind === "loading" ? "正在加载你的测评报告…" : state.message}</span>
        </div>
      </main>
    );
  }

  if (state.kind === "error") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col px-5 py-8 sm:py-12">
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex min-h-touch items-center gap-1.5 rounded-lg text-base font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>返回首页</span>
          </Link>
          <span className="text-sm text-[#4A635C]">Forma 健康测评</span>
        </header>

        <section
          role="alert"
          className="mt-8 space-y-4 rounded-2xl border border-[#D9E6DF] bg-white p-6"
        >
          <h1 className="text-xl font-bold text-ink">暂时无法加载报告</h1>
          <p className="text-base text-[#4A635C]">{state.message}</p>
          <button
            type="button"
            className="primary-action"
            onClick={() => void loadReport()}
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>重新加载</span>
          </button>
        </section>
      </main>
    );
  }

  const { report } = state;
  const bmiBand = describeBmi(report.summary.bmi);
  const deltaInfo = formatDeltaKg(report.summary.deltaKg);
  const isFree = report.access === "free";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col px-5 pt-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:max-w-report sm:pt-10">
      <header className="flex items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex min-h-touch items-center gap-1.5 rounded-lg pr-2 text-base font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>返回首页</span>
        </Link>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-selected px-3 py-1 text-xs font-semibold text-primary">
            {isFree ? "免费摘要" : "完整报告"}
          </span>
          <span className="text-sm text-[#4A635C]">Forma 健康测评</span>
        </div>
      </header>

      {!isFree && showUnlockBanner && (
        <div
          role="status"
          data-testid="unlock-success-banner"
          className="mt-4 flex items-center gap-2.5 rounded-2xl border border-[#CBE4D8] bg-selected px-4 py-3.5 text-sm font-semibold text-primary"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>模拟支付成功，完整报告已解锁</span>
        </div>
      )}

      <section className="mt-6 space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {isFree ? "你的健康测评摘要" : "你的完整健康测评报告"}
        </h1>
        <p className="text-base text-[#4A635C]">
          以下结果根据你已提交并锁定的测评信息计算得出，可随时回到本页查看。
        </p>
      </section>

      {/* Free Core Summary: BMI + Delta */}
      <section
        aria-label="核心摘要"
        className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2"
      >
        <article
          data-testid="summary-bmi-card"
          className="flex flex-col justify-between rounded-2xl border border-[#D9E6DF] bg-white p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-[#4A635C]">
              <Scale className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>当前体质指数（BMI）</span>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${bmiBand.toneClass}`}
            >
              {bmiBand.label}
            </span>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span
              data-testid="summary-bmi-value"
              className="text-4xl font-bold tracking-tight text-ink tabular-nums"
            >
              {formatBmi(report.summary.bmi)}
            </span>
            <span className="text-sm font-medium text-[#4A635C]">kg/m²</span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#4A635C]">
            {bmiBand.description}
          </p>
        </article>

        <article
          data-testid="summary-delta-card"
          className="flex flex-col justify-between rounded-2xl border border-[#D9E6DF] bg-white p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-[#4A635C]">
              <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>目标体重差值</span>
            </div>
            <span className="rounded-full border border-[#CBE4D8] bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
              {deltaInfo.directionLabel}
            </span>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span
              data-testid="summary-delta-value"
              className="text-4xl font-bold tracking-tight text-ink tabular-nums"
            >
              {deltaInfo.signedText}
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#4A635C]">
            {deltaInfo.detailText}
          </p>
        </article>
      </section>

      {isFree ? (
        <>
          {/* Consent-Gated Free AI Brief (loads asynchronously after numeric report) */}
          <AiInsightsSection reportAccess="free" syncToken={reportSyncToken} />

          {/* Locked Sections Preview (Pure Visual Placeholders, Zero Paid Data) */}
          <section aria-label="完整报告待解锁内容" className="mt-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-ink">完整报告包含以下内容</h2>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4A635C]">
                <Lock className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>解锁后立即可见</span>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {LOCKED_BENEFITS.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.id}
                    data-testid={`locked-section-${item.id}`}
                    className="flex flex-col justify-between rounded-2xl border border-[#D9E6DF] bg-white p-5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-base font-semibold text-ink">
                          <Icon className="h-4 w-4 text-primary" aria-hidden="true" />
                          <h3>{item.title}</h3>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-0.5 text-xs font-medium text-[#4A635C]">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          <span>未解锁</span>
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-[#4A635C]">
                        {item.subtitle}
                      </p>
                    </div>

                    {/* Pure decorative placeholder graphics */}
                    <div aria-hidden="true" className="mt-4 rounded-xl bg-[#F5F9F7] p-3.5">
                      {item.id === "trend" ? (
                        <svg
                          viewBox="0 0 240 64"
                          className="h-14 w-full text-[#B7D3C7]"
                          fill="none"
                        >
                          <path
                            d="M8 50 L232 50"
                            stroke="#DCEAE3"
                            strokeWidth="1.5"
                          />
                          <path
                            d="M12 18 C 68 24, 130 34, 228 44"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeDasharray="6 6"
                          />
                          <circle cx="12" cy="18" r="4" fill="#116552" fillOpacity="0.35" />
                          <circle cx="228" cy="44" r="4" fill="#116552" fillOpacity="0.35" />
                        </svg>
                      ) : (
                        <div className="space-y-2">
                          <div className="h-5 w-28 rounded-md bg-[#DCEAE3]" />
                          <div className="h-3 w-full rounded-md bg-[#E7F1EC]" />
                          <div className="h-3 w-3/4 rounded-md bg-[#E7F1EC]" />
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Primary Unlock CTA */}
          <section className="mt-8 rounded-2xl border border-[#CBE4D8] bg-selected/60 p-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-ink">想查看完整估算与趋势图？</h2>
                <p className="text-base text-[#2A4A42]">
                  解锁后即可查看每日维持能量估算、目标预测日期、每周变化趋势图与另行授权的 AI 详细解读。
                </p>
              </div>
              <div className="w-full md:w-auto md:min-w-[220px]">
                <button
                  type="button"
                  onClick={() => setShowPaywall(true)}
                  className="primary-action"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>解锁完整报告</span>
                </button>
              </div>
            </div>
          </section>
        </>
      ) : (
        <section
          ref={unlockedSectionRef}
          tabIndex={-1}
          aria-label="已解锁的完整报告内容"
          data-testid="full-report-section"
          className="mt-6 space-y-6 outline-none"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <article
              data-testid="full-daily-kcal-card"
              className="flex flex-col justify-between rounded-2xl border border-[#D9E6DF] bg-white p-6"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[#4A635C]">
                  <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>每日维持能量估算</span>
                </div>
                <span className="rounded-full bg-[#F2F6F4] px-2.5 py-0.5 text-xs font-medium text-[#4A635C]">
                  参考估算
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-2">
                <span
                  data-testid="full-daily-kcal-value"
                  className="text-4xl font-bold tracking-tight text-ink tabular-nums"
                >
                  {report.dailyKcal}
                </span>
                <span className="text-sm font-medium text-[#4A635C]">kcal / 天</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#4A635C]">
                维持当前体重的每日参考摄入估算，并非减重热量处方，不构成个性化营养或医疗建议。
              </p>
            </article>

            <article
              data-testid="full-target-date-card"
              className="flex flex-col justify-between rounded-2xl border border-[#D9E6DF] bg-white p-6"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-[#4A635C]">
                  <Calendar className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span>目标预测日期</span>
                </div>
                {report.curve.length === 1 && (
                  <span className="rounded-full border border-[#CBE4D8] bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
                    已达到目标
                  </span>
                )}
              </div>
              <div className="mt-4 flex items-baseline gap-2">
                <span
                  data-testid="full-target-date-value"
                  className="text-3xl font-bold tracking-tight text-ink tabular-nums"
                >
                  {report.targetDate}
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#4A635C] tabular-nums">
                {report.curve.length === 1
                  ? `参考日期 ${report.curve[0].date}，当前体重已与目标一致。`
                  : `起止日期：${report.curve[0].date} 至 ${report.targetDate}，按每周 0.5 kg 独立线性情景推算（共 ${report.curve.length} 个阶段参考点）。`}
              </p>
            </article>
          </div>

          {/* Interactive Weekly Trend Chart */}
          <TrendChart
            curve={report.curve}
            deltaKg={report.summary.deltaKg}
            targetDate={report.targetDate}
          />

          {/* Consent-Gated Detailed AI Insights & Generic Starter Checklist */}
          <AiInsightsSection reportAccess="full" syncToken={reportSyncToken} />
        </section>
      )}

      {/* Calculation Assumptions & Disclaimer */}
      <footer className="mt-8 rounded-2xl border border-[#D9E6DF] bg-white/80 p-5 text-sm leading-relaxed text-[#4A635C]">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <p>
            计算假设与说明：静息能量采用 Mifflin–St Jeor 简化公式，乘以按每周运动天数分档的演示活动系数（1.2 / 1.35 / 1.5 / 1.65）估算维持当前体重的每日参考摄入；趋势预测按每周 0.5 kg 独立线性情景推算。以上均为演示假设，结果仅供日常健康参考，不构成医疗诊断、减重热量处方或达标承诺。
          </p>
        </div>
      </footer>

      {isFree && (
        <PaywallModal open={showPaywall} onClose={() => setShowPaywall(false)} />
      )}
    </main>
  );
}
