import { CalendarDays, Database } from "lucide-react";
import * as React from "react";

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Compact naira axis labels, for example ₦1.2bn or ₦850m. */
export function formatCompactNaira(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `₦${(value / 1_000_000_000).toFixed(1)}bn`;
  if (abs >= 1_000_000) return `₦${(value / 1_000_000).toFixed(0)}m`;
  if (abs >= 1_000) return `₦${(value / 1_000).toFixed(0)}k`;
  return `₦${value}`;
}

export interface ChartCardProps {
  title: string;
  description?: string;
  /** Reporting period shown in the footer. Required by Section 7.7 rule 4. */
  period: string;
  /** Source shown in the footer. Required by Section 7.7 rule 4. */
  source: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Chart frame that enforces the footer rule: every financial chart
 * shows its period and source (Section 7.7 rule 4).
 */
function ChartCard({ title, description, period, source, children, className }: ChartCardProps) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
      <CardFooter className="gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
          Period: {period}
        </span>
        <span className="inline-flex items-center gap-1">
          <Database className="h-3.5 w-3.5" aria-hidden="true" />
          Source: {source}
        </span>
      </CardFooter>
    </Card>
  );
}

export { ChartCard };
