"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { ErrorEnvelope } from "../../contracts/errors";
import { reportSchema } from "../../contracts/report";
import {
  CHECKOUT_UNLOCK_FLASH_KEY,
  IMMEDIATE_UNLOCK_ITEMS,
  PRODUCT_INFO,
  SESSION_EXPIRED_NOTICE_KEY,
} from "./product-info";

type CheckoutPhase =
  | { kind: "verifying" }
  | { kind: "redirecting"; message: string }
  | { kind: "free"; notice?: string }
  | { kind: "verifyError"; message: string }
  | { kind: "submitting" }
  | { kind: "postPayLoading" }
  | { kind: "postPayError" }
  | { kind: "reconciling" }
  | { kind: "reconcileError"; message: string }
  | { kind: "disabled"; message: string }
  | { kind: "blocked"; message: string };

const PAY_TIMEOUT_MS = 15_000;

function writeSessionFlag(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore restricted storage environments.
  }
}

async function readErrorCode(response: Response): Promise<string | null> {
  try {
    const data = (await response.json()) as ErrorEnvelope;
    return typeof data?.error?.code === "string" ? data.error.code : null;
  } catch {
    return null;
  }
}

export function CheckoutClient() {
  const router = useRouter();
  const [phase, setPhase] = useState<CheckoutPhase>({ kind: "verifying" });
  const phaseRef = useRef<CheckoutPhase>({ kind: "verifying" });
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  const setPhaseSync = useCallback((next: CheckoutPhase) => {
    phaseRef.current = next;
    if (mountedRef.current) {
      setPhase(next);
    }
  }, []);

  const redirectToHomeInvalidSession = useCallback(() => {
    writeSessionFlag(SESSION_EXPIRED_NOTICE_KEY, "1");
    setPhaseSync({ kind: "redirecting", message: "会话已失效，正在返回首页…" });
    router.replace("/");
  }, [router, setPhaseSync]);

  const redirectToQuizUnsubmitted = useCallback(() => {
    setPhaseSync({ kind: "redirecting", message: "测评尚未提交，正在返回问卷继续完成…" });
    router.replace("/quiz");
  }, [router, setPhaseSync]);

  const verifyAccess = useCallback(
    async (options?: { silentIfFree?: boolean }) => {
      const currentKind = phaseRef.current.kind;
      if (
        currentKind === "submitting" ||
        currentKind === "postPayLoading" ||
        currentKind === "reconciling" ||
        currentKind === "redirecting"
      ) {
        return;
      }

      const reqId = ++requestIdRef.current;
      if (!options?.silentIfFree || currentKind !== "free") {
        setPhaseSync({ kind: "verifying" });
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
          redirectToHomeInvalidSession();
          return;
        }

        if (response.status === 409) {
          const code = typeof (payload as ErrorEnvelope | null)?.error?.code === "string"
            ? (payload as ErrorEnvelope).error.code
            : null;
          if (code === "NOT_SUBMITTED") {
            redirectToQuizUnsubmitted();
            return;
          }
        }

        if (!response.ok) {
          setPhaseSync({
            kind: "verifyError",
            message: "暂时无法核验当前报告权益，请检查网络后重查状态。",
          });
          return;
        }

        const parsed = reportSchema.safeParse(payload);

        if (!parsed.success) {
          setPhaseSync({
            kind: "verifyError",
            message: "权益数据格式异常，请稍后重查状态。",
          });
          return;
        }

        if (parsed.data.access === "full") {
          // Already unlocked (e.g., direct visit or unlocked in another tab):
          // redirect directly without setting the one-shot success toast flash.
          setPhaseSync({ kind: "redirecting", message: "完整报告已解锁，正在前往报告页…" });
          router.replace("/report");
          return;
        }

        setPhaseSync({ kind: "free" });
      } catch {
        if (reqId !== requestIdRef.current || !mountedRef.current) return;
        setPhaseSync({
          kind: "verifyError",
          message: "网络连接异常，暂时无法核验当前报告权益，请重查状态。",
        });
      }
    },
    [redirectToHomeInvalidSession, redirectToQuizUnsubmitted, router, setPhaseSync],
  );

  const fetchReportAfterActive = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setPhaseSync({ kind: "postPayLoading" });

    try {
      const response = await fetch("/api/report", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (response.status === 401) {
        redirectToHomeInvalidSession();
        return;
      }

      if (response.status === 409) {
        const code = await readErrorCode(response);
        if (reqId !== requestIdRef.current || !mountedRef.current) return;
        if (code === "NOT_SUBMITTED") {
          redirectToQuizUnsubmitted();
          return;
        }
      }

      if (!response.ok) {
        setPhaseSync({ kind: "postPayError" });
        return;
      }

      const parsed = reportSchema.safeParse(await response.json());
      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (parsed.success && parsed.data.access === "full") {
        writeSessionFlag(CHECKOUT_UNLOCK_FLASH_KEY, "1");
        setPhaseSync({ kind: "redirecting", message: "模拟支付已确认，正在打开完整报告…" });
        router.replace("/report");
        return;
      }

      // Still free or unexpected payload after ACTIVE: do NOT retry /pay, only allow reloading report.
      setPhaseSync({ kind: "postPayError" });
    } catch {
      if (reqId !== requestIdRef.current || !mountedRef.current) return;
      setPhaseSync({ kind: "postPayError" });
    }
  }, [redirectToHomeInvalidSession, redirectToQuizUnsubmitted, router, setPhaseSync]);

  const reconcileAfterUnknownPay = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setPhaseSync({ kind: "reconciling" });

    try {
      const response = await fetch("/api/report", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (response.status === 401) {
        redirectToHomeInvalidSession();
        return;
      }

      if (response.status === 409) {
        const code = await readErrorCode(response);
        if (reqId !== requestIdRef.current || !mountedRef.current) return;
        if (code === "NOT_SUBMITTED") {
          redirectToQuizUnsubmitted();
          return;
        }
      }

      if (!response.ok) {
        setPhaseSync({
          kind: "reconcileError",
          message: "暂时无法核对解锁状态，请点击下方按钮重查，系统不会重复发起支付。",
        });
        return;
      }

      const parsed = reportSchema.safeParse(await response.json());
      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (!parsed.success) {
        setPhaseSync({
          kind: "reconcileError",
          message: "核对结果格式异常，请点击下方按钮重查状态。",
        });
        return;
      }

      if (parsed.data.access === "full") {
        writeSessionFlag(CHECKOUT_UNLOCK_FLASH_KEY, "1");
        setPhaseSync({ kind: "redirecting", message: "已确认完整报告解锁，正在前往报告页…" });
        router.replace("/report");
        return;
      }

      setPhaseSync({
        kind: "free",
        notice: "未检测到已解锁状态，如需继续请再次点击“确认模拟支付”。",
      });
    } catch {
      if (reqId !== requestIdRef.current || !mountedRef.current) return;
      setPhaseSync({
        kind: "reconcileError",
        message: "网络连接异常，暂时无法核对解锁状态，请点击下方按钮重查。",
      });
    }
  }, [redirectToHomeInvalidSession, redirectToQuizUnsubmitted, router, setPhaseSync]);

  const handleConfirmPay = useCallback(async () => {
    // Synchronous guard prevents duplicate POST /pay on rapid double-click.
    if (phaseRef.current.kind !== "free") return;

    const reqId = ++requestIdRef.current;
    setPhaseSync({ kind: "submitting" });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), PAY_TIMEOUT_MS);

    try {
      const response = await fetch("/pay", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
      });

      window.clearTimeout(timeoutId);
      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (response.status === 401) {
        redirectToHomeInvalidSession();
        return;
      }

      if (response.status === 403) {
        setPhaseSync({ kind: "blocked", message: "当前账号不可执行此操作" });
        return;
      }

      if (response.status === 404) {
        setPhaseSync({ kind: "disabled", message: "模拟支付暂不可用" });
        return;
      }

      if (response.status === 409) {
        const code = await readErrorCode(response);
        if (reqId !== requestIdRef.current || !mountedRef.current) return;
        if (code === "NOT_SUBMITTED") {
          redirectToQuizUnsubmitted();
          return;
        }
      }

      if (!response.ok) {
        // Server error or indeterminate outcome: reconcile via GET /api/report first, never auto-replay POST /pay.
        await reconcileAfterUnknownPay();
        return;
      }

      let payload: { subscriptionStatus?: string } | null = null;
      try {
        payload = (await response.json()) as { subscriptionStatus?: string };
      } catch {
        payload = null;
      }

      if (reqId !== requestIdRef.current || !mountedRef.current) return;

      if (payload?.subscriptionStatus === "ACTIVE") {
        await fetchReportAfterActive();
        return;
      }

      await reconcileAfterUnknownPay();
    } catch {
      window.clearTimeout(timeoutId);
      if (reqId !== requestIdRef.current || !mountedRef.current) return;
      await reconcileAfterUnknownPay();
    }
  }, [
    fetchReportAfterActive,
    reconcileAfterUnknownPay,
    redirectToHomeInvalidSession,
    redirectToQuizUnsubmitted,
    setPhaseSync,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    void verifyAccess();

    const handlePageShow = () => {
      void verifyAccess({ silentIfFree: true });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void verifyAccess({ silentIfFree: true });
      }
    };

    const handleFocus = () => {
      void verifyAccess({ silentIfFree: true });
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    return () => {
      mountedRef.current = false;
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, [verifyAccess]);

  const isSubmitting = phase.kind === "submitting";
  const isPostPayLoading = phase.kind === "postPayLoading";
  const isReconciling = phase.kind === "reconciling";
  const canConfirm = phase.kind === "free";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col px-5 pt-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] sm:pt-10">
      <header className="flex items-center justify-between gap-3">
        {!isSubmitting && !isPostPayLoading && !isReconciling ? (
          <Link
            href="/report"
            prefetch={false}
            className="inline-flex min-h-touch items-center gap-1.5 rounded-lg pr-2 text-base font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>返回报告</span>
          </Link>
        ) : (
          <span className="inline-flex min-h-touch items-center text-sm text-[#4A635C]">
            正在处理中…
          </span>
        )}
        <span className="rounded-full bg-selected px-3 py-1 text-xs font-semibold text-primary">
          演示模式
        </span>
      </header>

      <section className="mt-6 space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          模拟收银台
        </h1>
        <p className="text-base text-[#4A635C]">
          确认以下演示商品信息后，点击下方按钮即可解锁你的完整健康报告。
        </p>
      </section>

      {/* Product & Price Summary Card */}
      <section
        aria-label="演示商品与金额信息"
        className="mt-6 rounded-2xl border border-[#D9E6DF] bg-white p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E8F0EC] pb-4">
          <div>
            <h2 className="text-lg font-bold text-ink">{PRODUCT_INFO.name}</h2>
            <p className="mt-1 text-sm text-[#4A635C]">解锁方式：{PRODUCT_INFO.mode}</p>
          </div>
          <span className="rounded-full border border-[#CBE4D8] bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
            {PRODUCT_INFO.mode}
          </span>
        </div>

        <dl className="mt-4 space-y-3 text-base">
          <div className="flex items-center justify-between">
            <dt className="text-[#4A635C]">演示金额</dt>
            <dd className="font-medium text-[#4A635C] line-through tabular-nums">
              {PRODUCT_INFO.demoPrice}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="font-semibold text-ink">实际扣款</dt>
            <dd className="text-2xl font-bold text-primary tabular-nums">
              {PRODUCT_INFO.actualCharge}
            </dd>
          </div>
        </dl>

        <div className="mt-4 border-t border-[#E8F0EC] pt-4">
          <p className="text-xs font-semibold text-[#4A635C]">本次解锁包含</p>
          <ul className="mt-2 space-y-1.5 text-sm text-[#2A4A42]">
            {IMMEDIATE_UNLOCK_ITEMS.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{item.title}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Status & Action Area */}
      <section className="mt-6 space-y-4">
        {phase.kind === "verifying" || phase.kind === "redirecting" ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-[#D9E6DF] bg-white p-5 text-base text-[#4A635C]"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
            <span>
              {phase.kind === "verifying" ? "正在核验当前报告权益…" : phase.message}
            </span>
          </div>
        ) : phase.kind === "verifyError" ? (
          <div
            role="alert"
            className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-5 text-[#5C3D06]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="text-sm leading-relaxed">{phase.message}</p>
            </div>
            <button
              type="button"
              onClick={() => void verifyAccess()}
              className="primary-action"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>重查状态</span>
            </button>
            <Link href="/report" prefetch={false} className="secondary-action no-underline">
              取消并返回报告
            </Link>
          </div>
        ) : phase.kind === "postPayLoading" ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-[#CBE4D8] bg-selected/60 p-5 text-base text-ink"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
            <span>模拟支付已确认，正在加载完整报告…</span>
          </div>
        ) : phase.kind === "postPayError" ? (
          <div
            role="alert"
            className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-5 text-[#5C3D06]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-base font-semibold">模拟支付已确认，报告暂未加载</p>
                <p className="text-sm leading-relaxed">
                  你的会员权益已激活，请直接重新加载完整报告，无需再次确认支付。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void fetchReportAfterActive()}
              className="primary-action"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>重新加载报告</span>
            </button>
          </div>
        ) : phase.kind === "reconciling" ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-2xl border border-[#D9E6DF] bg-white p-5 text-base text-[#4A635C]"
          >
            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
            <span>正在核对解锁状态</span>
          </div>
        ) : phase.kind === "reconcileError" ? (
          <div
            role="alert"
            className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-5 text-[#5C3D06]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-base font-semibold">正在核对解锁状态</p>
                <p className="text-sm leading-relaxed">{phase.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void reconcileAfterUnknownPay()}
              className="primary-action"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>重查状态</span>
            </button>
          </div>
        ) : phase.kind === "disabled" || phase.kind === "blocked" ? (
          <div
            role="alert"
            className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50/90 p-5 text-[#5C3D06]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="text-base font-semibold">{phase.message}</p>
            </div>
            <Link href="/report" prefetch={false} className="secondary-action no-underline">
              返回报告
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {phase.kind === "free" && phase.notice && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-[#5C3D06]"
              >
                {phase.notice}
              </div>
            )}

            <div className="flex items-center justify-center gap-2 rounded-xl border border-[#CBE4D8] bg-selected/60 px-4 py-2.5 text-sm font-medium text-[#2A4A42]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{PRODUCT_INFO.disclaimer}</span>
            </div>

            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => void handleConfirmPay()}
              className="primary-action"
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
              )}
              <span>{isSubmitting ? "正在确认…" : "确认模拟支付"}</span>
            </button>

            {!isSubmitting && (
              <Link href="/report" prefetch={false} className="secondary-action no-underline">
                取消并返回报告
              </Link>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
