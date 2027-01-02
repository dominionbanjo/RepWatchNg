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

export interface ExpenditurePoint {
  label: string;
  proposed: number;
  actual: number;
}

export interface ExpenditureChartProps {
  data: ExpenditurePoint[];
  period: string;
  source: string;
  title?: string;
}

const chartConfig: ChartConfig = {
  proposed: { label: "Budgeted", color: "#3478b9" },
  actual: { label: "Spent", color: "#174c3a" },
};

/** Budgeted against actual spending by category. Amounts are naira. */
function ExpenditureChart({ data, period, source, title = "Budgeted against spent" }: ExpenditureChartProps) {
  return (
    <ChartCard title={title} description="Budgeted and actual spending side by side" period={period} source={source}>
      <ChartContainer config={chartConfig} className="h-64 w-full">
        <BarChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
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
          <Bar dataKey="proposed" fill="var(--color-proposed)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actual" fill="var(--color-actual)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

export { ExpenditureChart };
