import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { fetchJson } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Analytical reports",
  description:
    "Published RepWatch analytical reports with methodology and coverage statements.",
  alternates: { canonical: "/published-reports" },
  openGraph: {
    title: "Analytical reports | RepWatch NG",
    description:
      "Published RepWatch analytical reports with methodology and coverage statements.",
    url: "/published-reports",
  },
};

interface PublishedReportSummary {
  slug: string;
  title: string;
  summary: string;
  coverageStatement?: string | null;
  publishedAt: string | null;
  relatedRefs?: unknown;
  href: string;
}

/** Public analytical reports: published records only, never drafts. */
export default async function PublishedReportsPage() {
  const reports = await fetchJson<PublishedReportSummary[]>("/published-reports");
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Published analytical reports"
        description="RepWatch NG analysis with its methodology note and coverage statement. Drafts are never listed here."
      />
      {reports === null ? (
        <div className="mt-6">
          <ErrorState title="Reports unavailable" description="Published reports could not be loaded. Reload to try again." />
        </div>
      ) : reports.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground" role="status">
          No analytical report has been published yet.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {reports.map((report) => (
            <Card key={report.slug}>
              <CardHeader>
                <CardTitle className="text-base">
                  <Link href={`/published-reports/${report.slug}`} className="text-primary underline underline-offset-4">
                    {report.title}
                  </Link>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{report.summary}</p>
                {report.publishedAt ? (
                  <p className="mt-2 text-xs text-muted-foreground">Published {formatDate(report.publishedAt)}</p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
