import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminInstitutionsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Institutions" description="Published institutions exactly as the public API serves them. Create and edit through the data entry forms." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "published institutions", path: "/api/v1/institutions?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
