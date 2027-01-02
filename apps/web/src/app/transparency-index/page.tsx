import type { Metadata } from "next";
import { TRANSPARENCY_INDEX_DISCLAIMER, TRANSPARENCY_INDEX_METHOD, TRANSPARENCY_INDEX_WEIGHTS } from "@repwatch/shared";
import Link from "next/link";

import { ChallengeForm } from "@/components/analytics/challenge-form";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { fetchJson, type TransparencyIndexView } from "@/lib/analytics-api";

/**
 * Public Information Transparency Index page (Section 11 closing note).
 * The page states plainly that the index measures published information
 * only, shows the six weights, links the method, withholds scores below
 * the coverage floor, and offers a challenge route per jurisdiction.
 */
export const metadata: Metadata = {
  title: "Transparency Index",
  description:
    "State and federal transparency scores with published weights, component evidence and a challenge route.",
  alternates: { canonical: "/transparency-index" },
  openGraph: {
    title: "Transparency Index | RepWatch NG",
    description:
      "State and federal transparency scores with published weights, component evidence and a challenge route.",
    url: "/transparency-index",
  },
};

export default async function TransparencyIndexPage() {
  const index = await fetchJson<TransparencyIndexView>("/analytics/transparency-index");
  const jurisdictions = index?.jurisdictions ?? [];

  return (
    <main className="mx-auto w-full max-w-[1440px] space-y-8 px-6 py-12">
      <PageHeader
        title="Public Information Transparency Index"
        description="How much budget, implementation, procurement, allocation and project information is published, and how recent it is. Nothing more than that."
      />

      <div className="rounded-xl border border-border bg-surface p-6">
        <p className="font-medium text-foreground">What this index measures</p>
        <p className="mt-2 max-w-4xl text-sm text-muted-foreground">{TRANSPARENCY_INDEX_DISCLAIMER}</p>
        <p className="mt-4 text-sm">
          See also the{" "}
          <Link href="/analytics" className="font-medium text-primary underline underline-offset-4">
            analytics reports
          </Link>{" "}
          and{" "}
          <Link href="/analytics/state-expansion" className="font-medium text-primary underline underline-offset-4">
            state expansion coverage
          </Link>
          .
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">The six weights</h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <caption className="sr-only">Transparency Index weights</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Component</TableHead>
                <TableHead>Weight</TableHead>
                <TableHead>What counts as evidence</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {TRANSPARENCY_INDEX_WEIGHTS.map((weight) => (
                <TableRow key={weight.key}>
                  <TableCell>{weight.label}</TableCell>
                  <TableCell>{weight.weightPercent} percent</TableCell>
                  <TableCell>
                    {weight.key === "publishedBudgets" && "Published budget lines by fiscal year"}
                    {weight.key === "implementationReports" && "Budget releases and expenditure rows with periods"}
                    {weight.key === "procurementRecords" && "Documented contract awards with award dates"}
                    {weight.key === "allocationInformation" && "FAAC allocation rows by month"}
                    {weight.key === "projectData" && "Tracked projects by budget year"}
                    {weight.key === "timeliness" && "How far behind its reporting period the newest evidence is"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Method</h2>
        <div className="max-w-4xl space-y-3 text-sm text-muted-foreground">
          {TRANSPARENCY_INDEX_METHOD.split(". ").map((sentence) => (
            <p key={sentence}>{sentence.endsWith(".") ? sentence : `${sentence}.`}</p>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">Scores by jurisdiction</h2>
        {!index ? (
          <Card>
            <CardHeader>
              <CardTitle>Index unavailable</CardTitle>
              <CardDescription>
                The analytics API could not be reached, so no jurisdiction scores are shown. The weights, method and challenge
                route above still apply, and scores will appear here once the API is reachable.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : jurisdictions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jurisdictions returned.</p>
        ) : (
          jurisdictions.map((jurisdiction) => (
            <Card key={`${jurisdiction.jurisdictionType}-${jurisdiction.jurisdictionSlug}`}>
              <CardHeader>
                <CardTitle>{jurisdiction.jurisdictionName}</CardTitle>
                <CardDescription>
                  {jurisdiction.scorePercent === null
                    ? "No overall score published yet. Coverage is too poor to score fairly."
                    : `Overall score: ${jurisdiction.scorePercent} of 100, measuring published information only.`}{" "}
                  Generated {formatDate(jurisdiction.generatedAt)}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {jurisdiction.scoreWithheldReason ? (
                  <p className="rounded-lg border border-border bg-surface p-3 text-sm text-muted-foreground" role="status">
                    {jurisdiction.scoreWithheldReason} {jurisdiction.coverageFloor.rule}
                  </p>
                ) : null}
                <div className="overflow-x-auto rounded-xl border border-border">
                  <Table>
                    <caption className="sr-only">Component scores for {jurisdiction.jurisdictionName}</caption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Component</TableHead>
                        <TableHead>Weight</TableHead>
                        <TableHead>Score</TableHead>
                        <TableHead>Records</TableHead>
                        <TableHead>Periods</TableHead>
                        <TableHead>Scoring note</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {jurisdiction.components.map((component) => (
                        <TableRow key={component.componentKey}>
                          <TableCell>{component.label}</TableCell>
                          <TableCell>{component.weightPercent} percent</TableCell>
                          <TableCell>{component.scorePercent} of 100</TableCell>
                          <TableCell>{component.recordCount}</TableCell>
                          <TableCell>{component.distinctPeriods}</TableCell>
                          <TableCell>{component.scoringNote}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="space-y-2">
                  <h3 className="font-medium text-foreground">Challenge this score</h3>
                  <p className="text-sm text-muted-foreground">
                    If published information for {jurisdiction.jurisdictionName} is missing from these counts, or a count is wrong,
                    submit a challenge with the evidence. Challenges are reviewed by moderators and change no score until a
                    correction is published.
                  </p>
                  <ChallengeForm
                    jurisdictionType={
                      jurisdiction.jurisdictionType === "FEDERAL"
                        ? "FEDERAL"
                        : jurisdiction.jurisdictionType === "LGA"
                          ? "LGA"
                          : "STATE"
                    }
                    jurisdictionSlug={jurisdiction.jurisdictionSlug}
                    jurisdictionName={jurisdiction.jurisdictionName}
                  />
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
