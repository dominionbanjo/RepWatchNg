import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminAuditLogsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Audit logs" description="The append-only audit trail plus the security-event view (authentication, session, password reset and evidence events)." />
      <div className="mt-6">
        <TokenGate>
          {() => (
            <AdminSectionTable
              endpoints={[
                { label: "audit-logs", path: "/admin/audit-logs?limit=100" },
                { label: "security-events", path: "/admin/audit-logs/security-events?limit=100" },
              ]}
            />
          )}
        </TokenGate>
      </div>
    </main>
  );
}
