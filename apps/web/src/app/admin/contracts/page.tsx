import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminContractsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Contracts" description="Published contracts exactly as the public API serves them, award values kept apart from payments." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "published contracts", path: "/api/v1/contracts?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
