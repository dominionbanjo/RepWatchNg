import type { Metadata } from "next";
import { ProjectReportForm } from "@/components/forms/project-report-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { fetchJson } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Report a project",
  description:
    "Submit a citizen observation about a project, with optional evidence. Nothing publishes before moderation.",
  alternates: { canonical: "/report-project" },
  openGraph: {
    title: "Report a project | RepWatch NG",
    description:
      "Submit a citizen observation about a project, with optional evidence. Nothing publishes before moderation.",
    url: "/report-project",
  },
};

interface GeoState {
  id: string;
  name: string;
  slug: string;
}

export default async function ReportProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; projectSlug?: string }>;
}) {
  const params = await searchParams;
  const states = (await fetchJson<GeoState[]>("/geo/states")) ?? [];
  const initialProjectName = params.project ?? "";
  const initialProjectSlug = params.projectSlug ?? "";

  return (
    <main className="mx-auto w-full max-w-3xl px-6 pb-16 pt-8">
      <PageHeader
        title="Report what you observed"
        description="Tell RepWatch NG what you saw at a public project: work ongoing, apparently completed, stopped, or not found at the stated location. Reports are saved as pending and publish nothing until a moderator approves them. You get a reference number to track the report."
      />
      <Card className="mt-6">
        <CardContent className="pt-6">
          <ProjectReportForm
            states={states}
            initialProjectName={initialProjectName}
            initialProjectSlug={initialProjectSlug}
          />
        </CardContent>
      </Card>
    </main>
  );
}
