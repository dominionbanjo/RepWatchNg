import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminAllocationsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Allocations" description="Published FAAC allocations exactly as the public API serves them. An allocation is a transfer, not a project budget." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "published allocations", path: "/api/v1/allocations?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
