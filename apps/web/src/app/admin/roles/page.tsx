import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminRolesPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Roles" description="The role catalogue behind every staff permission decision." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "roles", path: "/admin/roles" }]} />}</TokenGate>
      </div>
    </main>
  );
}
