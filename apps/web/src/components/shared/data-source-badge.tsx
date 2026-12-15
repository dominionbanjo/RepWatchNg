import { Database, ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface DataSourceBadgeProps {
  /** Publisher or dataset name exactly as published. */
  sourceName: string;
  /** Optional channel, for example "PDF budget book" or "OCDS API". */
  sourceType?: string;
  /** Optional link to the source document or dataset page. */
  href?: string;
  className?: string;
}

/**
 * Provenance chip for a figure or record (every public figure needs its
 * source). Renders the publisher name with the channel in a tooltip,
 * and links out when the source document URL is known.
 */
function DataSourceBadge({ sourceName, sourceType, href, className }: DataSourceBadgeProps) {
  const badge = (
    <Badge variant="outline" className={cn("font-normal", className)}>
      <Database aria-hidden="true" className="text-muted-foreground" />
      <span className="max-w-44 truncate">{sourceName}</span>
      {href ? <ExternalLink aria-hidden="true" className="text-muted-foreground" /> : null}
    </Badge>
  );
  const detail = sourceType ? `${sourceName} (${sourceType})` : sourceName;
  const content = href ? (
    <a href={href} target="_blank" rel="noreferrer" aria-label={`Source: ${detail} (opens in a new tab)`}>
      {badge}
    </a>
  ) : (
    badge
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>{content}</TooltipTrigger>
      <TooltipContent>Source: {detail}</TooltipContent>
    </Tooltip>
  );
}

export { DataSourceBadge };
