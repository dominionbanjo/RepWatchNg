"use client";

import { Bar, BarChart, XAxis, YAxis } from "recharts";

import { ChartCard, formatCompactNaira } from "@/components/charts/chart-card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatNaira } from "@/lib/format";

export interface ReportChartPoint {
  label: string;
  value: number;
}

export interface ReportChartProps {
  title: string;
  description: string;
  period: string;
  source: string;
  points: ReportChartPoint[];
  format?: "naira" | "count";
}

const chartConfig: ChartConfig = {
  value: { label: "Published value", color: "#174c3a" },
};

/**
 * Single series bar chart for one analytics report. Only points with a
 * published numeric value are plotted. A missing amount stays missing in
 * the table below the chart and is never drawn as zero.
 */
function ReportChart({ title, description, period, source, points, format = "naira" }: ReportChartProps) {
  const plotted = points.filter((point) => Number.isFinite(point.value));
  if (!plotted.length) return null;
  const tickFormatter = format === "naira" ? formatCompactNaira : (value: number) => String(value);
  return (
    <ChartCard title={title} description={description} period={period} source={source}>
      <ChartContainer config={chartConfig} className="h-64 w-full">
        <BarChart data={plotted} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={tickFormatter} width={64} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value) => (
                  <span className="font-mono tabular-nums">
                    {format === "naira" ? formatNaira(String(value)) : String(value)}
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

export { ReportChart };
