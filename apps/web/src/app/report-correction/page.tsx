import type { Metadata } from "next";
import { CorrectionForm } from "@/components/forms/correction-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Request a correction",
  description:
    "Suggest a correction to a published record. Approved corrections keep the earlier value in history.",
  alternates: { canonical: "/report-correction" },
  openGraph: {
    title: "Request a correction | RepWatch NG",
    description:
      "Suggest a correction to a published record. Approved corrections keep the earlier value in history.",
    url: "/report-correction",
  },
};

export default async function ReportCorrectionPage({
  searchParams,
}: {
  searchParams: Promise<{ recordType?: string; reference?: string }>;
}) {
  const params = await searchParams;

  return (
    <main className="mx-auto w-full max-w-3xl px-6 pb-16 pt-8">
      <PageHeader
        title="Request a correction"
        description="Flag a wrong figure, name, date or location on a published record. Look the record up first so we show you the published value. Corrections queue for a moderator, and an approved correction keeps the original published value visible in the record history."
      />
      <Card className="mt-6">
        <CardContent className="pt-6">
          <CorrectionForm
            initialRecordType={params.recordType ?? ""}
            initialReference={params.reference ?? ""}
          />
        </CardContent>
      </Card>
    </main>
  );
}
