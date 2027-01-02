import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminDataSourcesPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Data sources and health" description="Per-source schedule, last success and failure, freshness and stale flags. Configure sources in the data entry forms." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "source health", path: "/admin/sources/health" }]} />}</TokenGate>
      </div>
    </main>
  );
}
