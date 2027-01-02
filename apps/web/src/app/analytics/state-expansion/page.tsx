import Link from "next/link";

import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { fetchJson, type StateExpansionView } from "@/lib/analytics-api";

/**
 * State expansion page (Stage 12 member 2). Every state lists its four
 * dataset kinds with the configured source, licence note, update schedule
 * and last collection date. States with no configured source or no
 * records show explicit gaps on this page.
 */
export default async function StateExpansionPage() {
  const expansion = await fetchJson<StateExpansionView>("/analytics/state-expansion");
  const states = expansion?.states ?? [];

  return (
    <main className="mx-auto w-full max-w-[1440px] space-y-8 px-6 py-12">
      <PageHeader
        title="State expansion coverage"
        description="State budgets, state contracts, LGA budgets and ward level projects are rolled out state by state, each from its own source. This page shows, for every state, what is configured, what has been collected, and where the gaps are."
      />
      <p className="text-sm">
        Back to{" "}
        <Link href="/analytics" className="font-medium text-primary underline underline-offset-4">
          analytics reports
        </Link>
        .
      </p>

      {!expansion ? (
        <Card>
          <CardHeader>
            <CardTitle>State coverage unavailable</CardTitle>
            <CardDescription>
              The analytics API could not be reached, so no state coverage is shown. Each state dataset will appear here with its
              source, licence note and last collection date once the API is reachable.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <p className="max-w-4xl text-sm text-muted-foreground">{expansion.onboardingNote}</p>
          <p className="text-sm text-muted-foreground">
            Configured states so far:{" "}
            {expansion.configuredStates.length ? expansion.configuredStates.join(", ") : "none yet"}. Every other state below is
            an explicit gap awaiting its own source configuration.
          </p>
          {states.map((statePage) => (
            <section key={statePage.state.slug} id={statePage.state.slug} className="space-y-3">
              <div>
                <h2 className="text-xl font-semibold text-foreground">
                  {statePage.state.name}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    ({statePage.state.code}) · {statePage.configured ? "source configured" : "no source configured yet"}
                  </span>
                </h2>
                <p className="mt-1 text-sm">
                  <Link
                    href={`/explore/states/${statePage.state.slug}`}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    {statePage.state.name} explorer page
                  </Link>
                </p>
                {!statePage.hasAnyPublishedData ? (
                  <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                    No published state datasets for {statePage.state.name} are held in RepWatch yet. The gaps below are explicit:
                    nothing here is presented as zero published data.
                  </p>
                ) : null}
              </div>
              <div className="overflow-x-auto rounded-xl border border-border">
                <Table className="min-w-[900px]">
                  <caption className="sr-only">Datasets for {statePage.state.name}</caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Dataset</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Licence note</TableHead>
                      <TableHead>Update schedule</TableHead>
                      <TableHead>Last collected</TableHead>
                      <TableHead>Records held</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statePage.datasets.map((dataset) => (
                      <TableRow key={dataset.dataset}>
                        <TableCell>
                          {dataset.label}
                          {dataset.dataset === "ward-projects" && dataset.wardLevelRecordCount !== undefined
                            ? ` (${dataset.wardLevelRecordCount} at ward level)`
                            : ""}
                        </TableCell>
                        <TableCell>
                          {dataset.source ? (
                            <>
                              {dataset.source.name}
                              <span className="block text-xs text-muted-foreground">
                                {dataset.source.publisherName} · {dataset.source.connectorKey} · live fetching{" "}
                                {dataset.source.liveFetchEnabled ? "enabled" : "off until the licence check is recorded"}
                              </span>
                            </>
                          ) : (
                            "No source configured yet"
                          )}
                        </TableCell>
                        <TableCell>{dataset.source?.licenceNote ?? "Not recorded until a source is configured"}</TableCell>
                        <TableCell>{dataset.source?.updateSchedule ?? "Not recorded until a source is configured"}</TableCell>
                        <TableCell>{dataset.source ? formatDate(dataset.source.lastCollectedAt) : "Not published"}</TableCell>
                        <TableCell>
                          {dataset.recordCount}
                          {dataset.gapNote ? <span className="block text-xs text-muted-foreground">{dataset.gapNote}</span> : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
