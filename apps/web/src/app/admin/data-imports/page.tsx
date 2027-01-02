import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminDataImportsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Data imports" description="Recent import jobs with run history. Scheduled and manual runs share this list; overlapping scheduled runs are locked out in the worker." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "import jobs", path: "/admin/imports?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
