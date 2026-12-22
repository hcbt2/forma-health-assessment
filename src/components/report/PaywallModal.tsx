"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, LockOpen, ShieldCheck, Sparkles, X } from "lucide-react";
import {
  CONSENT_GATED_AI_ITEMS,
  IMMEDIATE_UNLOCK_ITEMS,
  PRODUCT_INFO,
} from "../checkout/product-info";

type PaywallModalProps = {
  open: boolean;
  onClose: () => void;
  checkPayment: () => Promise<"free" | "full" | undefined>;
};

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function PaywallModal({ open, onClose, checkPayment }: PaywallModalProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const previousScrollYRef = useRef<number>(0);

  const [phase, setPhase] = useState<"idle" | "busy" | "recheck" | "blocked">("idle");
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  const observedActive = useRef(false);

  async function confirm(recheckOnly: boolean) {
    if (pending.current) return;
    pending.current = true;
    setPhase("busy");
    setMessage("");
    try {
      if (!recheckOnly) {
        const response = await fetch("/pay", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: "{}", signal: AbortSignal.timeout(15_000),
        }).catch(() => undefined);
        if (response?.ok) {
          observedActive.current = (await response.json().catch(() => null))?.subscriptionStatus === "ACTIVE";
        } else if (response?.status === 404 || response?.status === 403) {
          setPhase("blocked");
          setMessage(response.status === 404 ? "模拟支付暂未开放。" : "当前会话无法支付。");
          return;
        }
      }
      const access = await checkPayment();
      if (access === "full") return;
      const retry = access === "free" && !observedActive.current;
      setPhase(retry ? "idle" : "recheck");
      setMessage(retry ? "尚未解锁，你可以重新确认。" : "还无法确认解锁状态，请重新查询。");
    } finally {
      pending.current = false;
    }
  }

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousScrollYRef.current = window.scrollY;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!pending.current) onClose();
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
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-3 sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending.current) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="max-h-[90dvh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-[#D9E6DF] bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
              <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{PRODUCT_INFO.mode}</span>
            </span>
            <h2 id={titleId} className="mt-2 text-xl font-bold text-ink">
              解锁{PRODUCT_INFO.name}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="关闭弹窗"
            onClick={() => { if (!pending.current) onClose(); }}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#4A635C] hover:bg-[#F2F6F4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p id={descId} className="mt-2 text-sm leading-relaxed text-[#4A635C]">
          解锁后立即查看完整数值报告与趋势图，演示阶段零扣款、不自动续费。
        </p>

        {/* Immediate Unlocks */}
        <div className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-primary">
            立即解锁内容
          </h3>
          <ul className="space-y-2 text-sm text-[#2A4A42]">
            {IMMEDIATE_UNLOCK_ITEMS.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2.5 rounded-xl bg-[#FAFAF7] px-3.5 py-2.5"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold text-ink">{item.title}：</strong>
                  {item.description}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Consent-Gated AI */}
        <div className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-[#4A635C]">
            另行授权后可生成
          </h3>
          <ul className="space-y-2 text-sm text-[#2A4A42]">
            {CONSENT_GATED_AI_ITEMS.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2.5 rounded-xl border border-dashed border-[#CBE4D8] bg-white px-3.5 py-2.5"
              >
                <Sparkles
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>
                  <strong className="font-semibold text-ink">{item.title}：</strong>
                  {item.description}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Product Price Summary */}
        <div className="mt-4 flex items-center justify-between rounded-xl border border-[#D9E6DF] bg-[#F5F9F7] px-4 py-3 text-sm">
          <div>
            <p className="font-semibold text-ink">{PRODUCT_INFO.name}</p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-[#4A635C]">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>{PRODUCT_INFO.disclaimer}</span>
            </p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-xs text-[#4A635C] line-through">{PRODUCT_INFO.demoPrice}</p>
            <p className="text-base font-bold text-primary">{PRODUCT_INFO.actualCharge}</p>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-col gap-2.5">
          {message && <p role="status" className="text-sm">{message}</p>}
          {phase !== "blocked" && (
            <button type="button" disabled={phase === "busy"} className="primary-action"
              onClick={() => void confirm(phase === "recheck")}>
              {phase === "busy" ? "正在确认…" : phase === "recheck" ? "重查状态" : "确认模拟支付"}
            </button>
          )}
          <button type="button" onClick={onClose} disabled={phase === "busy"} className="secondary-action">
            暂不解锁
          </button>
        </div>
      </div>
    </div>
  );
}
