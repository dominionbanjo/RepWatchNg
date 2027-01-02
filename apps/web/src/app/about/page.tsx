import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "About RepWatch NG",
  description:
    "What RepWatch NG publishes, where the figures come from, and the rules that keep allegations, observations and verified facts apart.",
};

export default function AboutPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="About RepWatch NG"
        description="A public accountability catalogue for Nigerian budgets, FAAC allocations, contracts, projects and elected officials, across federal, state and local government."
      />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>What is published</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Every figure carries its source, its reporting period and its verification status. Money is
              shown by stage (proposed, approved, revised, awarded, paid) and stages are never added
              together. An allocation is an intergovernmental transfer for the tier and period shown,
              not a project budget.
            </p>
            <p>
              <Link href="/methodology" className="font-medium text-primary underline underline-offset-4">
                Read the methodology
              </Link>{" "}
              for how records are collected, verified and corrected.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>What is never published</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              RepWatch NG publishes only lawfully public information. Personal phone numbers, residential
              addresses, identity documents, exact home coordinates and real-time whereabouts have no
              field to enter through the forms or the API. Contact details shown on official profiles are
              official office contacts drawn from public sources.
            </p>
            <p>
              Private evidence files submitted by citizens stay in private storage and are reachable only
              through short-lived signed URLs issued to staff reviewers. Contact emails from submissions
              are intake data and are never displayed on public pages.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Report and correction</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Anyone can report what they observe on a project, or request a correction to a published
              record. Submissions stay pending until a moderator who is not the submitter approves them,
              and approved corrections keep the earlier value visible in the record history.
            </p>
            <p>
              <Link href="/report-project" className="font-medium text-primary underline underline-offset-4">
                Report a project observation
              </Link>{" "}
              or{" "}
              <Link href="/report-correction" className="font-medium text-primary underline underline-offset-4">
                request a correction
              </Link>
              .
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Data and licence</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Publishers and licence notes are listed on the{" "}
              <Link href="/data-sources" className="font-medium text-primary underline underline-offset-4">
                data sources page
              </Link>
              . Where a dataset licence does not permit redistribution, RepWatch links to the publisher
              instead of copying the content.
            </p>
            <p>
              The public API is documented at{" "}
              <Link href="/api-docs" className="font-medium text-primary underline underline-offset-4">
                API documentation
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
