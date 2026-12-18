import { SubmissionLookup } from "@/components/forms/submission-lookup";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";

export const dynamic = "force-dynamic";

export default function SubmissionLookupPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 pb-16 pt-8">
      <PageHeader
        title="Track a submission"
        description="Enter the reference number you received when you sent a citizen project report or a correction request. The status page shows progress without exposing contact details."
      />
      <Card className="mt-6">
        <CardContent className="pt-6">
          <SubmissionLookup />
        </CardContent>
      </Card>
    </main>
  );
}
