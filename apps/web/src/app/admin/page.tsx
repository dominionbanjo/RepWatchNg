import Link from "next/link";

import { ModeratorDashboard } from "@/components/admin/moderator-dashboard";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

/**
 * Moderator dashboard (Section 6.3). Client page because the staff
 * token lives in this tab only; the server still enforces role,
 * scope, MFA and no-self-approval on every request.
 */
export default function AdminDashboardPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Moderator dashboard"
        description="Pending submissions, verification queues, failed imports, sources needing attention, duplicates and recent moderator activity, scoped to your assigned states and LGAs."
      />
      <p className="mt-2 text-sm">
        <Link href="/admin/forms" className="font-medium text-primary underline underline-offset-4">
          Open the admin data entry forms
        </Link>
      </p>
      <div className="mt-6">
        <TokenGate>{() => <ModeratorDashboard />}</TokenGate>
      </div>
    </main>
  );
}
