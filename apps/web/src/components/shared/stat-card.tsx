import type { LucideIcon } from "lucide-react";
import * as React from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface StatCardProps {
  title: string;
  /** Already formatted value, for example a Money element or a count. */
  value: React.ReactNode;
  icon?: LucideIcon;
  description?: string;
  /**
   * When set, the whole card is a link to the filtered records behind
   * the statistic (Section 7.7 rule 1: clicking a statistic opens the
   * corresponding filtered records).
   */
  href?: string;
  className?: string;
}

function StatCard({ title, value, icon: Icon, description, href, className }: StatCardProps) {
  const body = (
    <Card
      className={cn(
        "h-full",
        href && "transition-colors hover:border-primary/40 hover:bg-accent/40",
        className,
      )}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        {Icon ? <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> : null}
      </CardHeader>
      <CardContent>
        <div className="font-mono text-2xl font-semibold tabular-nums text-foreground">{value}</div>
        {description ? (
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </CardContent>
    </Card>
  );
  if (!href) return body;
  return (
    <a
      href={href}
      className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={`${title}: ${typeof value === "string" || typeof value === "number" ? value : "view records"}`}
    >
      {body}
    </a>
  );
}

export { StatCard };
