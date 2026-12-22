"use client";

import { useState, type KeyboardEvent } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CheckCircle2, ChevronLeft, ChevronRight, TrendingUp } from "lucide-react";

type CurvePoint = {
  date: string;
  weightKg: number;
};

type TrendChartProps = {
  curve: CurvePoint[];
  deltaKg: number;
  targetDate: string;
};

function formatWeight(weightKg: number): string {
  return Number.isInteger(weightKg) ? `${weightKg} kg` : `${weightKg.toFixed(1)} kg`;
}

function formatWeekLabel(index: number, total: number): string {
  if (index === 0) return "起点（第 0 周）";
  if (index === total - 1) return `预计达标日（第 ${index} 节点）`;
  return `第 ${index} 周`;
}

function formatShortDate(isoDate: string): string {
  // YYYY-MM-DD -> MM-DD for compact axis labels
  return isoDate.slice(5);
}

export function TrendChart({ curve, deltaKg, targetDate }: TrendChartProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const safeIndex = Math.min(Math.max(selectedIndex, 0), Math.max(curve.length - 1, 0));
  const isMaintain = curve.length === 1;

  if (isMaintain) {
    const point = curve[0];
    return (
      <section
        aria-label="每周变化趋势图"
        data-testid="trend-chart-section"
        className="rounded-2xl border border-[#D9E6DF] bg-white p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="text-lg font-bold text-ink">每周变化趋势图</h2>
          </div>
          <span
            data-testid="maintain-target-badge"
            className="inline-flex items-center gap-1 rounded-full border border-[#CBE4D8] bg-selected px-3 py-1 text-xs font-semibold text-primary"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>已达到目标</span>
          </span>
        </div>

        <div className="mt-5 rounded-2xl border border-[#E5EFEA] bg-[#FAFAF7] p-5">
          <div className="flex flex-col items-center justify-center py-4 text-center">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full bg-selected text-primary"
              aria-hidden="true"
            >
              <span className="h-3.5 w-3.5 rounded-full bg-primary" />
            </div>
            <p className="mt-3 text-2xl font-bold text-ink tabular-nums">
              {formatWeight(point.weightKg)}
            </p>
            <p className="mt-1 text-sm text-[#4A635C] tabular-nums">
              参考日期：{point.date}（当前体重与目标体重一致）
            </p>
          </div>
          <p className="mt-2 text-center text-sm leading-relaxed text-[#4A635C]">
            你的目标是维持当前体重，当前已达到目标（差值 0 kg），无需生成变化折线。保持规律饮食与运动即可。
          </p>
        </div>
      </section>
    );
  }

  const startPoint = curve[0];
  const endPoint = curve[curve.length - 1];
  const activePoint = curve[safeIndex];
  const changeFromStart = Number((activePoint.weightKg - startPoint.weightKg).toFixed(1));
  const remainingToTarget = Number((endPoint.weightKg - activePoint.weightKg).toFixed(1));

  const weights = curve.map((p) => p.weightKg);
  const minWeight = Math.floor(Math.min(...weights) - 1);
  const maxWeight = Math.ceil(Math.max(...weights) + 1);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, curve.length - 1));
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSelectedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setSelectedIndex(curve.length - 1);
    }
  };

  const describeActiveSummary = () => {
    if (safeIndex === 0) {
      return `起始参考体重 ${formatWeight(activePoint.weightKg)}，目标变化 ${deltaKg > 0 ? `+${deltaKg}` : deltaKg} kg。`;
    }
    if (safeIndex === curve.length - 1) {
      return `按每周 0.5 kg 独立线性情景，预计于 ${targetDate} 达到目标体重 ${formatWeight(endPoint.weightKg)}。`;
    }
    const changeText =
      changeFromStart === 0
        ? "与起点持平"
        : changeFromStart < 0
          ? `较起点减少 ${Math.abs(changeFromStart).toFixed(1)} kg`
          : `较起点增加 ${Math.abs(changeFromStart).toFixed(1)} kg`;
    const remainText =
      remainingToTarget === 0
        ? "已达目标体重"
        : `距离目标还差 ${Math.abs(remainingToTarget).toFixed(1)} kg`;
    return `${changeText}，${remainText}。`;
  };

  return (
    <section
      aria-label="每周变化趋势图"
      data-testid="trend-chart-section"
      className="rounded-2xl border border-[#D9E6DF] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="text-lg font-bold text-ink">每周变化趋势图</h2>
          </div>
          <p className="mt-1 text-sm text-[#4A635C] tabular-nums">
            起止日期：{startPoint.date} 至 {targetDate} · 单位：kg · 共 {curve.length} 个参考节点
          </p>
        </div>
        <span className="rounded-full bg-[#F2F6F4] px-2.5 py-1 text-xs font-medium text-[#4A635C]">
          每周 0.5 kg 线性情景
        </span>
      </div>

      {/* Selected Node Live Summary */}
      <div
        aria-live="polite"
        data-testid="trend-selected-summary"
        className="mt-4 flex flex-col gap-2 rounded-xl border border-[#CBE4D8] bg-selected/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p className="text-xs font-semibold text-primary">
            {formatWeekLabel(safeIndex, curve.length)}
          </p>
          <p className="mt-0.5 text-base font-bold text-ink tabular-nums">
            <span data-testid="trend-selected-date">{activePoint.date}</span>
            <span className="mx-2 text-[#4A635C]">·</span>
            <span data-testid="trend-selected-weight">{formatWeight(activePoint.weightKg)}</span>
          </p>
        </div>
        <p className="text-sm text-[#2A4A42]">{describeActiveSummary()}</p>
      </div>

      {/* Recharts Interactive Line Chart */}
      <div
        role="region"
        aria-label="体重预测折线图，可使用左右方向键切换周节点"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="mt-4 h-[260px] w-full rounded-xl border border-[#E8F0EC] bg-[#FAFAF7] p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:h-[300px] sm:p-3"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={curve}
            margin={{ top: 14, right: 16, left: -8, bottom: 8 }}
            onClick={(state) => {
              const idx = typeof state?.activeTooltipIndex === "number" ? state.activeTooltipIndex : -1;
              if (idx >= 0 && idx < curve.length) setSelectedIndex(idx);
            }}
            onMouseMove={(state) => {
              const idx = typeof state?.activeTooltipIndex === "number" ? state.activeTooltipIndex : -1;
              if (idx >= 0 && idx < curve.length) setSelectedIndex(idx);
            }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#E3ECE7" />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fill: "#4A635C", fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: "#D9E6DF" }}
              minTickGap={28}
            />
            <YAxis
              domain={[minWeight, maxWeight]}
              unit=" kg"
              tick={{ fill: "#4A635C", fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: "#D9E6DF" }}
              width={56}
            />
            <Tooltip
              formatter={(value) => [`${Number(value).toFixed(1)} kg`, "预测体重"]}
              labelFormatter={(label) => `日期：${String(label)}`}
              contentStyle={{
                borderRadius: "12px",
                border: "1px solid #CBE4D8",
                backgroundColor: "#FFFFFF",
                color: "#172D28",
                fontSize: "13px",
              }}
            />
            <Line
              type="linear"
              dataKey="weightKg"
              stroke="#116552"
              strokeWidth={2.5}
              dot={{ r: 3, fill: "#116552", strokeWidth: 0 }}
              activeDot={{ r: 6, fill: "#116552", stroke: "#E1F3EB", strokeWidth: 3 }}
              isAnimationActive={false}
            />
            <ReferenceDot
              x={activePoint.date}
              y={activePoint.weightKg}
              r={6}
              fill="#116552"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Accessible Step & Keyboard Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="上一个周节点"
            disabled={safeIndex === 0}
            onClick={() => setSelectedIndex((prev) => Math.max(prev - 1, 0))}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#D9E6DF] bg-white px-3 text-sm font-medium text-ink hover:bg-[#F2F6F4] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>上一节点</span>
          </button>
          <button
            type="button"
            aria-label="下一个周节点"
            disabled={safeIndex === curve.length - 1}
            onClick={() => setSelectedIndex((prev) => Math.min(prev + 1, curve.length - 1))}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#D9E6DF] bg-white px-3 text-sm font-medium text-ink hover:bg-[#F2F6F4] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span>下一节点</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-[#4A635C]">
          提示：点击图表或使用方向键 / 上下节点按钮逐周查看（仅展示线性演示情景，不含统计置信区间）。
        </p>
      </div>
    </section>
  );
}
