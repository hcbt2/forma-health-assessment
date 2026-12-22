import { CalendarDays, Flame, ShieldCheck, TrendingDown } from "lucide-react";
import { LandingClient } from "../components/landing/LandingClient";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-column flex-col justify-between px-5 py-8 sm:py-12">
      <div className="space-y-7">
        {/* 顶部品牌与首屏主文案 */}
        <header className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-selected px-3 py-1 text-sm font-medium text-primary">
            <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
            <span>Forma 健康测评</span>
          </div>
          <h1 className="text-[2rem] font-bold leading-tight tracking-tight text-ink sm:text-[2.5rem]">
            从你的目标开始
          </h1>
          <p className="text-base leading-relaxed text-[#344E47]">
            看懂目标差距，找到这周能做的一件事
          </p>
        </header>

        {/* 标注为“示例”的报告预览卡片 */}
        <section
          id="report-example"
          aria-labelledby="report-example-title"
          className="rounded-2xl border border-[#D9E6DF] bg-white p-5 shadow-[0_8px_24px_-16px_rgba(23,45,40,0.18)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="report-example-title"
              className="text-base font-semibold text-ink"
            >
              报告内容预览
            </h2>
            <span className="inline-flex items-center rounded-full bg-selected px-2.5 py-0.5 text-xs font-semibold text-primary">
              示例
            </span>
          </div>

          <p className="mt-2 text-sm leading-relaxed text-[#4A635C]">
            完成 7 项基础问题即可查看免费摘要，并可按需解锁完整趋势与习惯参考。以下为虚构示例数据：
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#FAFAF7] p-3.5 border border-[#E6EFEA]">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#4A635C]">
                <TrendingDown className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>目标差值（示例）</span>
              </div>
              <p className="mt-1.5 text-lg font-bold text-ink">80 → 65 kg</p>
              <p className="mt-0.5 text-xs text-[#4A635C]">差距 -15.0 kg</p>
            </div>

            <div className="rounded-xl bg-[#FAFAF7] p-3.5 border border-[#E6EFEA]">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#4A635C]">
                <Flame className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>维持能量估算</span>
              </div>
              <p className="mt-1.5 text-lg font-bold text-ink">2,395 kcal</p>
              <p className="mt-0.5 text-xs text-[#4A635C]">每日参考估算</p>
            </div>
          </div>

          {/* 迷你趋势示意 */}
          <div className="mt-3 rounded-xl bg-selected/60 p-3.5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#344E47]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CalendarDays className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>温和变化节奏示意</span>
              </span>
              <span className="font-medium text-primary">约 30 周</span>
            </div>
            <div
              className="mt-3 flex items-end gap-1.5 h-10"
              aria-hidden="true"
            >
              {[100, 92, 84, 76, 68, 60, 52, 44].map((height, idx) => (
                <span
                  key={idx}
                  className="flex-1 rounded-t-sm bg-primary/75"
                  style={{ height: `${height}%`, opacity: 0.45 + idx * 0.07 }}
                />
              ))}
            </div>
            <p className="mt-2 text-xs text-[#4A635C]">
              按每周 0.5 kg 演示情景估算，完整报告含分周节点与首周行动参考。
            </p>
          </div>
        </section>

        {/* 单一主操作入口 */}
        <section aria-label="开始或继续测评">
          <LandingClient />
        </section>
      </div>

      {/* 底部保存期限与非医疗声明 */}
      <footer className="mt-8 border-t border-[#E2EBE6] pt-5 text-sm leading-relaxed text-[#4A635C] space-y-2">
        <div className="flex items-start gap-2">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <p>
            测评进度与报告仅通过当前浏览器 Cookie 保存 7 天，不支持跨设备恢复；清除 Cookie 后将无法找回。
          </p>
        </div>
        <p className="pl-6">
          本应用仅用于功能演示，请填写虚构数据。测评结果仅供参考，不构成任何医疗或营养诊断建议。
        </p>
      </footer>
    </main>
  );
}
