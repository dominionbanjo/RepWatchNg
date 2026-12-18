"use client";

import { Cell, Pie, PieChart } from "recharts";

import { ChartCard, formatCompactNaira } from "@/components/charts/chart-card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatNaira } from "@/lib/format";

export interface BudgetBreakdownSlice {
  name: string;
  value: number;
}

export interface BudgetBreakdownChartProps {
  data: BudgetBreakdownSlice[];
  period: string;
  source: string;
  title?: string;
}

const SLICES = ["primary", "success", "info", "warning", "destructive"] as const;
const SLICE_COLORS: Record<(typeof SLICES)[number], string> = {
  primary: "#174c3a",
  success: "#16834a",
  info: "#3478b9",
  warning: "#b7791f",
  destructive: "#c43d3d",
};

/** Budget composition donut. Values are naira amounts per slice. */
function BudgetBreakdownChart({ data, period, source, title = "Budget breakdown" }: BudgetBreakdownChartProps) {
  const config: ChartConfig = Object.fromEntries(
    data.map((slice, index) => [
      slice.name,
      { label: slice.name, color: SLICE_COLORS[SLICES[index % SLICES.length]] },
    ]),
  );
  return (
    <ChartCard title={title} description="Share of the approved budget by category" period={period} source={source}>
      <ChartContainer config={config} className="mx-auto aspect-square max-h-72">
        <PieChart>
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value) => (
                  <span className="font-mono tabular-nums">{formatNaira(String(value))}</span>
                )}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85}>
            {data.map((slice, index) => (
              <Cell
                key={slice.name}
                fill={SLICE_COLORS[SLICES[index % SLICES.length]]}
                stroke="var(--color-border)"
              />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <span className="sr-only">
        Top slice: {data[0] ? `${data[0].name} ${formatCompactNaira(data[0].value)}` : "no data"}
      </span>
    </ChartCard>
  );
}

export { BudgetBreakdownChart };
