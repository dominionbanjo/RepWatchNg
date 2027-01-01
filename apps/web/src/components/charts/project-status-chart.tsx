"use client";

import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts";

import { ChartCard } from "@/components/charts/chart-card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

export interface ProjectStatusPoint {
  status: string;
  count: number;
}

export interface ProjectStatusChartProps {
  data: ProjectStatusPoint[];
  period: string;
  source: string;
  title?: string;
}

const STATUS_COLORS: Record<string, string> = {
  COMPLETED: "#16834a",
  ONGOING: "#174c3a",
  AWARDED: "#3478b9",
  PROCUREMENT: "#3478b9",
  BUDGETED: "#68776f",
  DELAYED: "#b7791f",
  ABANDONED: "#c43d3d",
  PROPOSED: "#68776f",
  UNVERIFIED: "#b7791f",
};

const chartConfig: ChartConfig = {
  count: { label: "Projects", color: "#174c3a" },
};

/** Project counts by lifecycle status. */
function ProjectStatusChart({ data, period, source, title = "Projects by status" }: ProjectStatusChartProps) {
  return (
    <ChartCard title={title} description="Tracked projects grouped by delivery status" period={period} source={source}>
      <ChartContainer config={chartConfig} className="h-64 w-full">
        <BarChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="status" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={40} />
          <ChartTooltip content={<ChartTooltipContent hideLabel />} />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {data.map((point) => (
              <Cell key={point.status} fill={STATUS_COLORS[point.status] ?? "#174c3a"} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

export { ProjectStatusChart };
