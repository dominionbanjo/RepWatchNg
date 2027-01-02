import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { fetchJson } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Data sources",
  description:
    "Publishers RepWatch NG draws from, with licence notes and coverage for every dataset on the site.",
};

interface SourceRow {
  id: string;
  slug: string;
  name: string;
  publisher: string;
  sourceUrl: string | null;
  sourceType: string;
  licenceName: string | null;
  licenceNote: string | null;
  coveragePeriod: string | null;
}

export default async function SourcesPage() {
  const result = await fetchJson<{ data: SourceRow[] }>("/api/v1/sources?limit=100");

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Data sources"
        description="Every publisher RepWatch NG draws from, with its licence note and coverage. Figures on this site always name the source they came from."
      />
      {!result ? (
        <div className="mt-8">
          <ErrorState title="Sources unavailable" description="The source list could not be loaded. Reload to try again." />
        </div>
      ) : result.data.length === 0 ? (
        <Card className="mt-8"><CardContent className="py-8 text-sm text-muted-foreground">No published source yet.</CardContent></Card>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {result.data.map((source) => (
            <Card key={source.id}>
              <CardContent className="space-y-2 py-4 text-sm">
                <p className="font-medium">{source.name}</p>
                <dl className="space-y-1 text-muted-foreground">
                  <div className="flex gap-2"><dt className="font-medium text-foreground">Publisher</dt><dd>{source.publisher}</dd></div>
                  <div className="flex gap-2"><dt className="font-medium text-foreground">Type</dt><dd>{source.sourceType}</dd></div>
                  {source.licenceName ? (
                    <div className="flex gap-2"><dt className="font-medium text-foreground">Licence</dt><dd>{source.licenceName}</dd></div>
                  ) : null}
                  {source.coveragePeriod ? (
                    <div className="flex gap-2"><dt className="font-medium text-foreground">Coverage</dt><dd>{source.coveragePeriod}</dd></div>
                  ) : null}
                  {source.sourceUrl ? (
                    <div className="flex gap-2"><dt className="font-medium text-foreground">Publisher site</dt><dd><a className="underline underline-offset-2" href={source.sourceUrl} target="_blank" rel="noreferrer">{source.sourceUrl}</a></dd></div>
                  ) : null}
                </dl>
                {source.licenceNote ? <p className="text-muted-foreground">{source.licenceNote}</p> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
