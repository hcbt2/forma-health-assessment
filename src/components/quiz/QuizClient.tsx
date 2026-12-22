"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { Answers } from "../../contracts/assessment";
import { reviewProgressSchema } from "../../contracts/insights";
import type { z } from "zod";
import { stageBriefGrant } from "../report/brief-grant";
type Progress = z.output<typeof reviewProgressSchema>;
import type { ErrorEnvelope } from "../../contracts/errors";
import { SESSION_EXPIRED_NOTICE_KEY } from "../checkout/product-info";
import { QuizReview } from "./QuizReview";
import {
  BARRIER_LABELS,
  GOAL_LABELS,
  SETTING_LABELS,
  SEX_LABELS,
  STEP_META,
  deriveInitialView,
  formatNumber,
  getStepField,
  getTargetWeightHint,
  normalizePreferences,
  parseStrictInteger,
  parseStrictWeight,
  stepValuesEqual,
  validateStep6Client,
  type QuizView,
  type StepNumber,
} from "./quiz-config";

type LoadState =
  | { kind: "loading" }
  | { kind: "redirecting"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready" };

type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "reconciling" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

type PendingSave = {
  step: StepNumber;
  value: Answers[keyof Answers];
  fromEdit: boolean;
};

function writeSessionFlag(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage environments.
  }
}

async function fetchProgress(): Promise<
  | { kind: "ok"; progress: Progress }
  | { kind: "unauthorized" }
  | { kind: "error" }
> {
  try {
    const response = await fetch("/api/assessment", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    });
    if (response.status === 401) return { kind: "unauthorized" };
    if (!response.ok) return { kind: "error" };
    const parsed = reviewProgressSchema.safeParse(await response.json());
    if (!parsed.success) return { kind: "error" };
    return { kind: "ok", progress: parsed.data };
  } catch {
    return { kind: "error" };
  }
}

export function QuizClient() {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const hasInitializedFocusRef = useRef(false);
  const inputId = useId();
  const errorId = useId();

  const [loadState, setLoadState] = useState<LoadState>({ kind: "loading" });
  const [progress, setProgress] = useState<Progress | null>(null);
  const [view, setView] = useState<QuizView>(1);
  const [editingFromReview, setEditingFromReview] = useState(false);

  // Per-step draft inputs (kept raw on validation error)
  const [selectedGoal, setSelectedGoal] = useState<Answers["goal"] | null>(null);
  const [selectedSex, setSelectedSex] = useState<Answers["sex"] | null>(null);
  const [rawAge, setRawAge] = useState("");
  const [rawHeight, setRawHeight] = useState("");
  const [rawWeight, setRawWeight] = useState("");
  const [rawTargetWeight, setRawTargetWeight] = useState("");
  const [rawWorkouts, setRawWorkouts] = useState("");
  const [draftPrefs, setDraftPrefs] = useState<Answers["preferences"]>({});

  const [fieldError, setFieldError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
  const [lastPendingSave, setLastPendingSave] = useState<PendingSave | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [briefConsentVersion, setBriefConsentVersion] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const hydrateInputsForView = useCallback((targetView: QuizView, current: Progress) => {
    const { answers } = current;
    if (targetView === 1) {
      setSelectedGoal(answers.goal ?? null);
    } else if (targetView === 2) {
      setSelectedSex(answers.sex ?? null);
    } else if (targetView === 3) {
      setRawAge(answers.age !== undefined ? String(answers.age) : "");
    } else if (targetView === 4) {
      setRawHeight(answers.heightCm !== undefined ? String(answers.heightCm) : "");
    } else if (targetView === 5) {
      setRawWeight(answers.weightKg !== undefined ? formatNumber(answers.weightKg) : "");
    } else if (targetView === 6) {
      if (answers.targetWeightKg !== undefined) {
        setRawTargetWeight(formatNumber(answers.targetWeightKg));
      } else if (answers.goal === "maintain" && answers.weightKg !== undefined) {
        // 维持目标预填当前体重，仍需用户确认保存
        setRawTargetWeight(formatNumber(answers.weightKg));
      } else {
        setRawTargetWeight("");
      }
    } else if (targetView === 7) {
      setRawWorkouts(
        answers.workoutsPerWeek !== undefined ? String(answers.workoutsPerWeek) : "",
      );
    } else if (targetView === 8) {
      setDraftPrefs(answers.preferences ? normalizePreferences(answers.preferences) : {});
    }
  }, []);

  const redirectToHomeInvalidSession = useCallback(
    (message: string) => {
      writeSessionFlag(SESSION_EXPIRED_NOTICE_KEY, "1");
      setLoadState({ kind: "redirecting", message });
      router.replace("/");
    },
    [router],
  );

  const loadInitialProgress = useCallback(async () => {
    setLoadState({ kind: "loading" });
    const result = await fetchProgress();
    if (result.kind === "unauthorized") {
      redirectToHomeInvalidSession("未检测到有效测评会话，正在返回首页…");
      return;
    }
    if (result.kind === "error") {
      setLoadState({
        kind: "error",
        message: "网络连接异常，未能加载你的测评进度，请检查网络后重试。",
      });
      return;
    }
    const data = result.progress;
    if (data.status === "SUBMITTED") {
      setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
      router.replace("/report");
      return;
    }
    const initialView = deriveInitialView(data);
    setProgress(data);
    setView(initialView);
    setEditingFromReview(false);
    hydrateInputsForView(initialView, data);
    setFieldError(null);
    setBannerNotice(null);
    setSubmitError(null);
    setIsSubmitting(false);
    setSaveState(data.version > 0 ? { kind: "saved" } : { kind: "idle" });
    setLoadState({ kind: "ready" });
  }, [hydrateInputsForView, redirectToHomeInvalidSession, router]);

  useEffect(() => {
    void loadInitialProgress();
  }, [loadInitialProgress]);

  const attachHeadingRef = useCallback((node: HTMLHeadingElement | null) => {
    headingRef.current = node;
    if (!node) return;
    if (!hasInitializedFocusRef.current) {
      hasInitializedFocusRef.current = true;
      return;
    }
    node.focus({ preventScroll: true });
  }, []);

  const transitionToView = useCallback(
    (nextView: QuizView, latest: Progress, options?: { fromReview?: boolean; notice?: string | null }) => {
      setFieldError(null);
      setSubmitError(null);
      setLastPendingSave(null);
      setBannerNotice(options?.notice ?? null);
      setEditingFromReview(options?.fromReview ?? false);
      setView(nextView);
      hydrateInputsForView(nextView, latest);
    },
    [hydrateInputsForView],
  );

  const computeNextViewAfterSave = useCallback(
    (
      savedStep: StepNumber,
      previous: Progress,
      updated: Progress,
      fromEdit: boolean,
    ): { nextView: QuizView; notice: string | null } => {
      const targetWasCleared =
        (savedStep === 1 || savedStep === 5)
        && previous.answers.targetWeightKg !== undefined
        && updated.answers.targetWeightKg === undefined;

      if (targetWasCleared) {
        return {
          nextView: 6,
          notice: "你修改了目标方向或当前体重，原来的目标体重已自动清空，请重新确认。",
        };
      }

      if (fromEdit) {
        if (updated.nextStep === null) {
          return { nextView: "review", notice: null };
        }
        return { nextView: updated.nextStep as StepNumber, notice: null };
      }

      if (updated.nextStep !== null) {
        // 如果刚刚重新确认了第 6 步且第 7 步已填，updated.nextStep 会自动跳过第 7 步
        if (savedStep < 8 && updated.nextStep > savedStep) {
          return { nextView: updated.nextStep as StepNumber, notice: null };
        }
        if (savedStep === 8) {
          return { nextView: "review", notice: null };
        }
        return { nextView: updated.nextStep as StepNumber, notice: null };
      }

      return { nextView: "review", notice: null };
    },
    [],
  );

  const reconcileAndMaybeAdvance = useCallback(
    async (
      pending: PendingSave,
      previous: Progress,
    ): Promise<"recovered" | "version-changed" | "retry-ready" | "offline"> => {
      setSaveState({ kind: "reconciling" });
      const check = await fetchProgress();
      if (check.kind === "unauthorized") {
        redirectToHomeInvalidSession("会话已失效，正在返回首页…");
        return "recovered";
      }
      if (check.kind === "error") {
        setSaveState({ kind: "error", message: "保存失败，点击重试" });
        return "offline";
      }
      const latest = check.progress;
      if (latest.status === "SUBMITTED") {
        setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
        router.replace("/report");
        return "recovered";
      }

      setProgress(latest);
      const field = getStepField(pending.step);
      const savedOnServer = stepValuesEqual(pending.step, latest.answers[field], pending.value);
      if (savedOnServer) {
        setSaveState({ kind: "saved" });
        const { nextView, notice } = computeNextViewAfterSave(
          pending.step,
          previous,
          latest,
          pending.fromEdit,
        );
        transitionToView(nextView, latest, { notice });
        return "recovered";
      }

      if (latest.version !== previous.version) {
        const targetView = deriveInitialView(latest);
        transitionToView(targetView, latest, {
          notice: "检测到进度已在其他页面更新，已为你同步最新版本，请核对后再保存。",
        });
        setSaveState({ kind: "saved" });
        return "version-changed";
      }
      setSaveState({ kind: "error", message: "保存失败，点击重试" });
      return "retry-ready";
    },
    [computeNextViewAfterSave, redirectToHomeInvalidSession, router, transitionToView],
  );

  const submitStepPatch = useCallback(
    async (step: StepNumber, value: Answers[keyof Answers], isRetry = false) => {
      if (!progress) return;
      if (saveState.kind === "saving" || saveState.kind === "reconciling") return;

      const pending: PendingSave = { step, value, fromEdit: editingFromReview };
      setLastPendingSave(pending);
      setFieldError(null);

      let activeProgress = progress;
      if (isRetry) {
        // 保存失败后重试前先核对服务端最新状态，避免误覆盖或重复提交
        const reconciled = await reconcileAndMaybeAdvance(pending, progress);
        if (reconciled !== "retry-ready") return;
        const fresh = await fetchProgress();
        if (fresh.kind === "unauthorized") {
          redirectToHomeInvalidSession("会话已失效，正在返回首页…");
          return;
        }
        if (fresh.kind === "ok" && fresh.progress.status === "DRAFT") {
          if (fresh.progress.version !== progress.version) {
            setProgress(fresh.progress);
            transitionToView(deriveInitialView(fresh.progress), fresh.progress, {
              notice: "检测到进度已在其他页面更新，已为你同步最新版本，请核对后再保存。",
            });
            setSaveState({ kind: "saved" });
            return;
          }
          activeProgress = fresh.progress;
          setProgress(activeProgress);
        }
      }

      setSaveState({ kind: "saving" });
      try {
        const response = await fetch("/api/assessment", {
          method: "PATCH",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            step,
            value,
            version: activeProgress.version,
          }),
        });

        if (response.status === 401) {
          redirectToHomeInvalidSession("会话已失效，正在返回首页…");
          return;
        }

        if (response.ok) {
          const parsed = reviewProgressSchema.safeParse(await response.json());
          if (!parsed.success) {
            await reconcileAndMaybeAdvance(pending, activeProgress);
            return;
          }
          const updated = parsed.data;
          setProgress(updated);
          setSaveState({ kind: "saved" });
          const { nextView, notice } = computeNextViewAfterSave(
            step,
            activeProgress,
            updated,
            editingFromReview,
          );
          transitionToView(nextView, updated, { notice });
          return;
        }

        let envelope: ErrorEnvelope | null = null;
        try {
          envelope = (await response.json()) as ErrorEnvelope;
        } catch {
          envelope = null;
        }
        const code = envelope?.error?.code;

        if (code === "ALREADY_SUBMITTED") {
          setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
          router.replace("/report");
          return;
        }

        if (code === "STALE_VERSION" || code === "STEP_OUT_OF_ORDER") {
          const check = await fetchProgress();
          if (check.kind === "ok") {
            if (check.progress.status === "SUBMITTED") {
              router.replace("/report");
              return;
            }
            setProgress(check.progress);
            const targetView = deriveInitialView(check.progress);
            transitionToView(targetView, check.progress, {
              notice:
                code === "STALE_VERSION"
                  ? "进度已在其他页面更新，已为你重新载入最新内容，请确认后再保存。"
                  : "请先完成前面的必填步骤，已为你定位到当前进度。",
            });
          }
          setSaveState({ kind: "error", message: "保存失败，点击重试" });
          return;
        }

        if (code === "INVALID_INPUT" || code === "INVALID_TARGET") {
          setFieldError(envelope?.error?.message ?? "请检查填写内容和格式。");
          setSaveState({ kind: "error", message: "保存失败，请检查填写内容" });
          return;
        }

        // 5xx 或未知响应：先重读服务端核对是否已落库
        await reconcileAndMaybeAdvance(pending, activeProgress);
      } catch {
        // 网络超时或响应丢失（T11）：先 GET 核对服务端真实进度
        await reconcileAndMaybeAdvance(pending, activeProgress);
      }
    },
    [
      computeNextViewAfterSave,
      editingFromReview,
      progress,
      reconcileAndMaybeAdvance,
      redirectToHomeInvalidSession,
      router,
      saveState.kind,
      transitionToView,
    ],
  );

  const handlePrimarySubmit = () => {
    if (!progress || view === "review") return;
    if (view === 1) {
      if (!selectedGoal) {
        setFieldError("请先选择一个测评目标。");
        return;
      }
      void submitStepPatch(1, selectedGoal);
      return;
    }
    if (view === 2) {
      if (!selectedSex) {
        setFieldError("请先选择生理性别。");
        return;
      }
      void submitStepPatch(2, selectedSex);
      return;
    }
    if (view === 3) {
      const parsed = parseStrictInteger(rawAge, 19, 78, "年龄", "岁");
      if (!parsed.ok) {
        setFieldError(parsed.message);
        return;
      }
      void submitStepPatch(3, parsed.value);
      return;
    }
    if (view === 4) {
      const parsed = parseStrictInteger(rawHeight, 130, 220, "身高", "cm");
      if (!parsed.ok) {
        setFieldError(parsed.message);
        return;
      }
      void submitStepPatch(4, parsed.value);
      return;
    }
    if (view === 5) {
      const parsed = parseStrictWeight(rawWeight, "当前体重");
      if (!parsed.ok) {
        setFieldError(parsed.message);
        return;
      }
      void submitStepPatch(5, parsed.value);
      return;
    }
    if (view === 6) {
      const parsed = validateStep6Client(
        rawTargetWeight,
        progress.answers.goal,
        progress.answers.weightKg,
      );
      if (!parsed.ok) {
        setFieldError(parsed.message);
        return;
      }
      void submitStepPatch(6, parsed.value);
      return;
    }
    if (view === 7) {
      const parsed = parseStrictInteger(rawWorkouts, 0, 7, "每周运动天数", "天");
      if (!parsed.ok) {
        setFieldError(parsed.message);
        return;
      }
      void submitStepPatch(7, parsed.value);
      return;
    }
    if (view === 8) {
      void submitStepPatch(8, normalizePreferences(draftPrefs));
    }
  };

  const handleSkipPreferences = () => {
    if (!progress || view !== 8) return;
    void submitStepPatch(8, {});
  };

  const handleBack = () => {
    if (!progress || isSubmitting) return;
    if (editingFromReview && progress.nextStep === null) {
      transitionToView("review", progress);
      return;
    }
    if (view === "review") {
      setBriefConsentVersion(null);
      transitionToView(8, progress);
      return;
    }
    if (view > 1) {
      transitionToView((view - 1) as StepNumber, progress);
    }
  };

  const handleFinalSubmit = useCallback(async () => {
    if (!progress || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setBannerNotice(null);

    try {
      const response = await fetch("/api/assessment/submit", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: progress.version,
          ...(briefConsentVersion === progress.version && progress.briefNotice?.enabled
            ? { briefConsent: { consent: true, noticeVersion: progress.briefNotice.noticeVersion } } : {}),
        }),
      });

      if (response.status === 401) {
        redirectToHomeInvalidSession("会话已失效，正在返回首页…");
        return;
      }

      if (response.ok) {
        let reportUrl = "/report";
        try {
          const data = (await response.json()) as { status?: string; reportUrl?: string; briefGrant?: string };
          if (data.briefGrant && progress.briefNotice) stageBriefGrant(data.briefGrant, progress.briefNotice.noticeVersion);
          if (typeof data.reportUrl === "string" && data.reportUrl.startsWith("/")) {
            reportUrl = data.reportUrl;
          }
        } catch {
          reportUrl = "/report";
        }
        setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
        router.replace(reportUrl);
        return;
      }

      let envelope: ErrorEnvelope | null = null;
      try {
        envelope = (await response.json()) as ErrorEnvelope;
      } catch {
        envelope = null;
      }
      const code = envelope?.error?.code;

      if (code === "STALE_VERSION" || code === "INCOMPLETE") {
        const check = await fetchProgress();
        if (check.kind === "unauthorized") {
          redirectToHomeInvalidSession("会话已失效，正在返回首页…");
          return;
        }
        if (check.kind === "ok") {
          if (check.progress.status === "SUBMITTED") {
            setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
            router.replace("/report");
            return;
          }
          setProgress(check.progress);
          const targetView = deriveInitialView(check.progress);
          transitionToView(targetView, check.progress, {
            notice:
              code === "STALE_VERSION"
                ? "进度已在其他页面更新，已为你同步最新版本，请核对后再提交。"
                : "还有未完成的必填问题，已为你定位到对应步骤。",
          });
          setIsSubmitting(false);
          return;
        }
      }

      if (code === "DEMO_READ_ONLY") {
        setSubmitError("当前为只读演示样本，无法提交测评。");
        setIsSubmitting(false);
        return;
      }

      if (code === "INVALID_TARGET" || code === "INVALID_INPUT") {
        setSubmitError(envelope?.error?.message ?? "填写内容有误，请检查后重试。");
        setIsSubmitting(false);
        return;
      }

      // 5xx or unknown response: check if server already committed
      const check = await fetchProgress();
      if (check.kind === "ok" && check.progress.status === "SUBMITTED") {
        setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
        router.replace("/report");
        return;
      }
      setSubmitError("提交未能完成，请稍后点击重试。");
      setIsSubmitting(false);
    } catch {
      // Network interruption: check if server already committed before prompting retry
      const check = await fetchProgress();
      if (check.kind === "ok" && check.progress.status === "SUBMITTED") {
        setLoadState({ kind: "redirecting", message: "测评已提交，正在前往报告页…" });
        router.replace("/report");
        return;
      }
      setSubmitError("网络连接中断，提交未能确认，请点击下方按钮重试。");
      setIsSubmitting(false);
    }
  }, [briefConsentVersion, isSubmitting, progress, redirectToHomeInvalidSession, router, transitionToView]);

  const isBusy = saveState.kind === "saving" || saveState.kind === "reconciling" || isSubmitting;
  const showTargetSummary =
    progress !== null
    && view !== "review"
    && view >= 7
    && progress.answers.weightKg !== undefined
    && progress.answers.targetWeightKg !== undefined;

  const requiredProgressPct =
    view === "review" || view === 8 ? 100 : Math.round((view / 7) * 100);

  if (loadState.kind === "loading" || loadState.kind === "redirecting") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col justify-center px-5 py-8">
        <div className="flex items-center gap-3 rounded-2xl border border-[#D9E6DF] bg-white p-6 text-base text-[#4A635C]">
          <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
          <span>
            {loadState.kind === "loading" ? "正在恢复你的测评进度…" : loadState.message}
          </span>
        </div>
      </main>
    );
  }

  if (loadState.kind === "error" || !progress) {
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
          <h1 className="text-xl font-bold text-ink">暂时无法加载测评进度</h1>
          <p className="text-base text-[#4A635C]">
            {loadState.kind === "error" ? loadState.message : "请重试加载你的测评状态。"}
          </p>
          <button
            type="button"
            className="primary-action"
            onClick={() => void loadInitialProgress()}
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>重新加载</span>
          </button>
        </section>
      </main>
    );
  }

  const transitionDuration = prefersReducedMotion ? 0 : 0.18;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col px-5 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pt-10">
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          {view === 1 && !editingFromReview ? (
            <Link
              href="/"
              className="inline-flex min-h-touch items-center gap-1.5 rounded-lg pr-2 text-base font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>返回首页</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleBack}
              disabled={isBusy}
              className="inline-flex min-h-touch items-center gap-1.5 rounded-lg pr-2 text-base font-medium text-primary hover:underline disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{editingFromReview && progress.nextStep === null ? "返回核对页" : "上一步"}</span>
            </button>
          )}

          <span className="text-sm font-medium text-[#4A635C]">
            {view === "review"
              ? "核对答案"
              : view === 8
                ? "可选偏好（可跳过）"
                : `必填第 ${view} / 7 步`}
          </span>
        </div>

        <div
          aria-hidden="true"
          className="h-1.5 w-full overflow-hidden rounded-full bg-[#E3EDE8]"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${requiredProgressPct}%` }}
          />
        </div>
      </header>

      <div className="mt-5 flex-1">
        {showTargetSummary && (
          <div
            data-testid="target-summary-banner"
            className="mb-4 rounded-2xl border border-[#CBE4D8] bg-selected/75 px-4 py-3 text-base font-medium text-[#134D40]"
          >
            你的目标是从 {formatNumber(progress.answers.weightKg!)} kg 到{" "}
            {formatNumber(progress.answers.targetWeightKg!)} kg
          </div>
        )}

        {bannerNotice && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-[#5C3D06]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{bannerNotice}</p>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            key={String(view)}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: transitionDuration, ease: "easeOut" }}
            className="rounded-2xl border border-[#D9E6DF] bg-white p-5 sm:p-6"
          >
            {view === "review" ? (
              <QuizReview
                answers={progress.answers}
                headingRef={attachHeadingRef}
                onEditStep={(step) => {
                  setBriefConsentVersion(null);
                  transitionToView(step, progress, { fromReview: true });
                }}
                onSubmit={() => void handleFinalSubmit()}
                isSubmitting={isSubmitting}
                submitError={submitError}
                briefNotice={progress.briefNotice}
                briefConsent={briefConsentVersion === progress.version}
                onBriefConsentChange={(checked) => setBriefConsentVersion(checked ? progress.version : null)}
              />
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  handlePrimarySubmit();
                }}
                noValidate
                className="space-y-5"
              >
                <div className="space-y-2">
                  {view === 8 && (
                    <span className="inline-flex items-center rounded-full bg-selected px-3 py-1 text-xs font-semibold text-primary">
                      必填已完成 · 可选补充
                    </span>
                  )}
                  <h1
                    ref={attachHeadingRef}
                    tabIndex={-1}
                    className="text-2xl font-bold tracking-tight text-ink outline-none"
                  >
                    {STEP_META[view].heading}
                  </h1>
                  <p className="text-base text-[#4A635C]">
                    {view === 6
                      ? getTargetWeightHint(progress.answers.goal, progress.answers.weightKg)
                      : STEP_META[view].helper}
                  </p>
                </div>

                {view === 1 && (
                  <div
                    role="radiogroup"
                    aria-label={STEP_META[1].heading}
                    aria-describedby={fieldError ? errorId : undefined}
                    className="space-y-3"
                  >
                    {(Object.keys(GOAL_LABELS) as Array<Answers["goal"]>).map((goalKey) => {
                      const active = selectedGoal === goalKey;
                      return (
                        <button
                          key={goalKey}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setSelectedGoal(goalKey);
                            setFieldError(null);
                          }}
                          className={`flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                            active
                              ? "border-primary bg-selected text-ink"
                              : "border-[#D9E6DF] bg-[#FAFAF7] text-ink hover:border-[#9EC4B6]"
                          }`}
                        >
                          <div>
                            <div className="text-base font-semibold">
                              {GOAL_LABELS[goalKey].label}
                            </div>
                            <div className="mt-0.5 text-sm text-[#4A635C]">
                              {GOAL_LABELS[goalKey].description}
                            </div>
                          </div>
                          <span
                            aria-hidden="true"
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-primary bg-primary text-white"
                                : "border-[#B9CEC5] bg-white"
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {view === 2 && (
                  <div
                    role="radiogroup"
                    aria-label={STEP_META[2].heading}
                    aria-describedby={fieldError ? errorId : undefined}
                    className="space-y-3"
                  >
                    {(Object.keys(SEX_LABELS) as Array<Answers["sex"]>).map((sexKey) => {
                      const active = selectedSex === sexKey;
                      return (
                        <button
                          key={sexKey}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setSelectedSex(sexKey);
                            setFieldError(null);
                          }}
                          className={`flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                            active
                              ? "border-primary bg-selected text-ink"
                              : "border-[#D9E6DF] bg-[#FAFAF7] text-ink hover:border-[#9EC4B6]"
                          }`}
                        >
                          <div>
                            <div className="text-base font-semibold">
                              {SEX_LABELS[sexKey].label}
                            </div>
                            <div className="mt-0.5 text-sm text-[#4A635C]">
                              {SEX_LABELS[sexKey].description}
                            </div>
                          </div>
                          <span
                            aria-hidden="true"
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-primary bg-primary text-white"
                                : "border-[#B9CEC5] bg-white"
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {(view === 3 || view === 4 || view === 5 || view === 6 || view === 7) && (
                  <div className="space-y-3">
                    <label htmlFor={inputId} className="sr-only">
                      {STEP_META[view].shortLabel}
                    </label>
                    <div
                      className={`flex min-h-[54px] items-center rounded-2xl border bg-[#FAFAF7] px-4 focus-within:border-primary focus-within:bg-white ${
                        fieldError ? "border-red-500" : "border-[#D9E6DF]"
                      }`}
                    >
                      <input
                        id={inputId}
                        type="text"
                        inputMode={view === 5 || view === 6 ? "decimal" : "numeric"}
                        autoComplete="off"
                        placeholder={STEP_META[view].placeholder}
                        aria-invalid={fieldError ? "true" : "false"}
                        aria-describedby={fieldError ? errorId : undefined}
                        value={
                          view === 3
                            ? rawAge
                            : view === 4
                              ? rawHeight
                              : view === 5
                                ? rawWeight
                                : view === 6
                                  ? rawTargetWeight
                                  : rawWorkouts
                        }
                        onChange={(event) => {
                          const nextVal = event.target.value;
                          setFieldError(null);
                          if (view === 3) setRawAge(nextVal);
                          else if (view === 4) setRawHeight(nextVal);
                          else if (view === 5) setRawWeight(nextVal);
                          else if (view === 6) setRawTargetWeight(nextVal);
                          else setRawWorkouts(nextVal);
                        }}
                        className="w-full min-w-0 bg-transparent py-3 text-lg font-semibold text-ink placeholder:font-normal placeholder:text-[#8AA099] focus:outline-none"
                      />
                      <span className="ml-3 shrink-0 text-base font-medium text-[#4A635C]">
                        {STEP_META[view].unit}
                      </span>
                    </div>

                    {view === 7 && (
                      <div className="grid grid-cols-4 gap-2 pt-1" role="group" aria-label="快捷选择每周运动天数">
                        {[0, 1, 2, 3, 4, 5, 6, 7].map((days) => {
                          const active = rawWorkouts.trim() === String(days);
                          return (
                            <button
                              key={days}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setRawWorkouts(String(days));
                                setFieldError(null);
                              }}
                              className={`min-h-touch rounded-xl border text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                                active
                                  ? "border-primary bg-selected text-primary"
                                  : "border-[#D9E6DF] bg-[#FAFAF7] text-ink hover:border-[#9EC4B6]"
                              }`}
                            >
                              {days} 天
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {view === 8 && (
                  <div className="space-y-5">
                    <fieldset className="space-y-2.5">
                      <legend className="text-base font-semibold text-ink">
                        通常在哪里运动？（可多选）
                      </legend>
                      <div className="grid grid-cols-3 gap-2.5">
                        {(
                          Object.keys(SETTING_LABELS) as Array<
                            NonNullable<Answers["preferences"]["setting"]>[number]
                          >
                        ).map((settingKey) => {
                          const active = draftPrefs.setting?.includes(settingKey);
                          return (
                            <button
                              key={settingKey}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setFieldError(null);
                                setDraftPrefs((prev) => ({
                                  ...prev,
                                  setting: prev.setting?.includes(settingKey) ? prev.setting.filter(value => value !== settingKey) : [...(prev.setting ?? []), settingKey],
                                }));
                              }}
                              className={`min-h-touch rounded-2xl border px-3 text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                                active
                                  ? "border-primary bg-selected text-primary"
                                  : "border-[#D9E6DF] bg-[#FAFAF7] text-ink hover:border-[#9EC4B6]"
                              }`}
                            >
                              {SETTING_LABELS[settingKey]}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <fieldset className="space-y-2.5">
                      <legend className="text-base font-semibold text-ink">
                        常遇到哪些困难？（可多选）
                      </legend>
                      <div className="space-y-2.5">
                        {(
                          Object.keys(BARRIER_LABELS) as Array<
                            NonNullable<Answers["preferences"]["barrier"]>[number]
                          >
                        ).map((barrierKey) => {
                          const active = draftPrefs.barrier?.includes(barrierKey);
                          return (
                            <button
                              key={barrierKey}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setFieldError(null);
                                setDraftPrefs((prev) => ({
                                  ...prev,
                                  barrier: prev.barrier?.includes(barrierKey) ? prev.barrier.filter(value => value !== barrierKey) : [...(prev.barrier ?? []), barrierKey],
                                }));
                              }}
                              className={`flex min-h-touch w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                                active
                                  ? "border-primary bg-selected text-primary"
                                  : "border-[#D9E6DF] bg-[#FAFAF7] text-ink hover:border-[#9EC4B6]"
                              }`}
                            >
                              <span>{BARRIER_LABELS[barrierKey]}</span>
                              {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  </div>
                )}

                {fieldError && (
                  <p
                    id={errorId}
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
                  >
                    {fieldError}
                  </p>
                )}

                <div className="space-y-2.5 pt-2">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="primary-action"
                  >
                    {isBusy
                      ? "正在保存…"
                      : view === 6 && progress.answers.goal === "maintain"
                        ? "确认并继续"
                        : view === 8
                          ? "保存偏好并核对"
                          : editingFromReview
                            ? "保存修改"
                            : "保存并继续"}
                  </button>

                  {view === 8 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleSkipPreferences}
                      className="secondary-action"
                    >
                      {draftPrefs.setting?.length || draftPrefs.barrier?.length ? "清空并跳过" : "跳过"}
                    </button>
                  )}
                </div>
              </form>
            )}
          </motion.section>
        </AnimatePresence>
      </div>

      <footer
        aria-live="polite"
        data-testid="save-status"
        className="mt-4 flex min-h-touch items-center justify-center gap-2 text-sm text-[#4A635C]"
      >
        {saveState.kind === "saving" && (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            <span>正在保存</span>
          </>
        )}
        {saveState.kind === "reconciling" && (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            <span>正在核对保存状态…</span>
          </>
        )}
        {saveState.kind === "saved" && (
          <>
            <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>已保存</span>
          </>
        )}
        {saveState.kind === "error" && (
          <div className="flex items-center gap-2 text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {lastPendingSave ? (
              <button
                type="button"
                onClick={() =>
                  void submitStepPatch(lastPendingSave.step, lastPendingSave.value, true)
                }
                className="font-medium underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                保存失败，点击重试
              </button>
            ) : (
              <span>{saveState.message}</span>
            )}
          </div>
        )}
      </footer>
    </main>
  );
}
