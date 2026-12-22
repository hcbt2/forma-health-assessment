"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, RefreshCw } from "lucide-react";
import { SESSION_EXPIRED_NOTICE_KEY } from "../checkout/product-info";

type SessionViewState =
  | { kind: "loading" }
  | { kind: "new" }
  | { kind: "draft"; nextStep: number | null }
  | { kind: "submitted" }
  | { kind: "error"; message: string };

export function LandingClient() {
  const router = useRouter();
  const [view, setView] = useState<SessionViewState>({ kind: "loading" });
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) !== null) {
        window.sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
        setSessionNotice("会话已失效或尚未开始测评，请重新开始测评。");
      }
    } catch {
      // Ignore restricted storage environments.
    }
  }, []);

  const checkSession = useCallback(async () => {
    setView({ kind: "loading" });
    setActionError(null);
    try {
      const response = await fetch("/api/assessment", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (response.status === 401) {
        setView({ kind: "new" });
        return;
      }

      if (!response.ok) {
        setView({
          kind: "error",
          message: "暂时无法确认你的测评进度，请稍后重试。",
        });
        return;
      }

      const data = (await response.json()) as {
        status?: "DRAFT" | "SUBMITTED";
        nextStep?: number | null;
      };

      if (data.status === "SUBMITTED") {
        setView({ kind: "submitted" });
        return;
      }

      if (data.status === "DRAFT") {
        setView({ kind: "draft", nextStep: data.nextStep ?? 1 });
        return;
      }

      setView({
        kind: "error",
        message: "返回的数据格式异常，请重试。",
      });
    } catch {
      setView({
        kind: "error",
        message: "网络连接异常，未能确认你的测评进度，请检查网络后重试。",
      });
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const handlePrimaryAction = async () => {
    if (submitting) return;
    setActionError(null);

    if (view.kind === "draft") {
      router.push("/quiz");
      return;
    }

    if (view.kind === "submitted") {
      router.push("/report");
      return;
    }

    if (view.kind !== "new") return;

    setSubmitting(true);
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });

      if (!response.ok) {
        let message = "暂时无法开始测评，请稍后重试。";
        try {
          const payload = (await response.json()) as {
            error?: { message?: string };
          };
          if (payload.error?.message) {
            message = payload.error.message;
          }
        } catch {
          // 保持默认错误提示
        }
        setActionError(message);
        return;
      }

      const payload = (await response.json()) as {
        status?: "DRAFT" | "SUBMITTED";
      };
      if (payload.status === "SUBMITTED") {
        router.push("/report");
      } else {
        router.push("/quiz");
      }
    } catch {
      setActionError("网络连接异常，未能建立测评会话，请重试。");
    } finally {
      setSubmitting(false);
    }
  };

  if (view.kind === "error") {
    return (
      <div className="space-y-3" role="alert">
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-base text-[#5C3D06]">
          <p className="font-medium">连接遇到一点问题</p>
          <p className="mt-1 text-sm leading-relaxed">{view.message}</p>
        </div>
        <button
          type="button"
          className="primary-action"
          onClick={() => void checkSession()}
        >
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>重试连接</span>
        </button>
      </div>
    );
  }

  const isLoading = view.kind === "loading";
  const ctaLabel =
    isLoading
      ? "正在检查进度…"
      : submitting
        ? "正在进入测评…"
        : view.kind === "draft"
          ? "继续测评"
          : view.kind === "submitted"
            ? "查看报告"
            : "开始测评";

  return (
    <div className="space-y-3">
      {view.kind === "draft" && (
        <p className="text-sm text-[#4A635C]">
          检测到当前浏览器有未完成的测评草稿，可从上次进度继续。
        </p>
      )}
      {view.kind === "submitted" && (
        <p className="text-sm text-[#4A635C]">
          你已完成本次测评，可直接查看当前报告。
        </p>
      )}

      {sessionNotice && view.kind === "new" && (
        <div
          role="status"
          data-testid="session-expired-notice"
          className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-[#5C3D06]"
        >
          {sessionNotice}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-sm text-[#5C3D06]"
        >
          {actionError}
        </div>
      )}

      <button
        type="button"
        className="primary-action"
        disabled={isLoading || submitting}
        onClick={() => void handlePrimaryAction()}
      >
        <span>{ctaLabel}</span>
        {!isLoading && !submitting && (
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
