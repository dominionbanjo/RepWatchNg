import { Injectable, NotFoundException } from "@nestjs/common";
import {
  ANALYTICS_REPORTS,
  analyticsReportByKey,
  type AnalyticsQuery,
  type AnalyticsReportEnvelope,
  type AnalyticsReportKey,
  type ReportSourceCoverage,
  type TransparencyChallengeBody,
  stateSourceConfigsForState,
  configuredStateSlugs,
  type StateDatasetKind,
  type StateSourceConfig,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { sumDecimalStrings } from "../finance/money-stages.service";
import {
  buildBudgetTrends,
  buildCapitalExpenditureTrends,
  buildConstituencyTracking,
  buildContractAwardDistributions,
  buildContractorConcentration,
  buildDataAvailabilityScorecards,
  buildHistoricalAdministrationComparisons,
  buildInstitutionSpending,
  buildLgaComparisons,
  buildMonthlyFaacDistribution,
  buildProjectDeliveryPerformance,
  buildStateBudgetTrends,
  coverageFrom,
  monthKeyOf,
  periodLabel,
  type BudgetTrendRow,
  type CapitalRow,
  type ContractRow,
  type FaacRow,
  type HistoricalYearRow,
  type ProjectRow,
} from "./analytics-reports";
import { computeTransparencyIndex, evidenceFromRows, type TransparencyEvidence } from "./transparency-index";

/**
 * Analytics read models (Stage 12, blueprint module analytics). Reports
 * read only publicly visible published records and every envelope carries
 * period, coverage and method. Reads are capped and the cap is stated in
 * coverage when hit, so a capped read never looks like full holdings.
 */

const READ_CAP = 5000;
const VISIBLE: { in: Array<"OFFICIALLY_PUBLISHED" | "INDEPENDENTLY_VERIFIED"> } = {
  in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"],
};

interface SourceInfo {
  slug: string;
  name: string;
  publisherName: string;
  licenceNote: string | null;
  updateSchedule: string | null;
  lastCollectedAt: string | null;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  catalogue() {
    return {
      reports: ANALYTICS_REPORTS,
      transparencyIndex: {
        weights: [
          { key: "publishedBudgets", label: "Published budgets", weightPercent: 20 },
          { key: "implementationReports", label: "Implementation reports", weightPercent: 20 },
          { key: "procurementRecords", label: "Procurement records", weightPercent: 20 },
          { key: "allocationInformation", label: "Allocation information", weightPercent: 15 },
          { key: "projectData", label: "Project data", weightPercent: 15 },
          { key: "timeliness", label: "Timeliness", weightPercent: 10 },
        ],
        challengeRoute: "/analytics/transparency-index/challenges",
      },
    };
  }

  /** Platform statistics for the homepage rule (openapi getStatistics). */
  async statistics(query: AnalyticsQuery) {
    const yearFilter = query.year ? { budget: { fiscalYear: query.year } } : {};
    const [budgetLines, contracts, allocations, projects] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { verificationStatus: VISIBLE, budget: { tier: "FEDERAL", ...(query.year ? { fiscalYear: query.year } : {}) } },
        select: { approvedAmount: true, state: { select: { name: true } }, institution: { select: { name: true } }, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.contract.findMany({
        where: { verificationStatus: VISIBLE },
        select: { awardValue: true, awardDate: true, state: { select: { name: true } }, procuringEntity: { select: { name: true } }, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.allocation.findMany({
        where: { verificationStatus: VISIBLE },
        select: { amount: true, periodStart: true, periodEnd: true, tier: true, state: { select: { name: true } }, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: VISIBLE },
        select: { status: true, updatedAt: true, state: { select: { name: true } }, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
    ]);
    void yearFilter;
    const sources = await this.sourceInfos();
    const federalBudget = sumDecimalStrings(budgetLines.map((l) => l.approvedAmount?.toString() ?? null));
    const awards = sumDecimalStrings(contracts.map((c) => c.awardValue?.toString() ?? null));
    const faac = sumDecimalStrings(allocations.map((a) => a.amount.toString()));
    const periods = [
      ...contracts.map((c) => c.awardDate?.toISOString() ?? null),
      ...allocations.map((a) => a.periodStart.toISOString()),
    ].filter((v): v is string => Boolean(v));
    const coverage = coverageFrom({
      recordCount: budgetLines.length + contracts.length + allocations.length + projects.length,
      periodStart: periods.length ? [...periods].sort()[0] : query.year ? `${query.year}-01-01T00:00:00.000Z` : null,
      periodEnd: periods.length ? [...periods].sort().at(-1) ?? null : query.year ? `${query.year}-12-31T00:00:00.000Z` : null,
      institutions: [
        ...budgetLines.map((l) => l.institution.name),
        ...contracts.map((c) => c.procuringEntity.name),
      ],
      states: [
        ...budgetLines.map((l) => l.state?.name ?? ""),
        ...contracts.map((c) => c.state?.name ?? ""),
        ...allocations.map((a) => a.state?.name ?? ""),
        ...projects.map((p) => p.state?.name ?? ""),
      ].filter(Boolean),
      sources: this.sourceCoverage(sources, new Set([
        ...budgetLines.map((l) => l.primarySourceRecord?.dataSource.slug ?? ""),
        ...contracts.map((c) => c.primarySourceRecord?.dataSource.slug ?? ""),
        ...allocations.map((a) => a.primarySourceRecord?.dataSource.slug ?? ""),
        ...projects.map((p) => p.primarySourceRecord?.dataSource.slug ?? ""),
      ].filter(Boolean)), new Map()),
      capped: [budgetLines, contracts, allocations, projects].some((rows) => rows.length >= READ_CAP),
    });
    return {
      approvedFederalBudget: { amount: federalBudget, currency: "NGN", stage: "approved", year: query.year ?? null },
      documentedContractAwardsTotal: { amount: awards, currency: "NGN", stage: "awarded" },
      faacAllocationsTotal: { amount: faac, currency: "NGN", stage: "allocation" },
      trackedProjects: projects.length,
      completedProjects: projects.filter((p) => p.status === "COMPLETED").length,
      projectsAwaitingVerification: projects.filter((p) => p.status === "UNVERIFIED").length,
      coverage,
      period: { start: coverage.periodStart, end: coverage.periodEnd, label: periodLabel(coverage.periodStart, coverage.periodEnd) },
      method:
        "Approved federal budget sums approved budget line amounts only. Contract awards sum documented award values only. FAAC sums allocation rows only. Each total is null when no amount was published for that stage, never zero, and coverage counts only the public records behind the figures.",
      generatedAt: new Date().toISOString(),
    };
  }

  async getReport(key: string, query: AnalyticsQuery): Promise<AnalyticsReportEnvelope<unknown>> {
    const definition = analyticsReportByKey(key);
    if (!definition) throw new NotFoundException(`unknown analytics report: ${key}`);
    const reportKey = definition.key as AnalyticsReportKey;
    switch (reportKey) {
      case "federal-budget-trends":
        return this.budgetTrendReport("FEDERAL", query);
      case "state-budget-trends":
        return this.stateBudgetTrendReport(query);
      case "monthly-faac-distribution":
        return this.faacReport(query);
      case "lga-comparisons":
        return this.lgaComparisonReport(query);
      case "capital-expenditure-trends":
        return this.capitalReport(query);
      case "contract-award-distributions":
        return this.contractReport(query);
      case "contractor-concentration":
        return this.contractorReport(query);
      case "project-delivery-performance":
        return this.projectReport(query);
      case "institution-spending":
        return this.institutionSpendingReport(query);
      case "constituency-tracking":
        return this.constituencyReport(query);
      case "historical-administration-comparisons":
        return this.historicalReport(query);
      case "data-availability-scorecards":
        return this.scorecardReport(query);
    }
  }

  private async budgetTrendReport(tier: string, query: AnalyticsQuery) {
    const { rows, sources } = await this.fetchBudgetRows(tier, query);
    const data = buildBudgetTrends(rows);
    const years = rows.map((r) => r.fiscalYear);
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : null,
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : null,
      institutions: rows.map((r) => r.institutionName),
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
    });
    return this.envelope("federal-budget-trends", coverage, "Federal budget lines grouped by fiscal year. Proposed, approved and revised amounts are summed separately within each year; a stage with no published amount stays null, never zero. Tier is taken from the published budget, so state lines never enter the federal series.", data);
  }

  private async stateBudgetTrendReport(query: AnalyticsQuery) {
    const [{ rows, sources }, knownStates] = await Promise.all([
      this.fetchBudgetRows("STATE", query),
      this.prisma.state.findMany({ select: { name: true, slug: true }, orderBy: { name: "asc" } }),
    ]);
    const data = buildStateBudgetTrends(rows, knownStates);
    const years = rows.map((r) => r.fiscalYear);
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : null,
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : null,
      institutions: rows.map((r) => r.institutionName),
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
    });
    return this.envelope("state-budget-trends", coverage, "State budget lines grouped by state and fiscal year, with every seeded state listed. States with no published state budget in RepWatch are explicit gaps with a note, not zero series. Proposed, approved and revised stay separate stages.", data);
  }

  private async faacReport(query: AnalyticsQuery) {
    const { rows, sources } = await this.fetchAllocations(query);
    const data = buildMonthlyFaacDistribution(rows);
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: rows.length ? [...rows.map((r) => r.periodStart)].sort()[0] : null,
      periodEnd: rows.length ? [...rows.map((r) => r.periodEnd)].sort().at(-1) ?? null : null,
      institutions: [],
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
    });
    return this.envelope("monthly-faac-distribution", coverage, "Allocation rows grouped by month of period start and tier. FAAC allocations are intergovernmental transfers for the tier and period shown. They are not project budgets and are never added to budget or expenditure stages.", data);
  }

  private async lgaComparisonReport(query: AnalyticsQuery) {
    const [{ rows, sources }, lgas] = await Promise.all([
      this.fetchAllocations({ ...query, tier: "LOCAL" }),
      this.prisma.lga.findMany({
        select: { name: true, slug: true, state: { select: { name: true, slug: true } } },
        orderBy: [{ state: { name: "asc" } }, { name: "asc" }],
        take: 5000,
      }),
    ]);
    const data = buildLgaComparisons(
      rows,
      lgas.map((l) => ({ stateName: l.state.name, stateSlug: l.state.slug, lgaName: l.name, lgaSlug: l.slug })),
    );
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: rows.length ? [...rows.map((r) => r.periodStart)].sort()[0] : null,
      periodEnd: rows.length ? [...rows.map((r) => r.periodEnd)].sort().at(-1) ?? null : null,
      institutions: [],
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      totalLgasNamed: lgas.length,
    });
    return this.envelope("lga-comparisons", coverage, "Local tier allocation rows grouped by LGA, listed against every seeded LGA. LGAs with no published allocation history are gaps with a note. Coverage recordCount counts allocation rows; the LGA denominator is stated in the data summary.", data);
  }

  private async capitalReport(query: AnalyticsQuery) {
    const expenditures = await this.prisma.expenditure.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(query.year ? { budgetLine: { budget: { fiscalYear: query.year } } } : {}),
        ...(query.state ? { budgetLine: { state: { OR: [{ slug: query.state }, { code: query.state }] } } } : {}),
      },
      select: {
        amount: true,
        kind: true,
        periodStart: true,
        budgetLine: {
          select: {
            budget: { select: { fiscalYear: true } },
            institution: { select: { name: true } },
            state: { select: { name: true } },
            primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
          },
        },
      },
      take: READ_CAP,
    });
    const rows: CapitalRow[] = expenditures.map((e) => ({
      fiscalYear: e.budgetLine.budget.fiscalYear,
      kind: e.kind ?? null,
      amount: e.amount.toString(),
      periodStart: e.periodStart?.toISOString() ?? null,
    }));
    const data = buildCapitalExpenditureTrends(rows);
    const sources = await this.sourceInfos();
    const periods = rows.map((r) => r.periodStart).filter((v): v is string => Boolean(v));
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: constMin(periods) ?? (rows.length ? `${Math.min(...rows.map((r) => r.fiscalYear))}-01-01T00:00:00.000Z` : null),
      periodEnd: constMax(periods) ?? (rows.length ? `${Math.max(...rows.map((r) => r.fiscalYear))}-12-31T00:00:00.000Z` : null),
      institutions: expenditures.map((e) => e.budgetLine.institution.name),
      states: expenditures.map((e) => e.budgetLine.state?.name ?? ""),
      sources,
      sourceSlugs: expenditures.map((e) => e.budgetLine.primarySourceRecord?.dataSource.slug ?? ""),
      capped: expenditures.length >= READ_CAP,
    });
    return this.envelope("capital-expenditure-trends", coverage, "Expenditure rows grouped by fiscal year and published kind. Capital and recurrent are summed separately; rows with no published kind go to an unknown kind group and are never assigned by guesswork.", data);
  }

  private async contractReport(query: AnalyticsQuery) {
    const { rows, sources, capped } = await this.fetchContracts(query);
    const data = buildContractAwardDistributions(rows);
    const dates = rows.map((r) => r.awardDate).filter((v): v is string => Boolean(v));
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: constMin(dates),
      periodEnd: constMax(dates),
      institutions: [],
      states: [],
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      capped,
    });
    // Add procuring entities and states from the richer fetch inside fetchContracts.
    coverage.institutions = [...new Set(rows.map((r) => r.procuringEntityName))].sort();
    coverage.institutionCount = coverage.institutions.length;
    const contractStates = (rows as unknown as Array<{ stateName?: string | null }>).map((r) => r.stateName ?? "");
    coverage.states = [...new Set(contractStates.filter(Boolean))].sort();
    coverage.stateCount = coverage.states.length;
    return this.envelope("contract-award-distributions", coverage, "Documented contract awards grouped by award year, procuring entity and category. Award value is its own stage, separate from tender estimates and payments. Awards without a published value are counted, never treated as zero.", data);
  }

  private async contractorReport(query: AnalyticsQuery) {
    const { rows, sources, capped } = await this.fetchContracts(query);
    const data = buildContractorConcentration(rows);
    const dates = rows.map((r) => r.awardDate).filter((v): v is string => Boolean(v));
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: constMin(dates),
      periodEnd: constMax(dates),
      institutions: rows.map((r) => r.procuringEntityName),
      states: (rows as unknown as Array<{ stateName?: string | null }>).map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      capped,
    });
    return this.envelope("contractor-concentration", coverage, "Documented awards grouped by contractor, with shares of total documented award value where a value was published. The report counts published awards only and states that concentration alone is not evidence of wrongdoing.", data);
  }

  private async projectReport(query: AnalyticsQuery) {
    const { rows, sources, capped } = await this.fetchProjects(query);
    const nowIso = new Date().toISOString();
    const data = buildProjectDeliveryPerformance(rows, nowIso);
    const years = rows.map((r) => r.budgetYear).filter((v): v is number => v !== null);
    const dates = rows.map((r) => r.expectedCompletionDate).filter((v): v is string => Boolean(v));
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : constMin(dates),
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : constMax(dates),
      institutions: [],
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      capped,
    });
    return this.envelope("project-delivery-performance", coverage, "Tracked projects counted by their published status. Overdue means a published expected completion date is in the past and the status is not completed or abandoned. Status counts describe RepWatch holdings, not national delivery.", data);
  }

  private async institutionSpendingReport(query: AnalyticsQuery) {
    const lines = await this.prisma.budgetLine.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(query.tier ? { budget: { tier: query.tier } } : {}),
        ...(query.year ? { budget: { fiscalYear: query.year } } : {}),
        ...(query.state ? { state: { OR: [{ slug: query.state }, { code: query.state }] } } : {}),
      },
      select: {
        proposedAmount: true,
        approvedAmount: true,
        revisedAmount: true,
        budget: { select: { fiscalYear: true, tier: true } },
        institution: { select: { name: true } },
        state: { select: { name: true } },
        releases: { select: { amount: true } },
        expenditures: { select: { amount: true } },
        primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
      },
      take: READ_CAP,
    });
    const rows = lines.map((line) => ({
      institutionName: line.institution.name,
      tier: line.budget.tier,
      fiscalYear: line.budget.fiscalYear,
      approvedAmount: line.approvedAmount?.toString() ?? null,
      releasedAmount: sumDecimalStrings(line.releases.map((r) => r.amount.toString())),
      expenditureAmount: sumDecimalStrings(line.expenditures.map((e) => e.amount.toString())),
    }));
    const data = buildInstitutionSpending(rows);
    const sources = await this.sourceInfos();
    const years = lines.map((l) => l.budget.fiscalYear);
    const coverage = this.coverageForRows({
      recordCount: lines.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : null,
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : null,
      institutions: lines.map((l) => l.institution.name),
      states: lines.map((l) => l.state?.name ?? ""),
      sources,
      sourceSlugs: lines.map((l) => l.primarySourceRecord?.dataSource.slug ?? ""),
      capped: lines.length >= READ_CAP,
    });
    return this.envelope("institution-spending", coverage, "Budget lines grouped by institution, tier and fiscal year. Approved, released and expenditure amounts are summed only within their own stage. Proposed and revised amounts are available in the budget trend reports.", data);
  }

  private async constituencyReport(query: AnalyticsQuery) {
    const { rows, sources, capped } = await this.fetchProjects(query);
    const data = buildConstituencyTracking(rows);
    const years = rows.map((r) => r.budgetYear).filter((v): v is number => v !== null);
    const coverage = this.coverageForRows({
      recordCount: rows.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : null,
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : null,
      institutions: [],
      states: rows.map((r) => r.stateName ?? ""),
      sources,
      sourceSlugs: rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      capped,
    });
    return this.envelope("constituency-tracking", coverage, "Projects grouped by the constituency named on the published project record. Projects naming no constituency are counted in their own group and never assigned by guesswork.", data);
  }

  private async historicalReport(query: AnalyticsQuery) {
    const [budgetRows, contracts, projects, tenures] = await Promise.all([
      this.fetchBudgetRows(undefined, query),
      this.fetchContracts(query),
      this.fetchProjects(query),
      this.prisma.officeTenure.findMany({
        where: {
          ...(query.state ? { office: { state: { OR: [{ slug: query.state }, { code: query.state }] } } } : {}),
        },
        select: {
          startDate: true,
          endDate: true,
          official: { select: { fullName: true } },
          office: { select: { title: true, state: { select: { name: true } } } },
        },
        take: READ_CAP,
      }),
    ]);
    const yearMap = new Map<string, HistoricalYearRow & { sourceSlugs: string[] }>();
    const ensure = (fiscalYear: number, stateName: string | null) => {
      const key = `${fiscalYear}|${stateName ?? ""}`;
      const existing = yearMap.get(key);
      if (existing) return existing;
      const created: HistoricalYearRow & { sourceSlugs: string[] } = {
        fiscalYear,
        stateName,
        approvedAmount: null,
        awardValue: null,
        projectCount: 0,
        sourceSlugs: [],
      };
      yearMap.set(key, created);
      return created;
    };
    for (const row of budgetRows.rows) {
      const entry = ensure(row.fiscalYear, row.tier === "STATE" ? row.stateName : null);
      entry.approvedAmount = sumDecimalStrings([entry.approvedAmount, row.approvedAmount]);
      const slug = (row as unknown as { sourceSlug?: string }).sourceSlug;
      if (slug) entry.sourceSlugs.push(slug);
    }
    for (const contract of contracts.rows) {
      if (!contract.awardDate) continue;
      const entry = ensure(new Date(contract.awardDate).getUTCFullYear(), (contract as unknown as { stateName?: string | null }).stateName ?? null);
      entry.awardValue = sumDecimalStrings([entry.awardValue, contract.awardValue]);
      const slug = (contract as unknown as { sourceSlug?: string }).sourceSlug;
      if (slug) entry.sourceSlugs.push(slug);
    }
    for (const project of projects.rows) {
      const year = project.budgetYear ?? (project.expectedCompletionDate ? new Date(project.expectedCompletionDate).getUTCFullYear() : null);
      if (!year) continue;
      const entry = ensure(year, project.stateName);
      entry.projectCount += 1;
      const slug = (project as unknown as { sourceSlug?: string }).sourceSlug;
      if (slug) entry.sourceSlugs.push(slug);
    }
    const governorTenures = tenures
      .filter((t) => /governor/i.test(t.office.title) && !/deputy/i.test(t.office.title))
      .map((t) => ({
        stateName: t.office.state?.name ?? "",
        officeHolderName: t.official.fullName,
        startDate: t.startDate.toISOString(),
        endDate: t.endDate?.toISOString() ?? null,
      }));
    const yearRows = [...yearMap.values()].map((entry) => ({
      fiscalYear: entry.fiscalYear,
      stateName: entry.stateName,
      approvedAmount: entry.approvedAmount,
      awardValue: entry.awardValue,
      projectCount: entry.projectCount,
    }));
    const data = buildHistoricalAdministrationComparisons(yearRows, governorTenures);
    const years = yearRows.map((r) => r.fiscalYear);
    const coverage = this.coverageForRows({
      recordCount: budgetRows.rows.length + contracts.rows.length + projects.rows.length,
      periodStart: years.length ? `${Math.min(...years)}-01-01T00:00:00.000Z` : null,
      periodEnd: years.length ? `${Math.max(...years)}-12-31T00:00:00.000Z` : null,
      institutions: budgetRows.rows.map((r) => r.institutionName),
      states: yearRows.map((r) => r.stateName ?? ""),
      sources: budgetRows.sources,
      sourceSlugs: [
        ...budgetRows.rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
        ...contracts.rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
        ...projects.rows.map((r) => (r as unknown as { sourceSlug?: string }).sourceSlug ?? ""),
      ],
    });
    return this.envelope("historical-administration-comparisons", coverage, "Fiscal year series for approved budgets, documented awards and tracked project counts. Administration labels come only from published governor tenures for that state and year; years without a published tenure carry no label. Presidential terms are not inferred from budget years.", data);
  }

  private async scorecardReport(query: AnalyticsQuery) {
    const states = await this.prisma.state.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } });
    const [budgetLines, allocations, contracts, projects] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { verificationStatus: VISIBLE },
        select: { state: { select: { slug: true } }, budget: { select: { fiscalYear: true } }, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.allocation.findMany({
        where: { verificationStatus: VISIBLE },
        select: { state: { select: { slug: true } }, periodStart: true, tier: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.contract.findMany({
        where: { verificationStatus: VISIBLE },
        select: { state: { select: { slug: true } }, awardDate: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: VISIBLE },
        select: { state: { select: { slug: true } }, budgetYear: true, startDate: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
    ]);
    const inputs = states.map((state) => {
      const budgets = budgetLines.filter((l) => l.state?.slug === state.slug);
      const allocs = allocations.filter((a) => a.state?.slug === state.slug);
      const stateContracts = contracts.filter((c) => c.state?.slug === state.slug);
      const stateProjects = projects.filter((p) => p.state?.slug === state.slug);
      return {
        stateName: state.name,
        stateSlug: state.slug,
        budgets: {
          recordCount: budgets.length,
          years: [...new Set(budgets.map((b) => b.budget.fiscalYear))].sort((a, b) => a - b),
        },
        allocations: {
          recordCount: allocs.length,
          months: [...new Set(allocs.map((a) => monthKeyOf(a.periodStart.toISOString())))].sort(),
        },
        contracts: {
          recordCount: stateContracts.length,
          years: [...new Set(stateContracts.map((c) => (c.awardDate ? c.awardDate.getUTCFullYear() : null)).filter((v): v is number => v !== null))].sort((a, b) => a - b),
        },
        projects: {
          recordCount: stateProjects.length,
          years: [...new Set(stateProjects.map((p) => p.budgetYear ?? (p.startDate ? p.startDate.getUTCFullYear() : null)).filter((v): v is number => v !== null))].sort((a, b) => a - b),
        },
      };
    });
    const data = buildDataAvailabilityScorecards(query.state ? inputs.filter((i) => i.stateSlug === query.state) : inputs);
    const sources = await this.sourceInfos();
    const allPeriods = [
      ...allocations.map((a) => a.periodStart.toISOString()),
      ...contracts.map((c) => c.awardDate?.toISOString() ?? ""),
    ].filter(Boolean);
    const coverage = this.coverageForRows({
      recordCount: budgetLines.length + allocations.length + contracts.length + projects.length,
      periodStart: constMin(allPeriods),
      periodEnd: constMax(allPeriods),
      institutions: [],
      states: states.map((s) => s.name),
      sources,
      sourceSlugs: [
        ...budgetLines.map((l) => l.primarySourceRecord?.dataSource.slug ?? ""),
        ...allocations.map((a) => a.primarySourceRecord?.dataSource.slug ?? ""),
        ...contracts.map((c) => c.primarySourceRecord?.dataSource.slug ?? ""),
        ...projects.map((p) => p.primarySourceRecord?.dataSource.slug ?? ""),
      ],
      capped: [budgetLines, allocations, contracts, projects].some((rows) => rows.length >= READ_CAP),
    });
    return this.envelope("data-availability-scorecards", coverage, "Per state counts of published budgets, allocations, contracts and projects held in RepWatch, with years or months where published. Scorecards describe holdings only and list gaps explicitly, so partial data never implies full coverage.", data);
  }

  /**
   * State expansion coverage (Stage 12 member 2). Every seeded state
   * lists each dataset kind with its configured source (when a
   * StateSourceConfig exists), licence note, update schedule, last
   * collection date and record count. States with no configured source
   * and no records are explicit gaps, never zeros presented as data.
   */
  async stateExpansion() {
    const states = await this.prisma.state.findMany({ select: { name: true, slug: true, code: true }, orderBy: { name: "asc" } });
    const statePages = [];
    for (const state of states) {
      statePages.push(await this.stateExpansionForState(state.slug, state.name));
    }
    return {
      configuredStates: configuredStateSlugs(),
      onboardingNote:
        "Onboarding a state needs a StateSourceConfig entry per dataset in packages/shared/src/state-sources.ts plus seeded DataSource rows. The connector factory, pipeline and publisher need no per state code changes.",
      states: statePages,
      generatedAt: new Date().toISOString(),
    };
  }

  async stateExpansionForState(stateSlug: string, stateNameHint?: string) {
    const state = await this.prisma.state.findFirst({
      where: { OR: [{ slug: stateSlug }, { code: stateSlug }] },
      select: { name: true, slug: true, code: true },
    });
    if (!state) throw new NotFoundException("state not found");
    void stateNameHint;
    const sources = await this.sourceInfos();
    const configs = stateSourceConfigsForState(state.slug);
    const configFor = (dataset: StateDatasetKind) => configs.find((c) => c.dataset === dataset) ?? null;

    const [stateBudgetLines, lgaBudgetLines, contracts, projects] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { verificationStatus: VISIBLE, state: { slug: state.slug }, budget: { tier: "STATE" } },
        select: { budget: { select: { fiscalYear: true } }, updatedAt: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.budgetLine.findMany({
        where: { verificationStatus: VISIBLE, state: { slug: state.slug }, budget: { tier: "LOCAL" } },
        select: { budget: { select: { fiscalYear: true } }, updatedAt: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.contract.findMany({
        where: { verificationStatus: VISIBLE, state: { slug: state.slug } },
        select: { awardDate: true, updatedAt: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: VISIBLE, state: { slug: state.slug } },
        select: { budgetYear: true, wardId: true, updatedAt: true, primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } },
        take: READ_CAP,
      }),
    ]);

    const yearRange = (years: number[]) =>
      years.length
        ? { start: `${Math.min(...years)}-01-01T00:00:00.000Z`, end: `${Math.max(...years)}-12-31T00:00:00.000Z`, years: [...new Set(years)].sort((a, b) => a - b) }
        : { start: null, end: null, years: [] as number[] };
    const latestOf = (dates: Array<Date | null>) => {
      const present = dates.filter((d): d is Date => d !== null).map((d) => d.toISOString());
      return present.length ? [...present].sort().at(-1) ?? null : null;
    };
    const datasetView = (
      dataset: StateDatasetKind,
      label: string,
      recordCount: number,
      period: ReturnType<typeof yearRange>,
      latestRecordAt: string | null,
      extra?: Record<string, unknown>,
    ) => {
      const config = configFor(dataset);
      const sourceInfo = config ? sources.get(config.slug) : undefined;
      return {
        dataset,
        label,
        recordCount,
        period,
        configured: config !== null,
        source: config
          ? {
              slug: config.slug,
              name: sourceInfo?.name ?? config.sourceName,
              publisherName: sourceInfo?.publisherName ?? config.publisherName,
              baseUrl: config.baseUrl,
              licenceNote: sourceInfo?.licenceNote ?? config.licenceNote,
              licenceName: config.licenceName,
              updateSchedule: sourceInfo?.updateSchedule ?? config.updateSchedule,
              extractionMethod: config.extractionMethod,
              connectorKey: config.connectorKey,
              liveFetchEnabled: config.liveFetchEnabled,
              // Last collection is the newest of the seeded source's last
              // import or snapshot and the newest record in this dataset.
              lastCollectedAt: latestOf([
                sourceInfo?.lastCollectedAt ? new Date(sourceInfo.lastCollectedAt) : null,
                latestRecordAt ? new Date(latestRecordAt) : null,
              ]),
            }
          : null,
        hasPublishedData: recordCount > 0,
        gapNote:
          recordCount > 0
            ? null
            : config
              ? `No ${label.toLowerCase()} records for ${state.name} are held in RepWatch yet. The configured source is ${config.sourceName}; reviewed imports will appear here with their period and source. Nothing is shown as zero published data.`
              : `No ${label.toLowerCase()} source is configured for ${state.name} yet and no records are held. Onboarding this state means adding its StateSourceConfig entries, not changing core code.`,
        ...(extra ?? {}),
      };
    };

    const datasets = [
      datasetView(
        "state-budget",
        "State budget",
        stateBudgetLines.length,
        yearRange(stateBudgetLines.map((l) => l.budget.fiscalYear)),
        latestOf(stateBudgetLines.map((l) => l.updatedAt)),
      ),
      datasetView(
        "state-contracts",
        "State contracts",
        contracts.length,
        yearRange(contracts.map((c) => (c.awardDate ? c.awardDate.getUTCFullYear() : null)).filter((v): v is number => v !== null)),
        latestOf(contracts.map((c) => c.updatedAt)),
      ),
      datasetView(
        "lga-budget",
        "LGA budgets",
        lgaBudgetLines.length,
        yearRange(lgaBudgetLines.map((l) => l.budget.fiscalYear)),
        latestOf(lgaBudgetLines.map((l) => l.updatedAt)),
      ),
      datasetView(
        "ward-projects",
        "Ward level projects",
        projects.length,
        yearRange(projects.map((p) => p.budgetYear).filter((v): v is number => v !== null)),
        latestOf(projects.map((p) => p.updatedAt)),
        { wardLevelRecordCount: projects.filter((p) => p.wardId !== null).length },
      ),
    ];

    return {
      state: { name: state.name, slug: state.slug, code: state.code },
      configured: configs.length > 0,
      configs: configs.map((c: StateSourceConfig) => ({
        slug: c.slug,
        dataset: c.dataset,
        connectorKey: c.connectorKey,
        licenceNote: c.licenceNote,
        updateSchedule: c.updateSchedule,
        liveFetchEnabled: c.liveFetchEnabled,
      })),
      datasets,
      hasAnyPublishedData: datasets.some((d) => d.hasPublishedData),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Transparency Index for federal plus every state, or one jurisdiction. */
  async transparencyIndex() {
    const states = await this.prisma.state.findMany({ select: { name: true, slug: true }, orderBy: { name: "asc" } });
    const jurisdictions = [
      await this.transparencyForScope({ type: "FEDERAL", slug: "federal", name: "Federal Government" }),
    ];
    for (const state of states) {
      jurisdictions.push(await this.transparencyForScope({ type: "STATE", slug: state.slug, name: state.name }));
    }
    return {
      measures: "published information only",
      disclaimer:
        "This index measures published information only: whether budgets, implementation reports, procurement records, allocation information and project data were published, and how recent they are. It does not measure corruption, effectiveness, value for money or service quality.",
      jurisdictions,
      challengeRoute: "/analytics/transparency-index/challenges",
      generatedAt: new Date().toISOString(),
    };
  }

  async transparencyIndexFor(type: string, slug: string, stateSlug?: string) {
    const upper = type.toUpperCase();
    if (upper === "FEDERAL") {
      return this.transparencyForScope({ type: "FEDERAL", slug: "federal", name: "Federal Government" });
    }
    if (upper === "STATE") {
      const state = await this.prisma.state.findFirst({ where: { OR: [{ slug }, { code: slug }] } });
      if (!state) throw new NotFoundException("state not found");
      return this.transparencyForScope({ type: "STATE", slug: state.slug, name: state.name });
    }
    if (upper === "LGA") {
      const resolvedStateSlug = stateSlug ?? slug;
      const lgaSlug = stateSlug ? slug : undefined;
      if (!lgaSlug) throw new NotFoundException("LGA index needs a state slug and an LGA slug");
      const state = await this.prisma.state.findFirst({ where: { OR: [{ slug: resolvedStateSlug }, { code: resolvedStateSlug }] } });
      if (!state) throw new NotFoundException("state not found");
      const lga = await this.prisma.lga.findUnique({ where: { stateId_slug: { stateId: state.id, slug: lgaSlug } } });
      if (!lga) throw new NotFoundException("LGA not found");
      return this.transparencyForScope({
        type: "LGA",
        slug: `${state.slug}/${lga.slug}`,
        name: `${lga.name}, ${state.name}`,
        stateSlug: state.slug,
        lgaSlug: lga.slug,
      });
    }
    throw new NotFoundException(`unknown jurisdiction type: ${type}`);
  }

  async submitChallenge(body: TransparencyChallengeBody) {
    const row = await this.prisma.transparencyChallenge.create({
      data: {
        jurisdictionType: body.jurisdictionType,
        jurisdictionSlug: body.jurisdictionSlug,
        componentKey: body.componentKey ?? null,
        message: body.message,
        contactEmail: body.contactEmail ?? null,
        supportingUrl: body.supportingUrl ?? null,
        status: "OPEN",
      },
    });
    return {
      id: row.id,
      reference: row.id,
      status: row.status,
      jurisdictionType: row.jurisdictionType,
      jurisdictionSlug: row.jurisdictionSlug,
      componentKey: row.componentKey,
      createdAt: row.createdAt.toISOString(),
      message:
        "Challenge received and stored for review. It changes no score until a moderator checks the evidence and publishes a correction through the methodology process.",
    };
  }

  async listChallenges(jurisdictionType?: string, jurisdictionSlug?: string) {
    const rows = await this.prisma.transparencyChallenge.findMany({
      where: {
        ...(jurisdictionType ? { jurisdictionType: jurisdictionType.toUpperCase() } : {}),
        ...(jurisdictionSlug ? { jurisdictionSlug } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        jurisdictionType: true,
        jurisdictionSlug: true,
        componentKey: true,
        message: true,
        supportingUrl: true,
        status: true,
        createdAt: true,
      },
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  private async transparencyForScope(scope: { type: string; slug: string; name: string; stateSlug?: string; lgaSlug?: string }) {
    const [budgetLines, releases, expenditures, contracts, allocations, projects] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { verificationStatus: VISIBLE, ...this.geoWhere(scope, "budgetLine") },
        select: {
          budget: { select: { fiscalYear: true } },
          updatedAt: true,
          primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
        },
        take: READ_CAP,
      }),
      this.prisma.budgetRelease.findMany({
        where: { verificationStatus: VISIBLE, budgetLine: this.geoWhere(scope, "budgetLine") },
        select: {
          periodStart: true,
          periodEnd: true,
          releaseDate: true,
          updatedAt: true,
          budgetLine: { select: { primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } } },
        },
        take: READ_CAP,
      }),
      this.prisma.expenditure.findMany({
        where: { verificationStatus: VISIBLE, budgetLine: this.geoWhere(scope, "budgetLine") },
        select: {
          periodStart: true,
          periodEnd: true,
          updatedAt: true,
          budgetLine: { select: { primarySourceRecord: { select: { dataSource: { select: { slug: true } } } } } },
        },
        take: READ_CAP,
      }),
      this.prisma.contract.findMany({
        where: { verificationStatus: VISIBLE, ...this.geoWhere(scope, "contract") },
        select: {
          awardDate: true,
          updatedAt: true,
          primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
        },
        take: READ_CAP,
      }),
      this.prisma.allocation.findMany({
        where: { verificationStatus: VISIBLE, ...this.geoWhere(scope, "allocation") },
        select: {
          periodStart: true,
          periodEnd: true,
          updatedAt: true,
          primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
        },
        take: READ_CAP,
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: VISIBLE, ...this.geoWhere(scope, "project") },
        select: {
          budgetYear: true,
          startDate: true,
          updatedAt: true,
          primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
        },
        take: READ_CAP,
      }),
    ]);

    const yearEnd = (year: number) => `${year}-12-31T00:00:00.000Z`;
    const yearStart = (year: number) => `${year}-01-01T00:00:00.000Z`;
    const budgetsEvidence = evidenceFromRows({
      componentKey: "publishedBudgets",
      rows: budgetLines.map((l) => ({
        periodKey: String(l.budget.fiscalYear),
        periodStart: yearStart(l.budget.fiscalYear),
        periodEnd: yearEnd(l.budget.fiscalYear),
        latestAt: l.updatedAt.toISOString(),
        sourceSlug: l.primarySourceRecord?.dataSource.slug ?? null,
      })),
    });
    const implementationRows = [
      ...releases.map((r) => {
        const date = r.periodStart ?? r.releaseDate;
        return {
          periodKey: date ? String(date.getUTCFullYear()) : null,
          periodStart: (r.periodStart ?? r.releaseDate)?.toISOString() ?? null,
          periodEnd: (r.periodEnd ?? r.releaseDate)?.toISOString() ?? null,
          latestAt: r.updatedAt.toISOString(),
          sourceSlug: r.budgetLine.primarySourceRecord?.dataSource.slug ?? null,
        };
      }),
      ...expenditures.map((e) => ({
        periodKey: e.periodStart ? String(e.periodStart.getUTCFullYear()) : null,
        periodStart: e.periodStart?.toISOString() ?? null,
        periodEnd: e.periodEnd?.toISOString() ?? null,
        latestAt: e.updatedAt.toISOString(),
        sourceSlug: e.budgetLine.primarySourceRecord?.dataSource.slug ?? null,
      })),
    ];
    const implementationEvidence = evidenceFromRows({ componentKey: "implementationReports", rows: implementationRows });
    const procurementEvidence = evidenceFromRows({
      componentKey: "procurementRecords",
      rows: contracts.map((c) => ({
        periodKey: c.awardDate ? String(c.awardDate.getUTCFullYear()) : null,
        periodStart: c.awardDate?.toISOString() ?? null,
        periodEnd: c.awardDate?.toISOString() ?? null,
        latestAt: c.updatedAt.toISOString(),
        sourceSlug: c.primarySourceRecord?.dataSource.slug ?? null,
      })),
    });
    const allocationEvidence = evidenceFromRows({
      componentKey: "allocationInformation",
      rows: allocations.map((a) => ({
        periodKey: monthKeyOf(a.periodStart.toISOString()),
        periodStart: a.periodStart.toISOString(),
        periodEnd: a.periodEnd.toISOString(),
        latestAt: a.updatedAt.toISOString(),
        sourceSlug: a.primarySourceRecord?.dataSource.slug ?? null,
      })),
    });
    const projectEvidence = evidenceFromRows({
      componentKey: "projectData",
      rows: projects.map((p) => {
        const year = p.budgetYear ?? (p.startDate ? p.startDate.getUTCFullYear() : null);
        return {
          periodKey: year ? String(year) : null,
          periodStart: year ? yearStart(year) : (p.startDate?.toISOString() ?? null),
          periodEnd: year ? yearEnd(year) : (p.startDate?.toISOString() ?? null),
          latestAt: p.updatedAt.toISOString(),
          sourceSlug: p.primarySourceRecord?.dataSource.slug ?? null,
        };
      }),
    });

    const allRows = [
      ...budgetLines.map((l) => ({ end: yearEnd(l.budget.fiscalYear), at: l.updatedAt.toISOString() })),
      ...implementationRows.map((r) => ({ end: r.periodEnd, at: r.latestAt })),
      ...contracts.map((c) => ({ end: c.awardDate?.toISOString() ?? null, at: c.updatedAt.toISOString() })),
      ...allocations.map((a) => ({ end: a.periodEnd.toISOString(), at: a.updatedAt.toISOString() })),
      ...projects.map((p) => ({ end: p.budgetYear ? yearEnd(p.budgetYear) : (p.startDate?.toISOString() ?? null), at: p.updatedAt.toISOString() })),
    ];
    const ends = allRows.map((r) => r.end).filter((v): v is string => Boolean(v));
    const ats = allRows.map((r) => r.at).filter((v): v is string => Boolean(v));
    const timelinessEvidence: TransparencyEvidence = {
      componentKey: "timeliness",
      recordCount: allRows.length,
      periodStart: ends.length ? [...ends].sort()[0] : null,
      periodEnd: ends.length ? [...ends].sort().at(-1) ?? null : null,
      distinctPeriods: new Set(ends.map((v) => v.slice(0, 4))).size,
      latestEvidenceAt: ats.length ? [...ats].sort().at(-1) ?? null : null,
      // Sum of per component distinct sources. A source feeding two
      // components counts twice here, which is stated in the method as
      // component source counts rather than distinct publishers.
      sourceCount:
        budgetsEvidence.sourceCount +
        implementationEvidence.sourceCount +
        procurementEvidence.sourceCount +
        allocationEvidence.sourceCount +
        projectEvidence.sourceCount,
    };

    return computeTransparencyIndex({
      jurisdictionType: scope.type,
      jurisdictionSlug: scope.slug,
      jurisdictionName: scope.name,
      evidence: [budgetsEvidence, implementationEvidence, procurementEvidence, allocationEvidence, projectEvidence, timelinessEvidence],
      nowIso: new Date().toISOString(),
    });
  }

  private geoWhere(scope: { type: string; slug: string; stateSlug?: string; lgaSlug?: string }, kind: "budgetLine" | "contract" | "allocation" | "project") {
    if (scope.type === "FEDERAL") {
      if (kind === "budgetLine") return { budget: { tier: "FEDERAL" as never } };
      if (kind === "allocation") return { tier: "FEDERAL" as never };
      return { stateId: null };
    }
    if (scope.type === "STATE") {
      return { state: { OR: [{ slug: scope.slug }, { code: scope.slug }] } };
    }
    // LGA scope
    return { lga: { slug: scope.lgaSlug ?? "", state: { slug: scope.stateSlug ?? "" } } };
  }

  private async fetchBudgetRows(tier: string | undefined, query: AnalyticsQuery) {
    const rows = await this.prisma.budgetLine.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(tier ? { budget: { tier: tier as never, ...(query.year ? { fiscalYear: query.year } : {}) } } : query.year ? { budget: { fiscalYear: query.year } } : {}),
        ...(query.state ? { state: { OR: [{ slug: query.state }, { code: query.state }] } } : {}),
      },
      select: {
        proposedAmount: true,
        approvedAmount: true,
        revisedAmount: true,
        budget: { select: { fiscalYear: true, tier: true } },
        institution: { select: { name: true } },
        state: { select: { name: true, slug: true } },
        primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
      },
      take: READ_CAP,
    });
    const mapped = rows.map((row) => ({
      fiscalYear: row.budget.fiscalYear,
      tier: row.budget.tier,
      stateName: row.state?.name ?? null,
      stateSlug: row.state?.slug ?? null,
      institutionName: row.institution.name,
      proposedAmount: row.proposedAmount?.toString() ?? null,
      approvedAmount: row.approvedAmount?.toString() ?? null,
      revisedAmount: row.revisedAmount?.toString() ?? null,
      sourceSlug: row.primarySourceRecord?.dataSource.slug ?? null,
    }));
    return { rows: mapped as Array<BudgetTrendRow & { sourceSlug: string | null }>, sources: await this.sourceInfos(), capped: rows.length >= READ_CAP };
  }

  private async fetchAllocations(query: AnalyticsQuery) {
    const rows = await this.prisma.allocation.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(query.tier ? { tier: query.tier } : {}),
        ...(query.state ? { state: { OR: [{ slug: query.state }, { code: query.state }] } } : {}),
        ...(query.year
          ? { periodStart: { gte: new Date(`${query.year}-01-01T00:00:00.000Z`), lt: new Date(`${query.year + 1}-01-01T00:00:00.000Z`) } }
          : {}),
      },
      select: {
        tier: true,
        amount: true,
        periodStart: true,
        periodEnd: true,
        state: { select: { name: true } },
        lga: { select: { name: true } },
        primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
      },
      orderBy: { periodStart: "asc" },
      take: READ_CAP,
    });
    const mapped = rows.map((row) => ({
      tier: row.tier,
      stateName: row.state?.name ?? null,
      lgaName: row.lga?.name ?? null,
      amount: row.amount.toString(),
      periodStart: row.periodStart.toISOString(),
      periodEnd: row.periodEnd.toISOString(),
      sourceSlug: row.primarySourceRecord?.dataSource.slug ?? null,
    }));
    return { rows: mapped as Array<FaacRow & { sourceSlug: string | null }>, sources: await this.sourceInfos(), capped: rows.length >= READ_CAP };
  }

  private async fetchContracts(query: AnalyticsQuery) {
    const rows = await this.prisma.contract.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(query.state ? { state: { OR: [{ slug: query.state }, { code: query.state }] } } : {}),
        ...(query.year
          ? { awardDate: { gte: new Date(`${query.year}-01-01T00:00:00.000Z`), lt: new Date(`${query.year + 1}-01-01T00:00:00.000Z`) } }
          : {}),
      },
      select: {
        awardDate: true,
        awardValue: true,
        category: true,
        procuringEntity: { select: { name: true } },
        contractor: { select: { name: true } },
        state: { select: { name: true } },
        primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
      },
      orderBy: { awardDate: "desc" },
      take: READ_CAP,
    });
    const mapped = rows.map((row) => ({
      awardDate: row.awardDate?.toISOString() ?? null,
      awardValue: row.awardValue?.toString() ?? null,
      procuringEntityName: row.procuringEntity.name,
      contractorName: row.contractor?.name ?? null,
      category: row.category,
      stateName: row.state?.name ?? null,
      sourceSlug: row.primarySourceRecord?.dataSource.slug ?? null,
    }));
    return { rows: mapped as Array<ContractRow & { stateName: string | null; sourceSlug: string | null }>, sources: await this.sourceInfos(), capped: rows.length >= READ_CAP };
  }

  private async fetchProjects(query: AnalyticsQuery) {
    const rows = await this.prisma.project.findMany({
      where: {
        verificationStatus: VISIBLE,
        ...(query.state ? { state: { OR: [{ slug: query.state }, { code: query.state }] } } : {}),
        ...(query.year ? { budgetYear: query.year } : {}),
      },
      select: {
        status: true,
        tier: true,
        budgetYear: true,
        expectedCompletionDate: true,
        actualCompletionDate: true,
        startDate: true,
        constituency: { select: { name: true } },
        state: { select: { name: true } },
        primarySourceRecord: { select: { dataSource: { select: { slug: true } } } },
      },
      take: READ_CAP,
    });
    const mapped = rows.map((row) => ({
      status: row.status,
      tier: row.tier,
      budgetYear: row.budgetYear,
      expectedCompletionDate: row.expectedCompletionDate?.toISOString() ?? null,
      actualCompletionDate: row.actualCompletionDate?.toISOString() ?? null,
      constituencyName: row.constituency?.name ?? null,
      stateName: row.state?.name ?? null,
      sourceSlug: row.primarySourceRecord?.dataSource.slug ?? null,
    }));
    return { rows: mapped as ProjectRow[] & Array<{ sourceSlug: string | null }>, sources: await this.sourceInfos(), capped: rows.length >= READ_CAP };
  }

  private async sourceInfos(): Promise<Map<string, SourceInfo>> {
    const [sources, snapshots, jobs] = await Promise.all([
      this.prisma.dataSource.findMany({
        select: { id: true, slug: true, name: true, publisherName: true, termsNotes: true, licenceName: true, updateSchedule: true },
      }),
      this.prisma.sourceSnapshot.groupBy({
        by: ["dataSourceId"],
        _max: { importedAt: true },
      }),
      this.prisma.importJob.groupBy({
        by: ["dataSourceId"],
        _max: { finishedAt: true, createdAt: true },
      }),
    ]);
    const snapshotById = new Map(snapshots.map((s) => [s.dataSourceId, s._max.importedAt]));
    const jobById = new Map(jobs.map((j) => [j.dataSourceId, j._max.finishedAt ?? j._max.createdAt]));
    const map = new Map<string, SourceInfo>();
    for (const source of sources) {
      const dates = [snapshotById.get(source.id), jobById.get(source.id)].filter((v): v is Date => Boolean(v));
      map.set(source.slug, {
        slug: source.slug,
        name: source.name,
        publisherName: source.publisherName,
        licenceNote: source.termsNotes ?? source.licenceName ?? null,
        updateSchedule: source.updateSchedule ?? null,
        lastCollectedAt: dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))).toISOString() : sourceSnapshotFallback(dates),
      });
    }
    return map;
  }

  private sourceCoverage(
    sources: Map<string, SourceInfo>,
    slugs: Set<string>,
    countsBySlug: Map<string, number>,
  ): ReportSourceCoverage[] {
    return [...slugs]
      .sort()
      .map((slug) => {
        const info = sources.get(slug);
        return {
          slug,
          name: info?.name ?? slug,
          publisherName: info?.publisherName ?? "Unknown publisher",
          licenceNote: info?.licenceNote ?? null,
          updateSchedule: info?.updateSchedule ?? null,
          lastCollectedAt: info?.lastCollectedAt ?? null,
          recordCount: countsBySlug.get(slug) ?? 0,
        };
      });
  }

  private coverageForRows(args: {
    recordCount: number;
    periodStart: string | null;
    periodEnd: string | null;
    institutions: string[];
    states: string[];
    sources: Map<string, SourceInfo>;
    sourceSlugs: string[];
    capped?: boolean;
    totalLgasNamed?: number;
  }) {
    const counts = new Map<string, number>();
    for (const slug of args.sourceSlugs) {
      if (!slug) continue;
      counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    let coverage = coverageFrom({
      recordCount: args.recordCount,
      periodStart: args.periodStart,
      periodEnd: args.periodEnd,
      institutions: args.institutions.filter(Boolean),
      states: args.states.filter(Boolean),
      sources: this.sourceCoverage(args.sources, new Set(counts.keys()), counts),
      capped: args.capped ?? false,
    });
    if (args.totalLgasNamed !== undefined) {
      coverage = {
        ...coverage,
        note: `${coverage.note} The report lists against ${args.totalLgasNamed} seeded LGAs.`,
      };
    }
    return coverage;
  }

  private envelope<T>(key: AnalyticsReportKey, coverage: ReturnType<typeof coverageFrom>, method: string, data: T) {
    const definition = ANALYTICS_REPORTS.find((r) => r.key === key);
    if (!definition) throw new NotFoundException(`unknown analytics report: ${key}`);
    return {
      reportKey: key,
      title: definition.title,
      description: definition.description,
      period: {
        start: coverage.periodStart,
        end: coverage.periodEnd,
        label: periodLabel(coverage.periodStart, coverage.periodEnd),
      },
      method,
      coverage,
      generatedAt: new Date().toISOString(),
      data,
    } satisfies AnalyticsReportEnvelope<T>;
  }
}

function constMin(values: string[]): string | null {
  const present = values.filter(Boolean);
  return present.length ? [...present].sort()[0] : null;
}

function constMax(values: string[]): string | null {
  const present = values.filter(Boolean);
  return present.length ? [...present].sort().at(-1) ?? null : null;
}

function sourceSnapshotFallback(dates: Date[]): string | null {
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))).toISOString() : null;
}
