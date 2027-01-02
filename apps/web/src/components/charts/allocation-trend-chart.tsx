"use client";

import { Line, LineChart, XAxis, YAxis } from "recharts";

import { ChartCard, formatCompactNaira } from "@/components/charts/chart-card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatNaira } from "@/lib/format";

export interface AllocationTrendPoint {
  period: string;
  amount: number;
}

export interface AllocationTrendChartProps {
  data: AllocationTrendPoint[];
  period: string;
  source: string;
  title?: string;
}

const chartConfig: ChartConfig = {
  amount: { label: "Allocation", color: "#174c3a" },
};

/** FAAC-style allocation trend over reporting periods. Amounts are naira. */
function AllocationTrendChart({ data, period, source, title = "Allocations over time" }: AllocationTrendChartProps) {
  return (
    <ChartCard title={title} description="Total allocations received per period" period={period} source={source}>
      <ChartContainer config={chartConfig} className="h-64 w-full">
        <LineChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="period" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickFormatter={formatCompactNaira}
            width={64}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(value) => (
                  <span className="font-mono tabular-nums">{formatNaira(String(value))}</span>
                )}
              />
            }
          />
          <Line
            type="monotone"
            dataKey="amount"
            stroke="var(--color-amount)"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ChartContainer>
    </ChartCard>
  );
}

export { AllocationTrendChart };
