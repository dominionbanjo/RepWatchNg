import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Methodology: verification, money stages and coverage",
  description:
    "How RepWatch NG collects records, labels allegations, observations and verified facts, handles money stages, and reports coverage gaps. Verification status cannot be bought or sponsored.",
};

export default function MethodologyPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Methodology"
        description="How records are collected, labelled and corrected, and the rules every figure on this site follows. No actor can buy, sponsor or donate their way to a better verification status."
      />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Allegations, observations and verified facts</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Three kinds of statement are kept apart. An <strong className="text-foreground">allegation</strong> is
              a claim made by someone and not yet checked. A citizen report is an{" "}
              <strong className="text-foreground">observation</strong>: what a person says they saw at a
              place, published only after moderation and labelled community reported. A{" "}
              <strong className="text-foreground">verified fact</strong> rests on a published source record
              that a reviewer has checked.
            </p>
            <p>
              Verification statuses name their own basis, for example officially published, independently
              verified or community reported. A project status such as completed or abandoned needs
              documented evidence on the record; without it the status stays unverified and the page
              names what is missing.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Money stages are never mixed</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Budget and contract figures are sums of one named stage at a time: proposed, approved,
              revised, award value, payments. Contract award totals never include payments, and budget
              totals never include awards. FAAC allocations are transfers to a tier of government for a
              period, not budgets for a project.
            </p>
            <p>
              A null figure means the stage is not published for that record. It is never rendered as
              zero.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Collection, snapshots and coverage</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Connectors fetch or receive publisher files, snapshot the raw bytes immutably, then
              normalise, validate and deduplicate rows into a review queue. Nothing publishes straight
              from a connector: a moderator approves records inside their assigned geographic scope,
              and nobody approves their own submission.
            </p>
            <p>
              Coverage is reported honestly. Pages show the period actually fetched, gaps where a state
              or LGA has no published records yet, and failed imports stay visible instead of silently
              shrinking the dataset. Source health (last success, freshness, stale flags) is monitored
              per source.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Corrections and history</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              Approved corrections change the published value and keep the earlier value, the reason and
              the reviewer decision in the append-only history shown on the record page. Moderation
              history is immutable: decisions can be superseded by later decisions, never edited away.
            </p>
            <p>
              Request a correction from the record page or the{" "}
              <Link href="/report-correction" className="font-medium text-primary underline underline-offset-4">
                correction form
              </Link>
              . Publishers and licences are listed on the{" "}
              <Link href="/data-sources" className="font-medium text-primary underline underline-offset-4">
                data sources page
              </Link>
              ; where a licence does not allow redistribution we link rather than copy.
            </p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
