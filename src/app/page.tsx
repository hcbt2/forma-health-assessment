import Image from "next/image";
import { LandingClient } from "../components/landing/LandingClient";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-6 sm:px-10 sm:py-12">
      <header className="mb-8 flex items-baseline justify-between border-b border-[#D9E6DF] pb-4">
        <span className="text-2xl font-bold tracking-tight">Forma</span>
        <span className="text-sm">健康测评</span>
      </header>
      <div className="grid gap-6 md:grid-cols-2 md:items-center md:gap-10">
        <section className="space-y-4">
          <h1 className="text-4xl font-semibold leading-tight sm:text-5xl">从你的目标开始</h1>
          <p>回答 7 个问题，了解体重差距，找到适合自己的第一步。</p>
        </section>
        <Image className="aspect-[2/1] w-full rounded-2xl object-cover" src="/forma-walk.webp"
          alt="晨光下走向青绿色山丘的步道" width={1500} height={750} priority />
      </div>
      <section className="mt-6 max-w-sm" aria-label="开始或继续测评"><LandingClient /></section>
      <details id="report-example" className="mt-7 max-w-lg border-t border-[#D9E6DF] pt-4 text-sm">
        <summary className="cursor-pointer text-primary">报告示例（虚构数据）</summary>
        <p className="mt-2">身体质量指数 26.12 · 距目标体重 15 kg。</p>
      </details>
      <footer className="mt-7 text-sm text-[#4A635C]">
        请使用虚构数据。测评进度在同一浏览器保留 7 天。结果仅供参考，不构成医疗建议。
      </footer>
    </main>
  );
}
