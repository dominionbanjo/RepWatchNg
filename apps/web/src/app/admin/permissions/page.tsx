import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminPermissionsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Permissions" description="Permission keys, including which ones also require a geographic scope." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "permissions", path: "/admin/permissions" }]} />}</TokenGate>
      </div>
    </main>
  );
}
