import type { Metadata } from "next";
import { ANALYTICS_REPORTS } from "@repwatch/shared";
import type { ReportCoverage } from "@repwatch/shared";
import Link from "next/link";

import { ReportChart } from "@/components/analytics/report-chart";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { fetchJson, type ReportEnvelope } from "@/lib/analytics-api";

/**
 * Stage 12 analytics page: the twelve Section 11 reports. Every report
 * section states its period, source coverage and method before its table,
 * and coverage counts only the RepWatch records behind the figures, so
 * partial data never implies full coverage.
 */

export const metadata: Metadata = {
  title: "Analytics",
  description:
    "Budget, FAAC, contract and project analytics with period, source coverage and method on every chart.",
  alternates: { canonical: "/analytics" },
  openGraph: {
    title: "Analytics | RepWatch NG",
    description:
      "Budget, FAAC, contract and project analytics with period, source coverage and method on every chart.",
    url: "/analytics",
  },
};

type Row = Record<string, unknown>;

function CoverageBlock({ coverage }: { coverage: ReportCoverage }) {
  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface p-4 text-sm">
      <p className="text-foreground">
        <span className="font-medium">Period:</span>{" "}
        {coverage.periodStart && coverage.periodEnd
          ? `${formatDate(coverage.periodStart)} to ${formatDate(coverage.periodEnd)}`
          : "No reporting period published on the underlying records"}
        {" · "}
        <span className="font-medium">Records behind this report:</span> {coverage.recordCount}
        {" · "}
        {coverage.institutionCount} institution{coverage.institutionCount === 1 ? "" : "s"}
        {" · "}
        {coverage.stateCount} state{coverage.stateCount === 1 ? "" : "s"}
      </p>
      <p className="text-muted-foreground">{coverage.note}</p>
      {coverage.sources.length > 0 ? (
        <ul className="space-y-1 text-muted-foreground">
          {coverage.sources.map((source) => (
            <li key={source.slug}>
              <span className="font-medium text-foreground">{source.name}</span> ({source.publisherName}) ·{" "}
              {source.recordCount} records · last collected {formatDate(source.lastCollectedAt)} · licence:{" "}
              {source.licenceNote ?? "Licence note not recorded"} · update schedule: {source.updateSchedule ?? "not recorded"}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No contributing data sources are recorded for these records yet.</p>
      )}
    </div>
  );
}

function SimpleTable({ caption, headers, children }: { caption: string; headers: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <Table>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow>
            {headers.map((header) => (
              <TableHead key={header}>{header}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

function moneyCell(value: unknown) {
  return <Money value={typeof value === "string" || typeof value === "number" ? value : null} />;
}

function numericPoint(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function ReportData({ reportKey, data, coverage }: { reportKey: string; data: unknown; coverage: ReportCoverage }) {
  const d = (data ?? {}) as Row;
  const chartPeriod =
    coverage.periodStart && coverage.periodEnd
      ? `${formatDate(coverage.periodStart)} to ${formatDate(coverage.periodEnd)}`
      : "Not published on the underlying records";
  const chartSource = coverage.sources[0]?.name ?? "RepWatch published records";
  switch (reportKey) {
    case "federal-budget-trends": {
      const rows = (Array.isArray(data) ? data : []) as Row[];
      if (!rows.length) return <p className="text-sm text-muted-foreground">No federal budget records are published in RepWatch yet.</p>;
      return (
        <div className="space-y-3">
          <ReportChart
            title="Approved federal budget by fiscal year"
            description="Approved amounts only. Proposed and revised amounts stay in the table and are never added to approved."
            period={chartPeriod}
            source={chartSource}
            points={rows.flatMap((r) => {
              const value = numericPoint(r.approvedAmount);
              return value === null ? [] : [{ label: String(r.fiscalYear), value }];
            })}
          />
          <SimpleTable caption="Federal budget trends by fiscal year" headers={["Fiscal year", "Proposed", "Approved", "Revised", "Lines"]}>
            {rows.map((r) => (
              <TableRow key={String(r.fiscalYear)}>
                <TableCell>{String(r.fiscalYear)}</TableCell>
                <TableCell>{moneyCell(r.proposedAmount)}</TableCell>
                <TableCell>{moneyCell(r.approvedAmount)}</TableCell>
                <TableCell>{moneyCell(r.revisedAmount)}</TableCell>
                <TableCell>{String(r.lineCount)}</TableCell>
              </TableRow>
            ))}
          </SimpleTable>
        </div>
      );
    }
    case "state-budget-trends": {
      const states = (d.states as Row[] | undefined) ?? [];
      return (
        <SimpleTable caption="State budget trends and gaps by state" headers={["State", "Years published", "Approved (latest year)"]}>
          {states.map((s) => {
            const series = (s.series as Row[] | undefined) ?? [];
            const latest = series.at(-1);
            return (
              <TableRow key={String(s.stateSlug)}>
                <TableCell>{String(s.stateName)}</TableCell>
                <TableCell>{series.length ? series.map((x) => String(x.fiscalYear)).join(", ") : (String(s.gapNote ?? "No published budget"))}</TableCell>
                <TableCell>{latest ? moneyCell(latest.approvedAmount) : "Not published"}</TableCell>
              </TableRow>
            );
          })}
        </SimpleTable>
      );
    }
    case "monthly-faac-distribution": {
      const points = (d.points as Row[] | undefined) ?? [];
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{String(d.label ?? "")}</p>
          <ReportChart
            title="Federal tier FAAC by month"
            description="Federal tier allocations only, so tiers are never added together. FAAC is an intergovernmental transfer, not a project budget."
            period={chartPeriod}
            source={chartSource}
            points={points.flatMap((p) => {
              if (String(p.tier) !== "FEDERAL") return [];
              const value = numericPoint(p.amount);
              return value === null ? [] : [{ label: String(p.month), value }];
            })}
          />
          {points.length ? (
            <SimpleTable caption="Monthly FAAC amounts by tier" headers={["Month", "Tier", "Amount", "Records"]}>
              {points.slice(0, 100).map((p, i) => (
                <TableRow key={`${String(p.month)}-${String(p.tier)}-${i}`}>
                  <TableCell>{String(p.month)}</TableCell>
                  <TableCell>{String(p.tier)}</TableCell>
                  <TableCell>{moneyCell(p.amount)}</TableCell>
                  <TableCell>{String(p.recordCount)}</TableCell>
                </TableRow>
              ))}
            </SimpleTable>
          ) : (
            <p className="text-sm text-muted-foreground">No FAAC allocations are published in RepWatch yet.</p>
          )}
        </div>
      );
    }
    case "lga-comparisons": {
      const comparisons = (d.comparisons as Row[] | undefined) ?? [];
      const summary = (d.summary as Row | undefined) ?? {};
      const covered = comparisons.filter((c) => c.hasFaacHistory).slice(0, 100);
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{String(summary.coverageNote ?? "")}</p>
          {covered.length ? (
            <SimpleTable caption="LGA FAAC comparisons for LGAs with published history" headers={["State", "LGA", "Records", "Allocation total"]}>
              {covered.map((c) => (
                <TableRow key={`${String(c.stateSlug)}-${String(c.lgaSlug)}`}>
                  <TableCell>{String(c.stateName)}</TableCell>
                  <TableCell>{String(c.lgaName)}</TableCell>
                  <TableCell>{String(c.allocationRecordCount)}</TableCell>
                  <TableCell>{moneyCell(c.allocationTotal)}</TableCell>
                </TableRow>
              ))}
            </SimpleTable>
          ) : (
            <p className="text-sm text-muted-foreground">No LGA FAAC history is published yet. Every LGA is listed as a gap in the API response.</p>
          )}
        </div>
      );
    }
    case "capital-expenditure-trends": {
      const rows = (Array.isArray(data) ? data : []) as Row[];
      if (!rows.length) return <p className="text-sm text-muted-foreground">No expenditure records are published in RepWatch yet.</p>;
      return (
        <div className="space-y-3">
          <ReportChart
            title="Capital expenditure by fiscal year"
            description="Capital kind only. Recurrent and kind-not-published amounts stay separate in the table."
            period={chartPeriod}
            source={chartSource}
            points={rows.flatMap((r) => {
              const value = numericPoint(r.capitalAmount);
              return value === null ? [] : [{ label: String(r.fiscalYear), value }];
            })}
          />
          <SimpleTable caption="Expenditure by fiscal year and kind" headers={["Fiscal year", "Capital", "Recurrent", "Kind not published"]}>
            {rows.map((r) => (
              <TableRow key={String(r.fiscalYear)}>
                <TableCell>{String(r.fiscalYear)}</TableCell>
                <TableCell>{moneyCell(r.capitalAmount)}</TableCell>
                <TableCell>{moneyCell(r.recurrentAmount)}</TableCell>
                <TableCell>{moneyCell(r.unknownKindAmount)}</TableCell>
              </TableRow>
            ))}
          </SimpleTable>
        </div>
      );
    }
    case "contract-award-distributions": {
      const byYear = (d.byYear as Row[] | undefined) ?? [];
      const totals = (d.totals as Row | undefined) ?? {};
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {String(totals.awardCount ?? 0)} documented awards · {String(totals.awardsWithValue ?? 0)} with a published value ·{" "}
            {String(totals.awardsWithoutValue ?? 0)} without a published value · total documented award value {moneyCell(totals.totalAwardValue)}
          </p>
          <ReportChart
            title="Documented contract award value by year"
            description="Award values only, for awards that published a value. Awards without a value are counted in the text above."
            period={chartPeriod}
            source={chartSource}
            points={byYear.flatMap((r) => {
              const value = numericPoint(r.totalAwardValue);
              return value === null ? [] : [{ label: String(r.key), value }];
            })}
          />
          {byYear.length ? (
            <SimpleTable caption="Contract awards by year" headers={["Award year", "Awards", "Total award value"]}>
              {byYear.map((r) => (
                <TableRow key={String(r.key)}>
                  <TableCell>{String(r.key)}</TableCell>
                  <TableCell>{String(r.awardCount)}</TableCell>
                  <TableCell>{moneyCell(r.totalAwardValue)}</TableCell>
                </TableRow>
              ))}
            </SimpleTable>
          ) : null}
        </div>
      );
    }
    case "contractor-concentration": {
      const contractors = (d.contractors as Row[] | undefined) ?? [];
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{String(d.note ?? "")}</p>
          <p className="text-sm text-muted-foreground">
            Awards naming no contractor: {String(d.unnamedAwardCount ?? 0)} · total documented award value {moneyCell(d.totalDocumentedAwardValue)}
          </p>
          {contractors.length ? (
            <SimpleTable caption="Contractor concentration" headers={["Contractor", "Awards", "Documented value", "Share"]}>
              {contractors.slice(0, 50).map((c) => (
                <TableRow key={String(c.contractorName)}>
                  <TableCell>{String(c.contractorName)}</TableCell>
                  <TableCell>{String(c.awardCount)}</TableCell>
                  <TableCell>{moneyCell(c.totalAwardValue)}</TableCell>
                  <TableCell>{c.sharePercent === null || c.sharePercent === undefined ? "Not published" : `${String(c.sharePercent)}%`}</TableCell>
                </TableRow>
              ))}
            </SimpleTable>
          ) : null}
        </div>
      );
    }
    case "project-delivery-performance": {
      const byStatus = (d.byStatus as Row[] | undefined) ?? [];
      const notes = (d.notes as string[] | undefined) ?? [];
      return (
        <div className="space-y-3">
          <ReportChart
            title="Tracked projects by status"
            description="Count of tracked projects in each published status. Statuses with no projects are not drawn."
            period={chartPeriod}
            source={chartSource}
            format="count"
            points={byStatus.flatMap((s) => {
              const value = numericPoint(s.count);
              return value === null || value === 0 ? [] : [{ label: String(s.status), value }];
            })}
          />
          <SimpleTable caption="Tracked projects by status" headers={["Status", "Projects"]}>
            {byStatus.map((s) => (
              <TableRow key={String(s.status)}>
                <TableCell>{String(s.status)}</TableCell>
                <TableCell>{String(s.count)}</TableCell>
              </TableRow>
            ))}
          </SimpleTable>
          <p className="text-sm text-muted-foreground">
            Tracked: {String(d.trackedProjects ?? 0)} · completed: {String(d.completedProjects ?? 0)} · awaiting verification:{" "}
            {String(d.projectsAwaitingVerification ?? 0)} · overdue against a published expected date: {String(d.overdueExpectedCompletions ?? 0)}
          </p>
          {notes.map((note) => (
            <p key={note} className="text-sm text-muted-foreground">{note}</p>
          ))}
        </div>
      );
    }
    case "institution-spending": {
      const rows = (Array.isArray(data) ? data : []) as Row[];
      if (!rows.length) return <p className="text-sm text-muted-foreground">No institution budget lines are published in RepWatch yet.</p>;
      return (
        <SimpleTable caption="Institution spending by stage" headers={["Institution", "Year", "Approved", "Released", "Expenditure"]}>
          {rows.slice(0, 100).map((r, i) => (
            <TableRow key={`${String(r.institutionName)}-${String(r.fiscalYear)}-${i}`}>
              <TableCell>{String(r.institutionName)}</TableCell>
              <TableCell>{String(r.fiscalYear)}</TableCell>
              <TableCell>{moneyCell(r.approvedAmount)}</TableCell>
              <TableCell>{moneyCell(r.releasedAmount)}</TableCell>
              <TableCell>{moneyCell(r.expenditureAmount)}</TableCell>
            </TableRow>
          ))}
        </SimpleTable>
      );
    }
    case "constituency-tracking": {
      const rows = (Array.isArray(data) ? data : []) as Row[];
      if (!rows.length) return <p className="text-sm text-muted-foreground">No projects are published in RepWatch yet.</p>;
      return (
        <SimpleTable caption="Projects by constituency" headers={["Constituency", "Projects", "Note"]}>
          {rows.map((r) => (
            <TableRow key={String(r.constituencyName)}>
              <TableCell>{String(r.constituencyName)}</TableCell>
              <TableCell>{String(r.projectCount)}</TableCell>
              <TableCell>{r.note ? String(r.note) : "Not published"}</TableCell>
            </TableRow>
          ))}
        </SimpleTable>
      );
    }
    case "historical-administration-comparisons": {
      const rows = (Array.isArray(data) ? data : []) as Row[];
      if (!rows.length) return <p className="text-sm text-muted-foreground">No fiscal year records are held yet, so no historical comparison can be shown.</p>;
      return (
        <SimpleTable caption="Historical comparisons by fiscal year" headers={["Fiscal year", "State", "Approved", "Award value", "Administration in office"]}>
          {rows.slice(0, 100).map((r, i) => (
            <TableRow key={`${String(r.fiscalYear)}-${String(r.stateName ?? "federal")}-${i}`}>
              <TableCell>{String(r.fiscalYear)}</TableCell>
              <TableCell>{r.stateName ? String(r.stateName) : "Federal"}</TableCell>
              <TableCell>{moneyCell(r.approvedAmount)}</TableCell>
              <TableCell>{moneyCell(r.awardValue)}</TableCell>
              <TableCell>
                {Array.isArray(r.administrationsInOffice) && r.administrationsInOffice.length
                  ? (r.administrationsInOffice as string[]).join(", ")
                  : "Not published for this year"}
              </TableCell>
            </TableRow>
          ))}
        </SimpleTable>
      );
    }
    case "data-availability-scorecards": {
      const scorecards = (d.scorecards as Row[] | undefined) ?? [];
      const summary = (d.summary as Row | undefined) ?? {};
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {String(summary.statesWithAnyData ?? 0)} of {String(summary.states ?? 0)} states have at least one dataset held. States with
            no data are listed with their gaps below.
          </p>
          <SimpleTable caption="Data availability scorecards by state" headers={["State", "Budgets", "Allocations", "Contracts", "Projects", "Gaps"]}>
            {scorecards.slice(0, 50).map((s) => {
              const budgets = (s.budgets as Row | undefined) ?? {};
              const allocations = (s.allocations as Row | undefined) ?? {};
              const contracts = (s.contracts as Row | undefined) ?? {};
              const projects = (s.projects as Row | undefined) ?? {};
              const gaps = (s.gaps as string[] | undefined) ?? [];
              return (
                <TableRow key={String(s.stateSlug)}>
                  <TableCell>{String(s.stateName)}</TableCell>
                  <TableCell>{String(budgets.recordCount ?? 0)}</TableCell>
                  <TableCell>{String(allocations.recordCount ?? 0)}</TableCell>
                  <TableCell>{String(contracts.recordCount ?? 0)}</TableCell>
                  <TableCell>{String(projects.recordCount ?? 0)}</TableCell>
                  <TableCell>{gaps.length ? gaps.join(", ") : "None recorded"}</TableCell>
                </TableRow>
              );
            })}
          </SimpleTable>
        </div>
      );
    }
    default:
      return <p className="text-sm text-muted-foreground">No data returned for this report.</p>;
  }
}

export default async function AnalyticsPage() {
  const envelopes = await Promise.all(ANALYTICS_REPORTS.map((r) => fetchJson<ReportEnvelope>(`/analytics/${r.key}`)));
  const available = envelopes.filter((e): e is ReportEnvelope => e !== null);

  return (
    <main className="mx-auto w-full max-w-[1440px] space-y-8 px-6 py-12">
      <PageHeader
        title="Analytics reports"
        description="Twelve reports over published budgets, allocations, contracts and projects. Each report states its period, source coverage and method, and counts only records RepWatch holds, so partial data never implies full coverage. Money stages stay separate throughout."
      />
      <nav className="flex flex-wrap gap-3 text-sm">
        <Link href="/transparency-index" className="font-medium text-primary underline underline-offset-4">
          Public Information Transparency Index
        </Link>
        <Link href="/analytics/state-expansion" className="font-medium text-primary underline underline-offset-4">
          State expansion coverage
        </Link>
      </nav>

      {available.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Reports unavailable</CardTitle>
            <CardDescription>
              The analytics API could not be reached, so no report figures are shown. The twelve report definitions below still
              describe what each report will publish once the API is reachable.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {ANALYTICS_REPORTS.map((r) => (
                <li key={r.key}>
                  <span className="font-medium text-foreground">{r.title}:</span> {r.description}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : (
        available.map((envelope) => (
          <section key={envelope.reportKey} id={envelope.reportKey} className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-foreground">{envelope.title}</h2>
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{envelope.description}</p>
            </div>
            <CoverageBlock coverage={envelope.coverage} />
            <p className="max-w-4xl text-sm text-muted-foreground">
              <span className="font-medium text-foreground">Method:</span> {envelope.method}
            </p>
            <ReportData reportKey={envelope.reportKey} data={envelope.data} coverage={envelope.coverage} />
          </section>
        ))
      )}
    </main>
  );
}
