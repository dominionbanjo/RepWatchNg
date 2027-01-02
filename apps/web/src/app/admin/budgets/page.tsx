import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminBudgetsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Budgets" description="Published budgets exactly as the public API serves them, money stages kept separate." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "published budgets", path: "/api/v1/budgets?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
