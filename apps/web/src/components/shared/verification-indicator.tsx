import { BadgeCheck, Landmark, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** The three information states locked by Section 2.3. */
export type VerificationStatus =
  | "OFFICIALLY_PUBLISHED"
  | "INDEPENDENTLY_VERIFIED"
  | "COMMUNITY_REPORTED";

interface VerificationMeta {
  label: string;
  explanation: string;
  icon: LucideIcon;
  variant: "info" | "success" | "warning";
}

const VERIFICATION_META: Record<VerificationStatus, VerificationMeta> = {
  OFFICIALLY_PUBLISHED: {
    label: "Officially published",
    explanation:
      "Taken from an official publication such as a budget document, gazette or procurement portal. RepWatch has not independently checked it.",
    icon: Landmark,
    variant: "info",
  },
  INDEPENDENTLY_VERIFIED: {
    label: "Independently verified",
    explanation:
      "Checked by RepWatch against a second source or evidence, such as a site visit, photograph or document obtained independently of the publisher.",
    icon: BadgeCheck,
    variant: "success",
  },
  COMMUNITY_REPORTED: {
    label: "Community reported",
    explanation:
      "Reported by a member of the public and not yet verified. Treat it as a lead to check, not as established fact.",
    icon: Users,
    variant: "warning",
  },
};

export interface VerificationIndicatorProps {
  status: VerificationStatus | string;
  /** Hide the text label and show the icon only (the tooltip still explains). */
  iconOnly?: boolean;
  className?: string;
}

/**
 * Verification badge with its explanation (Section 7.7 rule 5: every
 * verification badge has an explanation). Hover or focus reveals the
 * tooltip; screen readers get the explanation as the badge title.
 */
function VerificationIndicator({ status, iconOnly = false, className }: VerificationIndicatorProps) {
  const meta = VERIFICATION_META[status as VerificationStatus];
  if (!meta) {
    return (
      <Badge variant="outline" className={className}>
        {status}
      </Badge>
    );
  }
  const Icon = meta.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={cn("inline-flex", className)} aria-label={meta.explanation}>
          <Badge variant={meta.variant}>
            <Icon aria-hidden="true" />
            {iconOnly ? <span className="sr-only">{meta.label}</span> : meta.label}
          </Badge>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <span className="font-semibold">{meta.label}. </span>
        {meta.explanation}
      </TooltipContent>
    </Tooltip>
  );
}

export { VERIFICATION_META, VerificationIndicator };
