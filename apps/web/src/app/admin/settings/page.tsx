import { AdminSettings } from "@/components/admin/admin-settings";
import { TokenGate } from "@/components/admin/token-gate";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function AdminSettingsPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title="Settings" description="Your account, authenticator enrolment and live sessions. Revoke a lost session here or from the sign-in page." />
      <div className="mt-6">
        <TokenGate>{() => <AdminSettings />}</TokenGate>
      </div>
    </main>
  );
}
