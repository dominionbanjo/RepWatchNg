import { Controller, Get, Header, NotFoundException, Param, Query } from "@nestjs/common";
import { budgetCategoryLabel, budgetCategorySlug, correctableField, OBSERVATION_KIND_LABELS } from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { getBudgetLineStageFigures, getContractStageFigures } from "../finance/money-stages.service";
import { Public } from "../identity/decorators";
import { classifyOfficeKind, isPubliclyVisible } from "../ingestion/geography-coverage";
import { projectStatusEvidence, representativeLevels } from "../people/people-shaping";
import {
  PUBLIC_VERIFICATION_STATUSES,
  allocationsToCsv,
  boundaryMeta,
  budgetLineIndicators,
  budgetStageTotals,
  budgetStageTotalsNote,
  buildContractLifecycle,
  contractorCurrencyTotals,
  coverageStat,
  groupContractorAwardsByInstitution,
  groupRepresentatives,
  monthlyAllocationSeries,
  periodLabel,
  representativeSlotFor,
  sumDecimalStrings,
  yearlyMoneyTotals,
  type AllocationCsvRow,
  type BudgetLineIndicatorInput,
} from "./explorer-shaping";

/**
 * Stage 6 public discovery shell reads (blueprint 02-ui-spec homepage,
 * explorer and finder pages; 05-nest-modules geography, analytics and
 * projects rows). Everything here is public, carries its period, source
 * and verification status, and returns null (never zero) for figures
 * that have not been published yet.
 */
@Controller()
export class ExplorerController {
  constructor(private readonly prisma: PrismaService) {}

  private async stateByRef(ref?: string) {
    if (!ref) return null;
    return this.prisma.state.findFirst({ where: { OR: [{ slug: ref }, { code: ref }] } });
  }

  private sourceNames(rows: Array<{ primarySourceRecord?: { dataSource?: { name?: string } } | null }>): string | null {
    const names = [...new Set(rows.map((r) => r.primarySourceRecord?.dataSource?.name).filter(Boolean) as string[])].sort();
    return names.length ? names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "") : null;
  }

  private sourceOf(record: { dataSource: { name: string; slug: string }; sourceSnapshot: { documentName: string | null; sourceUrl: string | null; publishingInstitutionName: string | null } | null } | null | undefined) {
    if (!record) return null;
    return {
      name: record.dataSource.name,
      slug: record.dataSource.slug,
      documentName: record.sourceSnapshot?.documentName ?? null,
      sourceUrl: record.sourceSnapshot?.sourceUrl ?? null,
      publisherName: record.sourceSnapshot?.publishingInstitutionName ?? null,
    };
  }

  private clampLimit(raw: string | undefined, fallback: number, max = 100): number {
    const n = Number.parseInt(raw ?? "", 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(n, 1), max);
  }

  private clampOffset(raw: string | undefined): number {
    const n = Number.parseInt(raw ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // ---------------------------------------------------------------- states

  // Lightweight state and LGA lists for the Stage 9 public forms, so the
  // report form does not need the full state profile payload.
  @Get("geo/states")
  @Public()
  async geoStates() {
    const rows = await this.prisma.state.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, code: true },
    });
    return rows;
  }

  @Get("geo/states/:stateRef/lgas")
  @Public()
  async geoLgas(@Param("stateRef") stateRef: string) {
    const state = await this.prisma.state.findFirst({
      where: { OR: [{ id: stateRef }, { slug: stateRef }, { code: stateRef }] },
      select: { id: true },
    });
    if (!state) throw new NotFoundException("state not found");
    return this.prisma.lga.findMany({
      where: { stateId: state.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, sourceCode: true },
    });
  }

  @Get("states")
  @Public()
  async listStates() {
    const rows = await this.prisma.state.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: { select: { lgas: true, allocations: { where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } } } } },
        boundaries: { where: { loadedAt: { not: null } }, select: { id: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      slug: s.slug,
      code: s.code,
      isFederalCapital: s.isFederalCapital,
      latitude: s.latitude,
      longitude: s.longitude,
      lgaCount: s._count.lgas,
      faacRecordCount: s._count.allocations,
      boundaryLoaded: s.boundaries.length > 0,
      href: `/explore/states/${s.slug}`,
    }));
  }

  @Get("states/:slug")
  @Public()
  async stateProfile(@Param("slug") slug: string) {
    const state = await this.stateByRef(slug);
    if (!state) throw new NotFoundException("state not found");

    const [
      lgas,
      budgets,
      budgetLines,
      allocations,
      contracts,
      projects,
      institutions,
      tenures,
      boundaryRow,
    ] = await Promise.all([
      this.prisma.lga.findMany({
        where: { stateId: state.id },
        orderBy: { name: "asc" },
        include: {
          _count: { select: { allocations: { where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } } } } },
          boundaries: { where: { loadedAt: { not: null } }, select: { id: true } },
        },
      }),
      this.prisma.budget.findMany({
        where: {
          verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
          institution: { stateId: state.id },
        },
        orderBy: { fiscalYear: "desc" },
        take: 100,
        include: {
          institution: { select: { id: true, name: true, slug: true } },
          primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        },
      }),
      this.prisma.budgetLine.findMany({
        where: {
          verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
          institution: { stateId: state.id },
        },
        take: 2000,
        select: {
          budget: { select: { fiscalYear: true } },
          releases: { select: { amount: true } },
          expenditures: { select: { amount: true } },
        },
      }),
      this.prisma.allocation.findMany({
        where: {
          verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
          stateId: state.id,
        },
        orderBy: { periodStart: "asc" },
        take: 2000,
        select: { periodStart: true, amount: true },
      }),
      this.prisma.contract.findMany({
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] }, stateId: state.id },
        orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        take: 5,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
          primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        },
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] }, stateId: state.id },
        orderBy: { updatedAt: "desc" },
        take: 5,
        include: {
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
          fundingInstitution: { select: { id: true, name: true, slug: true } },
        },
      }),
      this.prisma.institution.findMany({
        where: {
          verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
          stateId: state.id,
          primarySourceRecordId: { not: null },
          verifiedAt: { not: null },
        },
        orderBy: { name: "asc" },
        take: 100,
        include: { type: true },
      }),
      this.prisma.officeTenure.findMany({
        where: {
          OR: [{ office: { stateId: state.id } }, { office: { constituency: { stateId: state.id } } }],
        },
        orderBy: { startDate: "desc" },
        take: 500,
        include: {
          official: { include: { affiliations: { include: { party: true } } } },
          office: {
            include: {
              institution: { select: { id: true, name: true, slug: true } },
              constituency: { select: { id: true, name: true, slug: true, kind: true } },
            },
          },
        },
      }),
      this.prisma.boundary.findFirst({
        where: { stateId: state.id, loadedAt: { not: null } },
        select: { licenceNote: true, loadedAt: true },
      }),
    ]);

    const contractAgg = await this.prisma.contract.aggregate({
      where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] }, stateId: state.id },
      _sum: { awardValue: true },
      _count: true,
      _min: { awardDate: true },
      _max: { awardDate: true },
    });
    const projectStatusRows = await this.prisma.project.groupBy({
      by: ["status"],
      where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] }, stateId: state.id },
      _count: { _all: true },
    });

    const visibleTenures = tenures.filter((t) =>
      isPubliclyVisible({
        verificationStatus: t.official.verificationStatus,
        hasSourceRecord: Boolean(t.official.primarySourceRecordId),
        verifiedAt: t.official.verifiedAt,
      }),
    );
    const tenureView = (t: (typeof visibleTenures)[number]) => ({
      fullName: t.official.fullName,
      slug: t.official.slug,
      href: `/officials/${t.official.slug}`,
      officeTitle: t.office.title,
      party: t.official.affiliations[0]
        ? { name: t.official.affiliations[0].party.name, abbreviation: t.official.affiliations[0].party.abbreviation }
        : null,
      institution: t.office.institution,
      constituency: t.office.constituency,
      startDate: t.startDate.toISOString(),
      endDate: t.endDate?.toISOString() ?? null,
      isCurrent: t.endDate === null,
      verificationStatus: t.official.verificationStatus,
    });
    const governorAdmin = visibleTenures
      .filter((t) => ["GOVERNOR", "DEPUTY_GOVERNOR"].includes(representativeSlotFor(t.office.title) ?? ""))
      .map(tenureView);
    const assembly = visibleTenures
      .filter((t) => t.endDate === null && representativeSlotFor(t.office.title) === "STATE_ASSEMBLY_MEMBER")
      .map(tenureView);
    const historicalAdministrations = visibleTenures
      .filter((t) => t.endDate !== null && representativeSlotFor(t.office.title) === "GOVERNOR")
      .map(tenureView);

    const implementationByYear = new Map<number, { released: string[]; expenditure: string[] }>();
    for (const line of budgetLines) {
      const year = line.budget.fiscalYear;
      const entry = implementationByYear.get(year) ?? { released: [], expenditure: [] };
      entry.released.push(...line.releases.map((r) => r.amount.toString()));
      entry.expenditure.push(...line.expenditures.map((e) => e.amount.toString()));
      implementationByYear.set(year, entry);
    }

    const faacYearly = yearlyMoneyTotals(allocations.map((a) => ({ date: a.periodStart, amount: a.amount.toString() })));
    const lgasWithFaac = lgas.filter((l) => l._count.allocations > 0).length;

    return {
      id: state.id,
      name: state.name,
      slug: state.slug,
      code: state.code,
      isFederalCapital: state.isFederalCapital,
      latitude: state.latitude,
      longitude: state.longitude,
      boundaryLoaded: Boolean(boundaryRow),
      boundaryLicenceNote: boundaryRow?.licenceNote ?? null,
      lgaCount: lgas.length,
      lgasWithFaacHistory: lgasWithFaac,
      governorAndAdministration: governorAdmin,
      historicalAdministrations,
      assemblyRepresentatives: assembly,
      budgetsByYear: budgets.map((b) => ({
        id: b.id,
        fiscalYear: b.fiscalYear,
        title: b.title,
        status: b.status,
        institution: b.institution,
        proposedAmount: b.proposedAmount?.toString() ?? null,
        approvedAmount: b.approvedAmount?.toString() ?? null,
        revisedAmount: b.revisedAmount?.toString() ?? null,
        currency: b.currency,
        verificationStatus: b.verificationStatus,
        source: this.sourceOf(b.primarySourceRecord),
      })),
      budgetImplementationByYear: [...implementationByYear.entries()]
        .sort(([a], [b]) => b - a)
        .map(([fiscalYear, sums]) => ({
          fiscalYear,
          releasedAmount: sumDecimalStrings(sums.released),
          expenditureAmount: sumDecimalStrings(sums.expenditure),
          coverageNote:
            "Released and expenditure amounts are separate money stages (blueprint Section 3.2), each summed only where a published record exists.",
        })),
      faacHistory: {
        yearlyTotals: faacYearly,
        recordCount: allocations.length,
        period: allocations.length
          ? periodLabel(allocations[0].periodStart, allocations[allocations.length - 1].periodStart)
          : null,
        coverageNote:
          allocations.length === 0
            ? `No FAAC allocation history has been published for ${state.name} yet. Nothing is shown as zero.`
            : `${allocations.length} published FAAC records for ${state.name}; ${lgasWithFaac} of ${lgas.length} LGAs have local-tier history. FAAC is an intergovernmental transfer, not a project budget.`,
        monthlySeries: monthlyAllocationSeries(allocations.map((a) => ({ periodStart: a.periodStart, amount: a.amount.toString() }))),
      },
      procurement: {
        documentedContractCount: contractAgg._count,
        documentedAwardTotal: contractAgg._sum.awardValue?.toString() ?? null,
        period: periodLabel(contractAgg._min.awardDate, contractAgg._max.awardDate),
        recentContracts: contracts.map((c) => this.contractView(c)),
        href: `/contracts?state=${state.slug}`,
      },
      projects: {
        byStatus: projectStatusRows.map((r) => ({ status: r.status, count: r._count._all })),
        recentProjects: projects.map((p) => this.projectView(p)),
        href: `/projects?state=${state.slug}`,
      },
      ministriesAndAgencies: institutions.map((i) => ({
        id: i.id,
        name: i.name,
        slug: i.slug,
        acronym: i.acronym,
        type: i.type.code,
        href: `/institutions/${i.slug}`,
      })),
      lgas: lgas.map((l) => ({
        id: l.id,
        name: l.name,
        slug: l.slug,
        sourceCode: l.sourceCode,
        latitude: l.latitude,
        longitude: l.longitude,
        hasFaacHistory: l._count.allocations > 0,
        faacRecordCount: l._count.allocations,
        boundaryLoaded: l.boundaries.length > 0,
        href: `/explore/states/${state.slug}/lgas/${l.slug}`,
      })),
      coverageGaps: [
        ...(budgets.length === 0 ? [`No state budget has been published for ${state.name} yet.`] : []),
        ...(allocations.length === 0 ? [`No FAAC history has been published for ${state.name} yet.`] : []),
        ...(contracts.length === 0 ? [`No procurement records have been published for ${state.name} yet.`] : []),
        ...(projects.length === 0 ? [`No tracked projects have been published for ${state.name} yet.`] : []),
        ...(!boundaryRow ? ["State boundary geometry has not been loaded yet; the map uses the centroid marker."] : []),
      ],
    };
  }

  // ------------------------------------------------------------- boundaries

  @Get("boundaries")
  @Public()
  async boundaries(@Query("kind") kindRaw?: string, @Query("state") stateRef?: string) {
    const kind = (kindRaw ?? "STATE").toUpperCase() === "LGA" ? "LGA" : "STATE";
    type Row = {
      slug: string;
      name: string;
      source_code: string;
      latitude: number | null;
      longitude: number | null;
      state_slug: string | null;
      state_name: string | null;
      geojson: string | null;
      licence_note: string | null;
    };
    let rows: Row[];
    if (kind === "STATE") {
      rows = await this.prisma.$queryRawUnsafe<Row[]>(
        `SELECT s.slug AS slug, s.name AS name, s.code AS source_code, s.latitude AS latitude, s.longitude AS longitude,
                NULL AS state_slug, NULL AS state_name, ST_AsGeoJSON(b.geo) AS geojson, b.licence_note AS licence_note
           FROM states s
           LEFT JOIN boundaries b ON b.state_id = s.id AND b.kind = 'STATE' AND b.geo IS NOT NULL
           ORDER BY s.name ASC`,
      );
    } else {
      const state = stateRef ? await this.stateByRef(stateRef) : null;
      rows = await this.prisma.$queryRawUnsafe<Row[]>(
        `SELECT l.slug AS slug, l.name AS name, l.source_code AS source_code, l.latitude AS latitude, l.longitude AS longitude,
                s.slug AS state_slug, s.name AS state_name, ST_AsGeoJSON(b.geo) AS geojson, b.licence_note AS licence_note
           FROM lgas l
           JOIN states s ON s.id = l.state_id
           LEFT JOIN boundaries b ON b.lga_id = l.id AND b.kind = 'LGA' AND b.geo IS NOT NULL
           WHERE ($1::text IS NULL OR s.slug = $1 OR s.code = $1)
           ORDER BY s.name ASC, l.name ASC`,
        state?.slug ?? null,
      );
    }
    const features = rows.map((r) => {
      const loaded = Boolean(r.geojson);
      let geometry: { type: string; coordinates: unknown } | null = null;
      if (r.geojson) {
        try {
          geometry = JSON.parse(r.geojson) as { type: string; coordinates: unknown };
        } catch {
          geometry = null;
        }
      }
      if (!geometry && r.longitude !== null && r.latitude !== null) {
        geometry = { type: "Point", coordinates: [r.longitude, r.latitude] };
      }
      return {
        type: "Feature" as const,
        id: kind === "STATE" ? r.slug : `${r.state_slug}/${r.slug}`,
        properties: {
          kind,
          slug: r.slug,
          name: r.name,
          stateSlug: kind === "STATE" ? r.slug : r.state_slug,
          stateName: kind === "STATE" ? r.name : r.state_name,
          sourceCode: r.source_code,
          boundaryLoaded: loaded,
          centroid:
            r.longitude !== null && r.latitude !== null ? { lng: r.longitude, lat: r.latitude } : null,
        },
        geometry,
      };
    });
    const loadedCount = features.filter((f) => f.properties.boundaryLoaded).length;
    return {
      type: "FeatureCollection" as const,
      features,
      meta: boundaryMeta(kind, features.length, loadedCount),
    };
  }

  // ------------------------------------------------------------- statistics

  @Get("statistics")
  @Public()
  async statistics(@Query("year") yearRaw?: string) {
    const requestedYear = Number.parseInt(yearRaw ?? "", 10);
    const publicWhere = { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } };

    const federalBudgets = await this.prisma.budget.findMany({
      where: { tier: "FEDERAL", ...publicWhere, approvedAmount: { not: null } },
      select: {
        fiscalYear: true,
        approvedAmount: true,
        primarySourceRecord: { include: { dataSource: true } },
      },
      orderBy: { fiscalYear: "desc" },
      take: 500,
    });
    const budgetYear = Number.isFinite(requestedYear)
      ? requestedYear
      : (federalBudgets[0]?.fiscalYear ?? null);
    const budgetRows = budgetYear === null ? [] : federalBudgets.filter((b) => b.fiscalYear === budgetYear);
    const approvedFederalBudget = coverageStat({
      key: "approvedFederalBudget",
      label: "Approved federal budget",
      value: sumDecimalStrings(budgetRows.map((b) => b.approvedAmount?.toString())),
      year: budgetYear,
      periodStart: budgetYear === null ? null : `${budgetYear}-01-01T00:00:00.000Z`,
      periodEnd: budgetYear === null ? null : `${budgetYear}-12-31T00:00:00.000Z`,
      recordCount: budgetRows.length,
      sourceName: this.sourceNames(budgetRows),
      coverageNote:
        budgetRows.length === 0
          ? "No approved federal budget figure has been published yet. Nothing is shown as zero."
          : `${budgetRows.length} approved budget record${budgetRows.length === 1 ? "" : "s"} for fiscal year ${budgetYear}. Approved amounts only; proposed and revised figures are labelled separately in the budgets list.`,
      href: budgetYear === null ? "/budgets?tier=FEDERAL" : `/budgets?tier=FEDERAL&year=${budgetYear}`,
    });

    const contractAgg = await this.prisma.contract.aggregate({
      where: { ...publicWhere, awardValue: { not: null } },
      _sum: { awardValue: true },
      _count: true,
      _min: { awardDate: true },
      _max: { awardDate: true },
    });
    const contractSources = await this.prisma.contract.findMany({
      where: { ...publicWhere, awardValue: { not: null } },
      select: { primarySourceRecord: { include: { dataSource: true } } },
      take: 200,
    });
    const latestAwardYear = contractAgg._max.awardDate?.getUTCFullYear() ?? null;
    const documentedContractAwards = coverageStat({
      key: "documentedContractAwards",
      label: "Documented contract awards",
      value: contractAgg._sum.awardValue?.toString() ?? null,
      year: latestAwardYear,
      periodStart: contractAgg._min.awardDate,
      periodEnd: contractAgg._max.awardDate,
      recordCount: contractAgg._count,
      sourceName: this.sourceNames(contractSources),
      coverageNote:
        contractAgg._count === 0
          ? "No documented contract awards have been published yet. Nothing is shown as zero."
          : `${contractAgg._count} documented awards with a published award value, ${periodLabel(contractAgg._min.awardDate, contractAgg._max.awardDate)}. Award values only; tender estimates and payments are separate figures.`,
      href: "/contracts",
    });

    const faacMax = await this.prisma.allocation.aggregate({
      where: { ...publicWhere },
      _max: { periodStart: true },
    });
    const faacYear = faacMax._max.periodStart?.getUTCFullYear() ?? null;
    let faacAllocations = coverageStat({
      key: "faacAllocations",
      label: "FAAC allocations",
      value: null,
      year: faacYear,
      periodStart: null,
      periodEnd: null,
      recordCount: 0,
      sourceName: null,
      coverageNote: "No FAAC allocation history has been published yet. Nothing is shown as zero.",
      href: "/allocations",
    });
    if (faacYear !== null) {
      const yearStart = new Date(Date.UTC(faacYear, 0, 1));
      const yearEnd = new Date(Date.UTC(faacYear, 11, 31, 23, 59, 59));
      const [faacAgg, faacLgas, faacSources] = await Promise.all([
        this.prisma.allocation.aggregate({
          where: { ...publicWhere, periodStart: { gte: yearStart, lte: yearEnd } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.allocation.groupBy({
          by: ["lgaId"],
          where: { ...publicWhere, tier: "LOCAL", periodStart: { gte: yearStart, lte: yearEnd }, lgaId: { not: null } },
        }),
        this.prisma.allocation.findMany({
          where: { ...publicWhere, periodStart: { gte: yearStart, lte: yearEnd } },
          select: { primarySourceRecord: { include: { dataSource: true } } },
          take: 200,
        }),
      ]);
      faacAllocations = coverageStat({
        key: "faacAllocations",
        label: "FAAC allocations",
        value: faacAgg._sum.amount?.toString() ?? null,
        year: faacYear,
        periodStart: yearStart,
        periodEnd: yearEnd,
        recordCount: faacAgg._count,
        sourceName: this.sourceNames(faacSources),
        coverageNote: `${faacAgg._count} published FAAC records in ${faacYear}, covering ${faacLgas.length} LGAs at the local tier. FAAC is an intergovernmental transfer for the period shown, not a project budget.`,
        href: `/allocations?year=${faacYear}`,
      });
    }

    const [tracked, completed, awaiting] = await Promise.all([
      this.prisma.project.count({ where: { ...publicWhere } }),
      this.prisma.project.count({ where: { ...publicWhere, status: "COMPLETED" } }),
      this.prisma.project.count({ where: { ...publicWhere, status: "UNVERIFIED" } }),
    ]);
    const projectSources = await this.prisma.project.findMany({
      where: { ...publicWhere },
      select: { primarySourceRecord: { include: { dataSource: true } }, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    const projectSourceName = this.sourceNames(projectSources);
    const latestProjectYear = projectSources[0]?.updatedAt?.getUTCFullYear() ?? null;
    const countStat = (key: string, label: string, value: number, note: string, href: string) =>
      coverageStat({ key, label, value, year: latestProjectYear, periodStart: null, periodEnd: null, recordCount: value, sourceName: projectSourceName, coverageNote: note, href });
    const trackedProjects = countStat(
      "trackedProjects",
      "Tracked projects",
      tracked,
      tracked === 0
        ? "No projects are being tracked yet. The feed stays visible so the gap is explicit."
        : `${tracked} published projects across all nine tracking statuses.`,
      "/projects",
    );
    const completedProjects = countStat(
      "completedProjects",
      "Completed projects",
      completed,
      completed === 0 ? "No project is recorded as completed yet." : `${completed} of ${tracked} tracked projects carry the completed status.`,
      "/projects?status=COMPLETED",
    );
    const projectsAwaitingVerification = countStat(
      "projectsAwaitingVerification",
      "Projects awaiting verification",
      awaiting,
      awaiting === 0
        ? "No published project is currently waiting for verification."
        : `${awaiting} published projects still carry the unverified status. Stale updates alone never mark a project abandoned.`,
      "/projects?status=UNVERIFIED",
    );

    const items = [approvedFederalBudget, documentedContractAwards, faacAllocations, trackedProjects, completedProjects, projectsAwaitingVerification];
    return {
      generatedAt: new Date().toISOString(),
      items,
      approvedFederalBudget,
      documentedContractAwards,
      faacAllocations,
      trackedProjects,
      completedProjects,
      projectsAwaitingVerification,
    };
  }

  // ---------------------------------------------------------------- insights

  @Get("insights")
  @Public()
  async insights() {
    const publicWhere = { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } };
    const faacMax = await this.prisma.allocation.aggregate({ where: { ...publicWhere, tier: "LOCAL" }, _max: { periodStart: true } });
    const year = faacMax._max.periodStart?.getUTCFullYear() ?? null;

    const lgaTotals =
      year === null
        ? []
        : await this.prisma.allocation.groupBy({
            by: ["lgaId"],
            where: {
              ...publicWhere,
              tier: "LOCAL",
              lgaId: { not: null },
              periodStart: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31, 23, 59, 59)) },
            },
            _sum: { amount: true },
            _count: { _all: true },
          });
    const [ministryTotals, contractorTotals, staleProjects, capitalRows] = await Promise.all([
      this.prisma.contract.groupBy({
        by: ["procuringEntityId"],
        where: { ...publicWhere, awardValue: { not: null } },
        _sum: { awardValue: true },
        _count: { _all: true },
        orderBy: { procuringEntityId: "asc" },
        take: 200,
      }),
      this.prisma.contract.groupBy({
        by: ["contractorId"],
        where: { ...publicWhere, contractorId: { not: null } },
        _count: { _all: true },
        orderBy: { contractorId: "asc" },
        take: 200,
      }),
      this.prisma.project.findMany({
        where: { ...publicWhere, status: { notIn: ["COMPLETED", "ABANDONED"] } },
        orderBy: { updatedAt: "asc" },
        take: 5,
        include: { state: { select: { name: true, slug: true } } },
      }),
      this.prisma.expenditure.findMany({
        where: { kind: "CAPITAL", ...publicWhere },
        take: 1000,
        select: { amount: true, budgetLine: { select: { state: { select: { id: true, name: true, slug: true } } } } },
      }),
    ]);

    const lgaIds = lgaTotals.map((r) => r.lgaId).filter(Boolean) as string[];
    const lgaRows = lgaIds.length
      ? await this.prisma.lga.findMany({ where: { id: { in: lgaIds } }, include: { state: { select: { slug: true } } } })
      : [];
    const lgaById = new Map(lgaRows.map((l) => [l.id, l]));
    const topLgas = [...lgaTotals]
      .sort((a, b) => Number(b._sum?.amount?.toString() ?? "0") - Number(a._sum?.amount?.toString() ?? "0"))
      .slice(0, 5);

    const topMinistries = [...ministryTotals]
      .sort((a, b) => Number(b._sum?.awardValue?.toString() ?? "0") - Number(a._sum?.awardValue?.toString() ?? "0"))
      .slice(0, 5);
    const entityIds = topMinistries.map((r) => r.procuringEntityId);
    const entities = entityIds.length
      ? await this.prisma.institution.findMany({ where: { id: { in: entityIds } }, select: { id: true, name: true, slug: true } })
      : [];
    const entityById = new Map(entities.map((e) => [e.id, e]));

    const contractorIds = contractorTotals.map((r) => r.contractorId).filter(Boolean) as string[];
    const contractors = contractorIds.length
      ? await this.prisma.contractor.findMany({ where: { id: { in: contractorIds } }, select: { id: true, name: true, slug: true } })
      : [];
    const contractorById = new Map(contractors.map((c) => [c.id, c]));
    const repeatContractors = [...contractorTotals]
      .filter((r) => r._count._all >= 2)
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, 5);

    const capitalByState = new Map<string, { name: string; slug: string; amounts: string[] }>();
    for (const row of capitalRows) {
      const state = row.budgetLine.state;
      if (!state) continue;
      const entry = capitalByState.get(state.id) ?? { name: state.name, slug: state.slug, amounts: [] as string[] };
      entry.amounts.push(row.amount.toString());
      capitalByState.set(state.id, entry);
    }
    const topCapitalStates = [...capitalByState.values()]
      .map((e) => ({ ...e, total: sumDecimalStrings(e.amounts) }))
      .filter((e) => e.total !== null)
      .sort((a, b) => Number(b.total) - Number(a.total))
      .slice(0, 5);

    return {
      generatedAt: new Date().toISOString(),
      insights: [
        {
          key: "largestFaacLgas",
          title: "Largest FAAC allocations by LGA",
          description: "The five LGAs with the highest published local-tier FAAC totals in the latest allocation year.",
          period: year === null ? "No allocation year published yet" : `Calendar year ${year}`,
          source: "Published FAAC records (see allocations list for sources)",
          coverageNote: year === null ? "No local-tier FAAC history has been published yet." : `Ranked within ${lgaTotals.length} LGAs that have ${year} local-tier records. FAAC is a transfer, not a project budget.`,
          items: topLgas.flatMap((r) => {
            const lga = r.lgaId ? lgaById.get(r.lgaId) : undefined;
            const amount = r._sum?.amount;
            if (!lga || !amount) return [];
            return [{ label: `${lga.name} (${lga.state.slug})`, value: amount.toString(), currency: "NGN", href: `/explore/states/${lga.state.slug}/lgas/${lga.slug}` }];
          }),
          href: year === null ? "/allocations" : `/allocations?tier=LOCAL&year=${year}`,
        },
        {
          key: "capitalExecutionStates",
          title: "Highest recorded capital expenditure by state",
          description: "States ranked by the sum of published capital expenditure records. Coverage varies, so read the note with every figure.",
          period: "All published capital expenditure records",
          source: "Published expenditure records linked to budget lines",
          coverageNote: topCapitalStates.length === 0 ? "No capital expenditure records with a state link have been published yet." : `Based on capital expenditure records that name a state (${capitalRows.length} records sampled). Absence here usually means unpublished, not zero spending.`,
          items: topCapitalStates.map((s) => ({ label: s.name, value: s.total as string, currency: "NGN", href: `/explore/states/${s.slug}` })),
          href: "/explore",
        },
        {
          key: "ministriesByAwardValue",
          title: "Ministries and agencies by documented award value",
          description: "Procuring entities ranked by the total value of their published contract awards. Award value, not budget or payments.",
          period: "All published documented awards",
          source: "Published contract records (see contracts list for sources)",
          coverageNote: ministryTotals.length === 0 ? "No documented awards have been published yet." : "Sums use published award values only; records without an award value are excluded from the total but counted in the item note.",
          items: topMinistries.flatMap((r) => {
            const entity = entityById.get(r.procuringEntityId);
            const amount = r._sum?.awardValue;
            if (!entity || !amount) return [];
            return [{ label: entity.name, value: amount.toString(), currency: "NGN", href: `/contracts?institution=${entity.slug}`, note: `${r._count._all} documented awards` }];
          }),
          href: "/contracts",
        },
        {
          key: "repeatContractors",
          title: "Contractors with multiple documented awards",
          description: "Contractors who appear on more than one published award. Several contracts are not evidence of wrongdoing; this list only makes the pattern visible.",
          period: "All published documented awards",
          source: "Published contract records",
          coverageNote: repeatContractors.length === 0 ? "No contractor appears on more than one published award yet." : "Counts published awards only. Coverage grows as more procurement records are published.",
          items: repeatContractors.flatMap((r) => {
            const contractor = r.contractorId ? contractorById.get(r.contractorId) : undefined;
            if (!contractor) return [];
            return [{ label: contractor.name, value: r._count._all, href: `/contracts?contractor=${contractor.slug}`, note: "documented awards" }];
          }),
          href: "/contracts",
        },
        {
          key: "projectsWithoutUpdates",
          title: "Projects longest without an update",
          description: "Tracked projects, excluding completed or abandoned ones, ordered by the oldest last-updated date. A stale record is a prompt to check, not proof the work stopped.",
          period: "Project record update dates",
          source: "Published project records",
          coverageNote: staleProjects.length === 0 ? "No tracked projects are waiting on an update right now." : "Last-updated dates come from the project records themselves.",
          items: staleProjects.map((p) => ({ label: p.title, value: p.updatedAt.toISOString().slice(0, 10), href: `/projects/${p.slug}`, note: p.state ? `Last updated, ${p.state.name}` : "Last updated" })),
          href: "/projects",
        },
      ],
    };
  }

  // --------------------------------------------------------------- contracts

  private contractView(c: {
    slug: string;
    title: string;
    ocid: string | null;
    awardValue: { toString(): string } | null;
    currency: string;
    awardDate: Date | null;
    status: string;
    method: string | null;
    category: string | null;
    verificationStatus: string;
    procuringEntity: { id: string; name: string; slug: string };
    contractor: { id: string; name: string; slug: string } | null;
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    payments?: Array<{ amount: { toString(): string }; paymentDate: Date | null; periodStart: Date | null; periodEnd: Date | null }>;
    primarySourceRecord?: unknown;
  }) {
    return {
      slug: c.slug,
      title: c.title,
      ocid: c.ocid,
      institution: c.procuringEntity,
      contractor: c.contractor,
      awardValue: c.awardValue?.toString() ?? null,
      currency: c.currency,
      awardDate: c.awardDate?.toISOString() ?? null,
      status: c.status,
      method: c.method,
      category: c.category,
      state: c.state,
      lga: c.lga,
      locationLabel: [c.lga?.name, c.state?.name].filter(Boolean).join(", ") || null,
      verificationStatus: c.verificationStatus,
      href: `/contracts/${c.slug}`,
      // Money-stage figures kept from the Stage 4 public contract shape:
      // award and payments are separate labelled stages, never summed.
      stages: getContractStageFigures({
        awardValue: c.awardValue?.toString() ?? null,
        currency: c.currency,
        awardDate: c.awardDate,
        periodStart: c.periodStart ?? null,
        periodEnd: c.periodEnd ?? null,
        payments: (c.payments ?? []).map((p) => ({
          amount: p.amount.toString(),
          date: p.paymentDate,
          periodStart: p.periodStart,
          periodEnd: p.periodEnd,
        })),
      }),
    };
  }

  @Get("contracts")
  @Public()
  async contracts(
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("q") q?: string,
    @Query("institution") institutionSlug?: string,
    @Query("ministry") ministrySlug?: string,
    @Query("contractor") contractorSlug?: string,
    @Query("government") governmentTier?: string,
    @Query("ocid") ocid?: string,
    @Query("category") category?: string,
    @Query("method") method?: string,
    @Query("status") status?: string,
    @Query("year") yearRaw?: string,
    @Query("awardFrom") awardFromRaw?: string,
    @Query("awardTo") awardToRaw?: string,
    @Query("minAmount") minAmountRaw?: string,
    @Query("maxAmount") maxAmountRaw?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const limit = this.clampLimit(limitRaw, 20, 100);
    const offset = this.clampOffset(offsetRaw);
    const year = Number.parseInt(yearRaw ?? "", 10);
    const awardFrom = awardFromRaw ? new Date(awardFromRaw) : null;
    const awardTo = awardToRaw ? new Date(awardToRaw) : null;
    const decimalParam = (raw?: string) =>
      raw && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? raw.trim() : null;
    const minAmount = decimalParam(minAmountRaw);
    const maxAmount = decimalParam(maxAmountRaw);
    const entitySlug = ministrySlug ?? institutionSlug;

    const awardDateFilter: { gte?: Date; lte?: Date } = {};
    if (Number.isFinite(year)) {
      awardDateFilter.gte = new Date(Date.UTC(year, 0, 1));
      awardDateFilter.lte = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    }
    if (awardFrom && !Number.isNaN(awardFrom.getTime())) {
      if (!awardDateFilter.gte || awardFrom > awardDateFilter.gte) awardDateFilter.gte = awardFrom;
    }
    if (awardTo && !Number.isNaN(awardTo.getTime())) {
      awardTo.setUTCHours(23, 59, 59, 999);
      if (!awardDateFilter.lte || awardTo < awardDateFilter.lte) awardDateFilter.lte = awardTo;
    }

    const where: Record<string, unknown> = {
      verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
      ...(stateRef && !state ? { id: "__no_match__" } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(lgaRef ? { lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] } } : {}),
      ...(entitySlug || governmentTier
        ? {
            procuringEntity: {
              ...(entitySlug ? { slug: entitySlug } : {}),
              ...(governmentTier ? { tier: governmentTier.toUpperCase() } : {}),
            },
          }
        : {}),
      ...(contractorSlug ? { contractor: { slug: contractorSlug } } : {}),
      ...(ocid ? { ocid } : {}),
      ...(category ? { category: { equals: category, mode: "insensitive" as const } } : {}),
      ...(method ? { method: { equals: method, mode: "insensitive" as const } } : {}),
      ...(status ? { status: status.toUpperCase() } : {}),
      ...(Object.keys(awardDateFilter).length ? { awardDate: awardDateFilter } : {}),
      ...(minAmount || maxAmount
        ? {
            awardValue: {
              ...(minAmount ? { gte: minAmount } : {}),
              ...(maxAmount ? { lte: maxAmount } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" as const } },
              { ocid: { contains: q, mode: "insensitive" as const } },
              { contractor: { name: { contains: q, mode: "insensitive" as const } } },
              { procuringEntity: { name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const facetRowsPromise = this.prisma.contract.findMany({
      where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
      select: { category: true, method: true, status: true },
      take: 1000,
    });

    const [rows, total, agg, facetRows] = await Promise.all([
      this.prisma.contract.findMany({
        where: where as never,
        orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
        },
      }),
      this.prisma.contract.count({ where: where as never }),
      this.prisma.contract.aggregate({
        where: where as never,
        _sum: { awardValue: true },
        _count: { awardValue: true },
        _min: { awardDate: true },
        _max: { awardDate: true },
      }),
      facetRowsPromise,
    ]);

    const distinct = (values: Array<string | null>) =>
      [...new Set(values.filter(Boolean) as string[])].sort();

    return {
      data: rows.map((c) => this.contractView(c)),
      meta: {
        limit,
        offset,
        total,
        // Recomputed from the awards matching these filters (not the
        // page): award values only, never tender estimates or payments.
        documentedAwardTotal: agg._sum.awardValue?.toString() ?? null,
        documentedAwardCount: agg._count.awardValue,
        awardPeriodStart: agg._min.awardDate?.toISOString() ?? null,
        awardPeriodEnd: agg._max.awardDate?.toISOString() ?? null,
      },
      facets: {
        categories: distinct(facetRows.map((r) => r.category)),
        methods: distinct(facetRows.map((r) => r.method)),
        statuses: distinct(facetRows.map((r) => r.status)),
      },
    };
  }

  @Get("contracts/:slug")
  @Public()
  async contractBySlug(@Param("slug") slug: string) {
    if (slug === "recent") {
      const rows = await this.prisma.contract.findMany({
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
        orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        take: 8,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
          primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        },
      });
      return { data: rows.map((c) => ({ ...this.contractView(c), source: this.sourceOf(c.primarySourceRecord) })), meta: { limit: 8, offset: 0 } };
    }
    const c = await this.prisma.contract.findFirst({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        // Slugs are the permanent public URLs; id and OCID keep the
        // Stage 4 linkable detail behaviour working.
        OR: [{ slug }, { id: slug }, { ocid: slug }],
      },
      include: {
        procuringEntity: { select: { id: true, name: true, slug: true } },
        contractor: { select: { id: true, name: true, slug: true } },
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        project: { select: { slug: true, title: true } },
        amendments: { orderBy: { amendmentDate: "desc" } },
        payments: { orderBy: { paymentDate: "desc" } },
        tender: {
          select: {
            title: true,
            ocid: true,
            method: true,
            status: true,
            estimatedValue: true,
            currency: true,
            publishedDate: true,
            closeDate: true,
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
      },
    });
    if (!c) throw new NotFoundException("contract not found");

    // Related projects: the linked project plus any published project
    // funded through the same budget line. Award values stay separate.
    const relatedProjects =
      c.projectId || c.budgetLineId
        ? await this.prisma.project.findMany({
            where: {
              verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
              OR: [
                ...(c.projectId ? [{ id: c.projectId }] : []),
                ...(c.budgetLineId ? [{ budgetLineId: c.budgetLineId }] : []),
              ],
            },
            orderBy: { title: "asc" },
            take: 20,
            select: {
              slug: true,
              title: true,
              status: true,
              category: true,
              state: { select: { name: true, slug: true } },
              lga: { select: { name: true, slug: true } },
            },
          })
        : [];

    const amendmentDates = c.amendments
      .map((a) => a.amendmentDate)
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => a.getTime() - b.getTime());

    // Approved correction history (Stage 9). The published source value at
    // submission time stays visible here next to the corrected value, so a
    // changed award figure is never presented as if it was always so.
    const correctionRows = await this.prisma.correction.findMany({
      where: { recordType: "CONTRACT", recordId: c.id, status: "APPROVED_AND_PUBLISHED" },
      orderBy: { appliedAt: "desc" },
      take: 20,
      select: {
        reference: true, fieldName: true, existingValue: true, suggestedValue: true,
        explanation: true, appliedAt: true,
      },
    });
    const correctionHistory = correctionRows.map((row) => ({
      reference: row.reference,
      fieldName: row.fieldName,
      fieldLabel: correctableField("CONTRACT", row.fieldName)?.label ?? row.fieldName,
      previousValue: row.existingValue,
      newValue: row.suggestedValue,
      explanation: row.explanation,
      appliedAt: row.appliedAt?.toISOString() ?? null,
    }));

    return {
      ...this.contractView(c),
      periodStart: c.periodStart?.toISOString() ?? null,
      periodEnd: c.periodEnd?.toISOString() ?? null,
      awardYear: c.awardDate ? c.awardDate.getUTCFullYear() : null,
      duration:
        c.periodStart || c.periodEnd
          ? {
              periodStart: c.periodStart?.toISOString() ?? null,
              periodEnd: c.periodEnd?.toISOString() ?? null,
              label: periodLabel(c.periodStart, c.periodEnd),
            }
          : null,
      sourceIdentifier: c.sourceIdentifier,
      project: c.project,
      relatedProjects: relatedProjects.map((p) => ({
        slug: p.slug,
        title: p.title,
        status: p.status,
        category: p.category,
        href: `/projects/${p.slug}`,
        locationLabel: [p.lga?.name, p.state?.name].filter(Boolean).join(", ") || null,
      })),
      lifecycle: buildContractLifecycle({
        tender: c.tender
          ? {
              publishedDate: c.tender.publishedDate?.toISOString() ?? null,
              closeDate: c.tender.closeDate?.toISOString() ?? null,
              method: c.tender.method,
              status: c.tender.status,
            }
          : null,
        awardDate: c.awardDate?.toISOString() ?? null,
        awardValue: c.awardValue?.toString() ?? null,
        currency: c.currency,
        periodStart: c.periodStart?.toISOString() ?? null,
        periodEnd: c.periodEnd?.toISOString() ?? null,
        amendmentCount: c.amendments.length,
        earliestAmendmentDate: amendmentDates[0]?.toISOString() ?? null,
        payments: c.payments.map((p) => ({
          amount: p.amount.toString(),
          paymentDate: p.paymentDate?.toISOString() ?? null,
        })),
        hasRelatedProject: relatedProjects.length > 0,
      }),
      tender: c.tender
        ? {
            title: c.tender.title,
            ocid: c.tender.ocid,
            method: c.tender.method,
            status: c.tender.status,
            estimatedValue: c.tender.estimatedValue?.toString() ?? null,
            currency: c.tender.currency,
            publishedDate: c.tender.publishedDate?.toISOString() ?? null,
            closeDate: c.tender.closeDate?.toISOString() ?? null,
            source: this.sourceOf(c.tender.primarySourceRecord),
          }
        : null,
      amendments: c.amendments.map((a) => ({
        id: a.id,
        valueDelta: a.valueDelta.toString(),
        resultingValue: a.resultingValue?.toString() ?? null,
        currency: a.currency,
        reason: a.reason,
        amendmentDate: a.amendmentDate?.toISOString() ?? null,
        verificationStatus: a.verificationStatus,
      })),
      payments: c.payments.map((p) => ({
        id: p.id,
        amount: p.amount.toString(),
        currency: p.currency,
        paymentDate: p.paymentDate?.toISOString() ?? null,
        verificationStatus: p.verificationStatus,
      })),
      correctionHistory,
      source: this.sourceOf(c.primarySourceRecord),
    };
  }

  // ---------------------------------------------------------------- projects

  private projectView(p: {
    slug: string;
    title: string;
    category: string | null;
    status: string;
    tier: string;
    budgetYear: number | null;
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    fundingInstitution: { id: string; name: string; slug: string };
    verificationStatus: string;
    updatedAt: Date;
  }) {
    return {
      slug: p.slug,
      title: p.title,
      category: p.category,
      status: p.status,
      tier: p.tier,
      budgetYear: p.budgetYear,
      state: p.state,
      lga: p.lga,
      locationLabel: [p.lga?.name, p.state?.name].filter(Boolean).join(", ") || null,
      fundingInstitution: p.fundingInstitution,
      verificationStatus: p.verificationStatus,
      updatedAt: p.updatedAt.toISOString(),
      href: `/projects/${p.slug}`,
    };
  }

  @Get("projects")
  @Public()
  async projects(
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("q") q?: string,
    @Query("category") category?: string,
    @Query("status") status?: string,
    @Query("year") yearRaw?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const year = Number.parseInt(yearRaw ?? "", 10);
    const limit = this.clampLimit(limitRaw, 20, 50);
    const rows = await this.prisma.project.findMany({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        ...(stateRef && !state ? { id: "__no_match__" } : {}),
        ...(state ? { stateId: state.id } : {}),
        ...(lgaRef ? { lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] } } : {}),
        ...(category ? { category: { equals: category, mode: "insensitive" as const } } : {}),
        ...(status ? { status: status.toUpperCase() as never } : {}),
        ...(Number.isFinite(year) ? { budgetYear: year } : {}),
        ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: limit,
      skip: this.clampOffset(offsetRaw),
      include: {
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        fundingInstitution: { select: { id: true, name: true, slug: true } },
        evidence: {
          where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
          select: { evidenceType: true },
        },
        _count: { select: { locations: true, attributions: true, contracts: true } },
      },
    });
    const categories = await this.prisma.project.findMany({
      where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] }, category: { not: null } },
      select: { category: true },
      take: 500,
    });
    return {
      data: rows.map((p) => {
        const statusEvidence = projectStatusEvidence({
          status: p.status,
          updatedAt: p.updatedAt,
          expectedCompletionDate: p.expectedCompletionDate,
          actualCompletionDate: p.actualCompletionDate,
          budgetYear: p.budgetYear,
          hasBudgetLine: Boolean(p.budgetLineId),
          contractCount: p._count.contracts,
          evidence: p.evidence.map((e) => ({
            evidenceType: e.evidenceType,
            title: null,
            description: null,
            capturedAt: null,
            sourceUrl: null,
          })),
          locationCount: p._count.locations,
          hasPrimarySource: Boolean(p.primarySourceRecordId),
          attributionCount: p._count.attributions,
        });
        return {
          ...this.projectView(p),
          statusEvidence,
          statusNote:
            statusEvidence.missingEvidence.length > 0
              ? `Missing evidence: ${statusEvidence.missingEvidence.join("; ")}.`
              : (statusEvidence.staleUpdateNote ?? null),
        };
      }),
      meta: { limit, offset: this.clampOffset(offsetRaw) },
      categories: [...new Set(categories.map((c) => c.category).filter(Boolean) as string[])].sort(),
    };
  }

  @Get("projects/:slug")
  @Public()
  async projectBySlug(@Param("slug") slug: string) {
    const p = await this.prisma.project.findFirst({
      where: { slug, verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
      include: {
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        ward: { select: { name: true, slug: true } },
        fundingInstitution: { select: { id: true, name: true, slug: true } },
        implementingInstitution: { select: { id: true, name: true, slug: true } },
        constituency: { select: { id: true, name: true, slug: true, kind: true } },
        budgetLine: { select: { id: true, description: true, approvedAmount: true, revisedAmount: true, currency: true } },
        contracts: {
          where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
          select: {
            slug: true,
            title: true,
            awardValue: true,
            currency: true,
            contractor: { select: { slug: true, name: true } },
          },
        },
        evidence: {
          where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
          orderBy: { capturedAt: "desc" },
          include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
        },
        attributions: {
          where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
          include: {
            official: { select: { fullName: true, slug: true } },
            institution: { select: { id: true, name: true, slug: true } },
            officeTenure: { select: { office: { select: { title: true } } } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        commitments: {
          where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
          include: {
            official: { select: { fullName: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
      },
    });
    if (!p) throw new NotFoundException("project not found");
    type LocRow = {
      id: string;
      location_label: string;
      is_primary: boolean;
      lng: number | null;
      lat: number | null;
      state_name: string;
      state_slug: string;
      lga_name: string | null;
      lga_slug: string | null;
      lga_latitude: number | null;
      lga_longitude: number | null;
      ward_name: string | null;
      ward_slug: string | null;
    };
    const locations = await this.prisma.$queryRawUnsafe<LocRow[]>(
      `SELECT pl.id AS id, pl.location_label AS location_label, pl.is_primary AS is_primary,
              ST_X(pl.geo) AS lng, ST_Y(pl.geo) AS lat,
              s.name AS state_name, s.slug AS state_slug,
              l.name AS lga_name, l.slug AS lga_slug, l.latitude AS lga_latitude, l.longitude AS lga_longitude,
              w.name AS ward_name, w.slug AS ward_slug
         FROM project_locations pl
         JOIN states s ON s.id = pl.state_id
         LEFT JOIN lgas l ON l.id = pl.lga_id
         LEFT JOIN wards w ON w.id = pl.ward_id
         WHERE pl.project_id = $1
         ORDER BY pl.is_primary DESC`,
      p.id,
    );
    // Approved citizen observations only (Stage 9). Pending, rejected and
    // duplicate reports never reach this response, and contact details are
    // not selected. Approved reports also publish their clean evidence
    // files through the evidence timeline above as COMMUNITY_REPORTED.
    const citizenReportRows = await this.prisma.publicReport.findMany({
      where: { projectId: p.id, status: "APPROVED_AND_PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: 20,
      select: {
        reference: true, observationKind: true, description: true,
        publishedAt: true, createdAt: true,
        _count: { select: { attachments: true } },
      },
    });
    const citizenReports = citizenReportRows.map((row) => ({
      reference: row.reference,
      observationKind: row.observationKind,
      observationLabel: OBSERVATION_KIND_LABELS[row.observationKind],
      description: row.description,
      publishedAt: (row.publishedAt ?? row.createdAt).toISOString(),
      evidenceFileCount: row._count.attachments,
      verificationStatus: "COMMUNITY_REPORTED",
    }));
    return {
      ...this.projectView(p),
      description: p.description,
      ward: p.ward,
      constituency: p.constituency,
      implementingInstitution: p.implementingInstitution,
      startDate: p.startDate?.toISOString() ?? null,
      expectedCompletionDate: p.expectedCompletionDate?.toISOString() ?? null,
      actualCompletionDate: p.actualCompletionDate?.toISOString() ?? null,
      // Stage 10 manual-entry figures, labelled by stage and kept
      // separate from the linked budget line and contract amounts.
      budgetAmount: p.budgetAmount?.toString() ?? null,
      budgetAmountStage: "budget stage",
      contractAmount: p.contractAmount?.toString() ?? null,
      contractAmountStage: "award stage",
      budgetLine: p.budgetLine
        ? {
            id: p.budgetLine.id,
            description: p.budgetLine.description,
            approvedAmount: p.budgetLine.approvedAmount?.toString() ?? null,
            revisedAmount: p.budgetLine.revisedAmount?.toString() ?? null,
            currency: p.budgetLine.currency,
            note: "Budget line amounts are the budget stage figures for the linked line, labelled separately from any contract award value.",
          }
        : null,
      contracts: p.contracts.map((c) => ({
        slug: c.slug,
        title: c.title,
        awardValue: c.awardValue?.toString() ?? null,
        currency: c.currency,
        contractor: c.contractor,
        href: `/contracts/${c.slug}`,
      })),
      contractors: [
        ...new Map(
          p.contracts
            .filter((c) => c.contractor)
            .map((c) => [
              c.contractor!.slug,
              { slug: c.contractor!.slug, name: c.contractor!.name, href: `/contractors/${c.contractor!.slug}` },
            ]),
        ).values(),
      ],
      statusEvidence: projectStatusEvidence({
        status: p.status,
        updatedAt: p.updatedAt,
        expectedCompletionDate: p.expectedCompletionDate,
        actualCompletionDate: p.actualCompletionDate,
        budgetYear: p.budgetYear,
        hasBudgetLine: Boolean(p.budgetLineId),
        contractCount: p.contracts.length,
        evidence: p.evidence.map((e) => ({
          evidenceType: e.evidenceType,
          title: e.title,
          description: e.description,
          capturedAt: e.capturedAt,
          sourceUrl: e.sourceUrl,
          source: this.sourceOf(e.primarySourceRecord),
        })),
        locationCount: locations.length,
        hasPrimarySource: Boolean(p.primarySourceRecordId),
        attributionCount: p.attributions.length,
      }),
      evidence: p.evidence.map((e) => ({
        id: e.id,
        evidenceType: e.evidenceType,
        title: e.title,
        description: e.description,
        sourceUrl: e.sourceUrl,
        capturedAt: e.capturedAt?.toISOString() ?? null,
        verificationStatus: e.verificationStatus,
        source: this.sourceOf(e.primarySourceRecord),
      })),
      attributions: p.attributions.map((a) => ({
        role: a.role,
        official: a.official
          ? { fullName: a.official.fullName, slug: a.official.slug, href: `/officials/${a.official.slug}` }
          : null,
        institution: a.institution,
        officeTitle: a.officeTenure?.office.title ?? null,
        evidenceNote: a.evidenceNote,
        verificationStatus: a.verificationStatus,
        source: this.sourceOf(a.primarySourceRecord),
      })),
      commitments: p.commitments.map((c) => ({
        commitmentText: c.commitmentText,
        commitmentDate: c.commitmentDate?.toISOString() ?? null,
        dueDate: c.dueDate?.toISOString() ?? null,
        status: c.status,
        official: c.official
          ? { fullName: c.official.fullName, slug: c.official.slug, href: `/officials/${c.official.slug}` }
          : null,
        source: this.sourceOf(c.primarySourceRecord),
      })),
      locations: locations.map((l) => ({
        id: l.id,
        label: l.location_label,
        isPrimary: l.is_primary,
        lng: l.lng ?? l.lga_longitude,
        lat: l.lat ?? l.lga_latitude,
        coordinateKind: l.lng !== null && l.lat !== null ? "EXACT" : l.lga_longitude !== null ? "LGA_CENTROID" : null,
        state: { name: l.state_name, slug: l.state_slug },
        lga: l.lga_name ? { name: l.lga_name, slug: l.lga_slug } : null,
        ward: l.ward_name ? { name: l.ward_name, slug: l.ward_slug } : null,
      })),
      citizenReports,
      source: this.sourceOf(p.primarySourceRecord),
    };
  }

  @Get("project-locations")
  @Public()
  async projectLocations(@Query("state") stateRef?: string, @Query("lga") lgaRef?: string, @Query("limit") limitRaw?: string) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const limit = this.clampLimit(limitRaw, 200, 500);
    type Row = {
      project_slug: string;
      title: string;
      lng: number | null;
      lat: number | null;
      state_name: string;
      state_slug: string;
      state_latitude: number | null;
      state_longitude: number | null;
      lga_name: string | null;
      lga_latitude: number | null;
      lga_longitude: number | null;
    };
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT p.slug AS project_slug, p.title AS title,
              ST_X(pl.geo) AS lng, ST_Y(pl.geo) AS lat,
              s.name AS state_name, s.slug AS state_slug, s.latitude AS state_latitude, s.longitude AS state_longitude,
              l.name AS lga_name, l.latitude AS lga_latitude, l.longitude AS lga_longitude
         FROM project_locations pl
         JOIN projects p ON p.id = pl.project_id
         JOIN states s ON s.id = pl.state_id
         LEFT JOIN lgas l ON l.id = pl.lga_id
         WHERE p.verification_status IN ('OFFICIALLY_PUBLISHED', 'INDEPENDENTLY_VERIFIED')
           AND ($1::text IS NULL OR s.slug = $1 OR s.code = $1)
           AND ($2::text IS NULL OR l.slug = $2 OR l.source_code = $2)
         ORDER BY pl.is_primary DESC
         LIMIT $3`,
      state?.slug ?? null,
      lgaRef ?? null,
      limit,
    );
    const pins: import("@repwatch/shared").ProjectPin[] = rows.flatMap((r): import("@repwatch/shared").ProjectPin[] => {
      if (r.lng !== null && r.lat !== null) {
        return [{ projectSlug: r.project_slug, title: r.title, lng: r.lng, lat: r.lat, coordinateKind: "EXACT" as const, stateName: r.state_name, lgaName: r.lga_name, href: `/projects/${r.project_slug}` }];
      }
      if (r.lga_longitude !== null && r.lga_latitude !== null) {
        return [{ projectSlug: r.project_slug, title: r.title, lng: r.lga_longitude, lat: r.lga_latitude, coordinateKind: "LGA_CENTROID" as const, stateName: r.state_name, lgaName: r.lga_name, href: `/projects/${r.project_slug}` }];
      }
      if (r.state_longitude !== null && r.state_latitude !== null) {
        return [{ projectSlug: r.project_slug, title: r.title, lng: r.state_longitude, lat: r.state_latitude, coordinateKind: "STATE_CENTROID" as const, stateName: r.state_name, lgaName: r.lga_name, href: `/projects/${r.project_slug}` }];
      }
      return [];
    });
    return pins;
  }

  // ------------------------------------------------------------ budget lines

  private budgetLineView(line: {
    id: string;
    budgetCode: string | null;
    description: string;
    category: string | null;
    economicClassification: string | null;
    projectCode: string | null;
    projectDescription: string | null;
    fundingSource: string | null;
    proposedAmount: { toString(): string } | null;
    approvedAmount: { toString(): string } | null;
    revisedAmount: { toString(): string } | null;
    currency: string;
    verificationStatus: string;
    institution: { id: string; name: string; slug: string; tier: string };
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    ward: { name: string; slug: string } | null;
    budget: { id: string; fiscalYear: number; title: string | null; status: string | null; tier: string };
    releases: Array<{
      amount: { toString(): string };
      currency: string;
      releaseDate: Date | null;
      periodStart: Date | null;
      periodEnd: Date | null;
    }>;
    expenditures: Array<{
      amount: { toString(): string };
      currency: string;
      kind: string | null;
      periodStart: Date | null;
      periodEnd: Date | null;
    }>;
    contracts: Array<{
      id: string;
      slug: string;
      title: string;
      awardValue: { toString(): string } | null;
      currency: string;
      awardDate: Date | null;
    }>;
    projects: Array<{ slug: string; title: string; status: string }>;
    primarySourceRecord?:
      | {
          dataSource: { name: string; slug: string };
          sourceSnapshot: {
            documentName: string | null;
            sourceUrl: string | null;
            publishingInstitutionName: string | null;
          } | null;
        }
      | null;
  }) {
    const releasedAmount = sumDecimalStrings(line.releases.map((r) => r.amount.toString()));
    const expenditureAmount = sumDecimalStrings(line.expenditures.map((e) => e.amount.toString()));
    const locationLabel =
      [line.ward?.name, line.lga?.name, line.state?.name].filter(Boolean).join(", ") || null;
    return {
      id: line.id,
      href: `/budgets/${line.id}`,
      item: line.description,
      description: line.description,
      budgetCode: line.budgetCode,
      category: line.category,
      categoryLabel: budgetCategoryLabel(line.category),
      economicClassification: line.economicClassification,
      projectCode: line.projectCode,
      projectDescription: line.projectDescription,
      fundingSource: line.fundingSource,
      fiscalYear: line.budget.fiscalYear,
      tier: line.budget.tier,
      budget: line.budget,
      institution: line.institution,
      state: line.state,
      lga: line.lga,
      ward: line.ward,
      locationLabel,
      proposedAmount: line.proposedAmount?.toString() ?? null,
      approvedAmount: line.approvedAmount?.toString() ?? null,
      revisedAmount: line.revisedAmount?.toString() ?? null,
      releasedAmount,
      expenditureAmount,
      currency: line.currency,
      verificationStatus: line.verificationStatus,
      releases: line.releases.map((r) => ({
        amount: r.amount.toString(),
        currency: r.currency,
        releaseDate: r.releaseDate?.toISOString() ?? null,
        periodStart: r.periodStart?.toISOString() ?? null,
        periodEnd: r.periodEnd?.toISOString() ?? null,
      })),
      expenditures: line.expenditures.map((e) => ({
        amount: e.amount.toString(),
        currency: e.currency,
        kind: e.kind,
        periodStart: e.periodStart?.toISOString() ?? null,
        periodEnd: e.periodEnd?.toISOString() ?? null,
      })),
      contracts: line.contracts.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        awardValue: c.awardValue?.toString() ?? null,
        currency: c.currency,
        awardDate: c.awardDate?.toISOString() ?? null,
        href: `/contracts/${c.slug}`,
      })),
      projects: line.projects.map((p) => ({
        slug: p.slug,
        title: p.title,
        status: p.status,
        href: `/projects/${p.slug}`,
      })),
      stages: getBudgetLineStageFigures({
        proposedAmount: line.proposedAmount?.toString() ?? null,
        approvedAmount: line.approvedAmount?.toString() ?? null,
        revisedAmount: line.revisedAmount?.toString() ?? null,
        currency: line.currency,
        fiscalYear: line.budget.fiscalYear,
        releases: line.releases.map((r) => ({
          amount: r.amount.toString(),
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          date: r.releaseDate,
        })),
        expenditures: line.expenditures.map((e) => ({
          amount: e.amount.toString(),
          periodStart: e.periodStart,
          periodEnd: e.periodEnd,
        })),
      }),
      source: this.sourceOf(line.primarySourceRecord ?? null),
    };
  }

  private budgetLineIndicatorInput(line: {
    fiscalYear: number;
    proposedAmount: string | null;
    approvedAmount: string | null;
    revisedAmount: string | null;
    releases: Array<{ amount: string }>;
    expenditures: Array<{
      amount: string;
      kind: string | null;
      periodStart: string | null;
      periodEnd: string | null;
    }>;
    contracts: Array<{ awardValue: string | null }>;
  }): BudgetLineIndicatorInput {
    return {
      fiscalYear: line.fiscalYear,
      proposedAmount: line.proposedAmount,
      approvedAmount: line.approvedAmount,
      revisedAmount: line.revisedAmount,
      releasedAmounts: line.releases.map((r) => r.amount),
      expenditures: line.expenditures,
      contractAwardValues: line.contracts.map((c) => c.awardValue),
    };
  }

  @Get("budget-lines")
  @Public()
  async budgetLines(
    @Query("tier") tier?: string,
    @Query("year") yearRaw?: string,
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("institution") institutionSlug?: string,
    @Query("mda") mdaSlug?: string,
    @Query("category") category?: string,
    @Query("economicClassification") economicClassification?: string,
    @Query("projectCode") projectCode?: string,
    @Query("fundingSource") fundingSource?: string,
    @Query("q") q?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const year = Number.parseInt(yearRaw ?? "", 10);
    const limit = this.clampLimit(limitRaw, 50, 100);
    const offset = this.clampOffset(offsetRaw);
    const mda = mdaSlug ?? institutionSlug;

    const andClauses: Array<Record<string, unknown>> = [];
    if (tier) andClauses.push({ budget: { tier: tier.toUpperCase() } });
    if (Number.isFinite(year)) andClauses.push({ budget: { fiscalYear: year } });
    if (stateRef && !state) andClauses.push({ id: "__no_match__" });
    if (state) {
      andClauses.push({
        OR: [{ stateId: state.id }, { institution: { stateId: state.id } }],
      });
    }
    if (lgaRef) {
      andClauses.push({
        OR: [
          { lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] } },
          {
            institution: {
              lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] },
            },
          },
        ],
      });
    }
    if (mda) andClauses.push({ institution: { slug: mda } });
    if (category) {
      const slug = budgetCategorySlug(category);
      const label = budgetCategoryLabel(category);
      const variants = [...new Set([category, slug, label].filter(Boolean) as string[])];
      andClauses.push({
        OR: variants.map((v) => ({
          category: { equals: v, mode: "insensitive" as const },
        })),
      });
    }
    if (economicClassification) {
      andClauses.push({
        economicClassification: {
          contains: economicClassification,
          mode: "insensitive" as const,
        },
      });
    }
    if (projectCode) {
      andClauses.push({
        projectCode: { contains: projectCode, mode: "insensitive" as const },
      });
    }
    if (fundingSource) {
      andClauses.push({
        OR: [
          { fundingSource: { equals: fundingSource, mode: "insensitive" as const } },
          { fundingSource: { contains: fundingSource, mode: "insensitive" as const } },
        ],
      });
    }
    if (q) {
      andClauses.push({
        OR: [
          { description: { contains: q, mode: "insensitive" as const } },
          { projectDescription: { contains: q, mode: "insensitive" as const } },
          { budgetCode: { contains: q, mode: "insensitive" as const } },
          { projectCode: { contains: q, mode: "insensitive" as const } },
        ],
      });
    }

    const where = {
      verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
      ...(andClauses.length ? { AND: andClauses } : {}),
    };

    const include = {
      institution: {
        select: {
          id: true,
          name: true,
          slug: true,
          tier: true,
        },
      },
      state: { select: { name: true, slug: true, code: true } },
      lga: { select: { name: true, slug: true, sourceCode: true } },
      ward: { select: { name: true, slug: true } },
      budget: {
        select: { id: true, fiscalYear: true, title: true, status: true, tier: true },
      },
      releases: {
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
        orderBy: { releaseDate: "asc" as const },
      },
      expenditures: {
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
        orderBy: { periodStart: "asc" as const },
      },
      contracts: {
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
        select: {
          id: true,
          slug: true,
          title: true,
          awardValue: true,
          currency: true,
          awardDate: true,
        },
      },
      projects: {
        where: { verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] } },
        select: { slug: true, title: true, status: true },
      },
      primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
    };

    // Totals and indicators are recomputed from the filtered set (the
    // first 2000 matching lines define the totals basis, stated in the
    // response). The page itself is read directly with limit and offset.
    const TOTALS_LINE_CAP = 2000;
    const [total, sampleRows, pageRows] = await Promise.all([
      this.prisma.budgetLine.count({ where: where as never }),
      this.prisma.budgetLine.findMany({
        where: where as never,
        orderBy: [{ budget: { fiscalYear: "desc" } }, { description: "asc" }],
        take: TOTALS_LINE_CAP,
        include,
      }),
      this.prisma.budgetLine.findMany({
        where: where as never,
        orderBy: [{ budget: { fiscalYear: "desc" } }, { description: "asc" }],
        take: limit,
        skip: offset,
        include,
      }),
    ]);

    const sampleViews = sampleRows.map((l) => this.budgetLineView(l));
    const sampleInputs = sampleViews.map((v) => this.budgetLineIndicatorInput(v));
    const sourceNames = this.sourceNames(sampleRows);
    const indicatorSource = sourceNames
      ? `Published budget records: ${sourceNames}`
      : "Published budget line records (per-line source documents are listed on each line)";
    const totals = budgetStageTotals(sampleInputs);
    const truncatedNote =
      total > sampleInputs.length
        ? ` Totals cover the first ${sampleInputs.length} of ${total} matching lines in fiscal-year order; narrow the filters for exact totals over a smaller set.`
        : "";
    const currencies = [...new Set(sampleViews.map((v) => v.currency))].sort();

    const categoryFacets = new Map<string, string>();
    for (const view of sampleViews) {
      const slug = budgetCategorySlug(view.category);
      if (slug && !categoryFacets.has(slug)) {
        categoryFacets.set(slug, view.categoryLabel ?? slug);
      }
    }
    const distinctValues = (values: Array<string | null>) =>
      [...new Set(values.filter(Boolean) as string[])].sort();

    return {
      data: pageRows.map((l) => this.budgetLineView(l)),
      meta: {
        limit,
        offset,
        total,
        returnedCount: pageRows.length,
        totalsBasedOnCount: sampleInputs.length,
        totalsTruncated: total > sampleInputs.length,
        currencies,
      },
      totals,
      totalsNote: budgetStageTotalsNote(sampleInputs) + truncatedNote,
      indicators: budgetLineIndicators(sampleInputs, indicatorSource),
      facets: {
        categories: [...categoryFacets.entries()]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        economicClassifications: distinctValues(sampleViews.map((v) => v.economicClassification)),
        fundingSources: distinctValues(sampleViews.map((v) => v.fundingSource)),
      },
    };
  }

  // -------------------------------------------------------------- contractors

  @Get("contractors")
  @Public()
  async contractors(@Query("q") q?: string, @Query("limit") limitRaw?: string) {
    const limit = this.clampLimit(limitRaw, 50, 100);
    const rows = await this.prisma.contractor.findMany({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
      },
      orderBy: { name: "asc" },
      take: limit,
      select: {
        id: true,
        slug: true,
        name: true,
        registeredName: true,
        verificationStatus: true,
      },
    });
    const ids = rows.map((r) => r.id);
    const stats = ids.length
      ? await this.prisma.contract.groupBy({
          by: ["contractorId"],
          where: {
            verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
            contractorId: { in: ids },
          },
          _sum: { awardValue: true },
          _count: { _all: true, awardValue: true },
        })
      : [];
    const byContractor = new Map(
      stats.filter((s) => s.contractorId).map((s) => [s.contractorId as string, s]),
    );
    return rows.map((contractor) => {
      const stat = byContractor.get(contractor.id);
      return {
        ...contractor,
        awardCount: stat?._count._all ?? 0,
        documentedAwardCount: stat?._count.awardValue ?? 0,
        totalDocumentedValue: stat?._sum.awardValue?.toString() ?? null,
        currency: "NGN",
        href: `/contractors/${contractor.slug}`,
      };
    });
  }

  @Get("contractors/:slug")
  @Public()
  async contractorBySlug(@Param("slug") slug: string) {
    const contractor = await this.prisma.contractor.findFirst({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        OR: [{ slug }, { id: slug }],
      },
      include: { primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } } },
    });
    if (!contractor) throw new NotFoundException("contractor not found");

    const awardWhere = {
      verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
      contractorId: contractor.id,
    };
    const [awards, awardTotalCount] = await Promise.all([
      this.prisma.contract.findMany({
        where: awardWhere,
        orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        take: 500,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
          payments: { orderBy: { paymentDate: "desc" } },
          primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        },
      }),
      this.prisma.contract.count({ where: awardWhere }),
    ]);

    const awardInputs = awards.map((c) => ({
      procuringEntity: c.procuringEntity,
      awardValue: c.awardValue?.toString() ?? null,
      currency: c.currency,
    }));
    const currencyTotals = contractorCurrencyTotals(awardInputs);
    const totalDocumentedValue =
      currencyTotals.length === 1 ? currencyTotals[0].amount : null;
    const documentedAwardCount = awards.filter((c) => c.awardValue !== null).length;
    const awardDates = awards
      .map((c) => c.awardDate)
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => a.getTime() - b.getTime());

    return {
      id: contractor.id,
      slug: contractor.slug,
      name: contractor.name,
      registeredName: contractor.registeredName,
      registrationIdentifier: contractor.registrationIdentifier,
      verificationStatus: contractor.verificationStatus,
      href: `/contractors/${contractor.slug}`,
      awardCount: awardTotalCount,
      awardsListed: awards.length,
      awardsTruncated: awardTotalCount > awards.length,
      documentedAwardCount,
      totalDocumentedValue,
      currency: currencyTotals.length === 1 ? currencyTotals[0].currency : "NGN",
      currencyTotals,
      period: periodLabel(awardDates[0] ?? null, awardDates[awardDates.length - 1] ?? null),
      institutions: groupContractorAwardsByInstitution(awardInputs),
      awards: awards.map((c) => ({
        ...this.contractView(c),
        source: this.sourceOf(c.primarySourceRecord),
      })),
      source: this.sourceOf(contractor.primarySourceRecord),
      note: "A contractor receiving several contracts is not, on its own, evidence of wrongdoing. This profile lists published awards and their documented values; it makes no accusation.",
    };
  }

  // ----------------------------------------------------------------- budgets

  @Get("budgets")
  @Public()
  async budgets(
    @Query("tier") tier?: string,
    @Query("year") yearRaw?: string,
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const year = Number.parseInt(yearRaw ?? "", 10);
    const rows = await this.prisma.budget.findMany({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        ...(tier ? { tier: tier.toUpperCase() as never } : {}),
        ...(Number.isFinite(year) ? { fiscalYear: year } : {}),
        ...(stateRef && !state ? { id: "__no_match__" } : {}),
        ...(state ? { institution: { stateId: state.id } } : {}),
        ...(lgaRef ? { institution: { lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] } } } : {}),
      },
      orderBy: [{ fiscalYear: "desc" }],
      take: this.clampLimit(limitRaw, 50, 100),
      include: {
        institution: { select: { id: true, name: true, slug: true, tier: true } },
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
      },
    });
    return rows.map((b) => ({
      id: b.id,
      fiscalYear: b.fiscalYear,
      title: b.title,
      status: b.status,
      tier: b.tier,
      institution: b.institution,
      proposedAmount: b.proposedAmount?.toString() ?? null,
      approvedAmount: b.approvedAmount?.toString() ?? null,
      revisedAmount: b.revisedAmount?.toString() ?? null,
      currency: b.currency,
      verificationStatus: b.verificationStatus,
      source: this.sourceOf(b.primarySourceRecord),
      note: "Proposed, approved and revised amounts are separate money stages and are never summed together.",
    }));
  }

  // ----------------------------------------------------------- representatives

  @Get("representatives")
  @Public()
  async representatives(
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("ward") wardRef?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    if (stateRef && !state) throw new NotFoundException("state not found");
    let lgaRow: { name: string; slug: string; sourceCode: string; id: string } | null = null;
    if (state && lgaRef) {
      lgaRow = await this.prisma.lga.findFirst({
        where: { stateId: state.id, OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] },
        select: { id: true, name: true, slug: true, sourceCode: true },
      });
    }
    let wardRow: { name: string; slug: string; id: string } | null = null;
    if (lgaRow && wardRef) {
      wardRow = await this.prisma.ward.findFirst({
        where: { lgaId: lgaRow.id, OR: [{ slug: wardRef }, { sourceCode: wardRef }] },
        select: { id: true, name: true, slug: true },
      });
    }

    const tenures = await this.prisma.officeTenure.findMany({
      where: { endDate: null },
      orderBy: { startDate: "desc" },
      take: 1000,
      include: {
        official: { include: { affiliations: { include: { party: true } } } },
        office: {
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            constituency: { select: { id: true, name: true, slug: true, kind: true, stateId: true } },
            state: { select: { id: true, slug: true, code: true } },
            lga: { select: { id: true, slug: true, stateId: true } },
            ward: { select: { id: true, slug: true } },
          },
        },
      },
    });

    const results = tenures.flatMap((t) => {
      if (!isPubliclyVisible({
        verificationStatus: t.official.verificationStatus,
        hasSourceRecord: Boolean(t.official.primarySourceRecordId),
        verifiedAt: t.official.verifiedAt,
      })) return [];
      const slot = representativeSlotFor(t.office.title);
      if (!slot) return [];
      const officeStateId = t.office.stateId ?? t.office.lga?.stateId ?? t.office.constituency?.stateId ?? null;
      const nationwide = slot === "PRESIDENT" || slot === "VICE_PRESIDENT";
      const stateRelevant = !state || nationwide || officeStateId === state.id;
      if (!stateRelevant) return [];
      if ((slot === "LGA_CHAIRMAN" || slot === "WARD_COUNCILLOR") && lgaRow && t.office.lgaId !== lgaRow.id) return [];
      if (slot === "WARD_COUNCILLOR" && wardRow && t.office.wardId !== wardRow.id) return [];
      return [{
        fullName: t.official.fullName,
        slug: t.official.slug,
        officeTitle: t.office.title,
        officeKind: classifyOfficeKind(t.office.title),
        institution: t.office.institution,
        constituency: t.office.constituency
          ? { id: t.office.constituency.id, name: t.office.constituency.name, slug: t.office.constituency.slug, kind: t.office.constituency.kind }
          : null,
        party: t.official.affiliations[0]
          ? { name: t.official.affiliations[0].party.name, abbreviation: t.official.affiliations[0].party.abbreviation }
          : null,
        tier: t.office.tier,
        isCurrent: true,
        tenureStart: t.startDate.toISOString(),
        verificationStatus: t.official.verificationStatus,
        href: `/officials/${t.official.slug}`,
      }];
    });

    const slots = groupRepresentatives(results);
    return {
      state: state ? { name: state.name, slug: state.slug, code: state.code } : null,
      lga: lgaRow ? { name: lgaRow.name, slug: lgaRow.slug, sourceCode: lgaRow.sourceCode } : null,
      ward: wardRow ? { name: wardRow.name, slug: wardRow.slug } : null,
      slots,
      // Eight Section 19.5 levels grouping the ten slots, so consumers do
      // not have to re-derive the grouping (see people-shaping).
      levels: representativeLevels(slots),
      searchedAt: new Date().toISOString(),
    };
  }

  // ------------------------------------------------------------ allocations csv

  @Get("allocations.csv")
  @Public()
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="faac-allocations.csv"')
  async allocationsCsv(
    @Query("state") stateRef?: string,
    @Query("lga") lgaRef?: string,
    @Query("tier") tier?: string,
    @Query("year") yearRaw?: string,
  ) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const year = Number.parseInt(yearRaw ?? "", 10);
    const rows = await this.prisma.allocation.findMany({
      where: {
        verificationStatus: { in: [...PUBLIC_VERIFICATION_STATUSES] },
        ...(tier ? { tier: tier.toUpperCase() as never } : {}),
        ...(state ? { stateId: state.id } : {}),
        ...(lgaRef ? { lga: { OR: [{ slug: lgaRef }, { sourceCode: lgaRef }] } } : {}),
        ...(Number.isFinite(year)
          ? { periodStart: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31, 23, 59, 59)) } }
          : {}),
      },
      orderBy: { periodStart: "asc" },
      take: 5000,
      include: {
        state: { select: { name: true } },
        lga: { select: { name: true } },
        primarySourceRecord: { include: { dataSource: true } },
      },
    });
    const csvRows: AllocationCsvRow[] = rows.map((r) => ({
      tier: r.tier,
      stateName: r.state?.name ?? null,
      lgaName: r.lga?.name ?? null,
      periodStart: r.periodStart.toISOString(),
      periodEnd: r.periodEnd.toISOString(),
      amount: r.amount.toString(),
      currency: r.currency,
      verificationStatus: r.verificationStatus,
      sourceName: r.primarySourceRecord?.dataSource.name ?? null,
    }));
    return allocationsToCsv(csvRows);
  }
}
