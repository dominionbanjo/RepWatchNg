import { AdminSectionTable } from "@/components/admin/admin-section-table";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminProjectsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Projects" description="Published projects exactly as the public API serves them, funding and implementing institutions kept separate." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSectionTable endpoints={[{ label: "published projects", path: "/api/v1/projects?limit=50" }]} />}</TokenGate>
      </div>
    </main>
  );
}
