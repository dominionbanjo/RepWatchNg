"use client";

import { Area, AreaChart, XAxis, YAxis } from "recharts";

import { ChartCard, formatCompactNaira } from "@/components/charts/chart-card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatNaira } from "@/lib/format";

export interface ContractsOverTimePoint {
  period: string;
  /** Total awarded value for the period, in naira. */
  awardValue: number;
}

export interface ContractsOverTimeChartProps {
  data: ContractsOverTimePoint[];
  period: string;
  source: string;
  title?: string;
}

const chartConfig: ChartConfig = {
  awardValue: { label: "Awarded value", color: "#174c3a" },
};

/** Contract award values over time. Award value is its own money stage. */
function ContractsOverTimeChart({ data, period, source, title = "Contract awards over time" }: ContractsOverTimeChartProps) {
  return (
    <ChartCard title={title} description="Total contract award value per period" period={period} source={source}>
      <ChartContainer config={chartConfig} className="h-64 w-full">
        <AreaChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="period" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} tickFormatter={formatCompactNaira} width={64} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value) => (
                  <span className="font-mono tabular-nums">{formatNaira(String(value))}</span>
                )}
              />
            }
          />
          <Area
            type="monotone"
            dataKey="awardValue"
            stroke="var(--color-awardValue)"
            fill="var(--color-awardValue)"
            fillOpacity={0.15}
            strokeWidth={2}
          />
        </AreaChart>
      </ChartContainer>
    </ChartCard>
  );
}

export { ContractsOverTimeChart };
