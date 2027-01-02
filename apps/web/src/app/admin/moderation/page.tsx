import { ModeratorDashboard } from "@/components/admin/moderator-dashboard";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

/**
 * Moderation queue (Section 13 admin). The dashboard component owns
 * the seven-tab queue and side-by-side review; this named route is
 * the stable bookmark for moderators.
 */
export default function AdminModerationPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Moderation"
        description="Citizen reports, corrections, import reviews and verification work, scoped to your assigned states and LGAs. Nobody approves their own submission."
      />
      <div className="mt-6">
        <TokenGate>{() => <ModeratorDashboard />}</TokenGate>
      </div>
    </main>
  );
}
