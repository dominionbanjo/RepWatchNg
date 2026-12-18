import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { fetchResult } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface PublishedReportDetail {
  slug: string;
  title: string;
  summary: string;
  body: string;
  methodologyNote?: string | null;
  coverageStatement?: string | null;
  relatedRefs?: string[];
  publishedAt: string | null;
}

/** One published analytical report with methodology and coverage. */
export default async function PublishedReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: report } = await fetchResult<PublishedReportDetail>(`/published-reports/${encodeURIComponent(slug)}`);
  if (status === 404) notFound();
  if (!report) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Report unavailable" description="This report could not be loaded. Reload to try again." />
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title={report.title} description={report.summary} />
      {report.publishedAt ? (
        <p className="mt-2 text-sm text-muted-foreground">Published {formatDate(report.publishedAt)}</p>
      ) : null}
      <Card className="mt-6">
        <CardContent className="space-y-4 pt-6">
          {report.body.split(/\n{2,}/).map((paragraph, index) => (
            <p key={index} className="text-sm leading-6 text-foreground">{paragraph}</p>
          ))}
        </CardContent>
      </Card>
      {report.methodologyNote ? (
        <Card className="mt-6">
          <CardHeader><CardTitle className="text-base">Methodology</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground">{report.methodologyNote}</p></CardContent>
        </Card>
      ) : null}
      {report.coverageStatement ? (
        <Card className="mt-6">
          <CardHeader><CardTitle className="text-base">Coverage</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground">{report.coverageStatement}</p></CardContent>
        </Card>
      ) : null}
    </main>
  );
}
