"use client";

import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const placeholderData = [
  { label: "Scaffold", value: 0 },
  { label: "Placeholder", value: 0 },
  { label: "Series", value: 0 },
];

/** Scaffold-only Recharts placeholder. No domain data. Stage 6 and 7 tasks own charts. */
export function ScaffoldChart() {
  return (
    <div data-testid="scaffold-chart" className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={placeholderData} aria-label="Placeholder chart (scaffold only)">
          <XAxis dataKey="label" />
          <YAxis />
          <Tooltip />
          <Line type="monotone" dataKey="value" stroke="#174C3A" strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
