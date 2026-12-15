import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";
import { PrismaService } from "../../infrastructure/prisma.service";
import { Public } from "../identity/decorators";
import {
  ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
  classifyOfficeKind,
  faacGapNotice,
  isPubliclyVisible,
} from "./geography-coverage";

/**
 * Public directory reads for Stage 5 data (blueprint 02 LGA page and
 * officials directory). Every seeded LGA renders here even with no
 * imported data, with an explicit gap notice instead of an empty chart.
 * Allocations are always labelled as FAAC transfers for a tier and
 * period, never as a project budget. Community-reported records stay
 * out of this public directory until an official source verifies them.
 */
@Controller()
export class PublicDirectoryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("lgas")
  @Public()
  async listLgas(@Query("state") state?: string) {
    const rows = await this.prisma.lga.findMany({
      where: state ? { state: { OR: [{ slug: state }, { code: state }] } } : {},
      orderBy: [{ state: { name: "asc" } }, { name: "asc" }],
      include: {
        state: { select: { id: true, name: true, slug: true, code: true } },
        _count: { select: { allocations: { where: { verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] } } } } },
      },
    });
    return rows.map((lga) => ({
      id: lga.id,
      name: lga.name,
      slug: lga.slug,
      sourceCode: lga.sourceCode,
      state: lga.state,
      hasFaacHistory: lga._count.allocations > 0,
      faacRecordCount: lga._count.allocations,
      faacGapNotice: lga._count.allocations > 0 ? null : faacGapNotice(lga.name),
    }));
  }

  @Get("lgas/:stateSlug/:lgaSlug")
  @Public()
  async lgaBySlug(@Param("stateSlug") stateSlug: string, @Param("lgaSlug") lgaSlug: string) {
    const state = await this.prisma.state.findFirst({ where: { OR: [{ slug: stateSlug }, { code: stateSlug }] } });
    if (!state) throw new NotFoundException("state not found");
    const lga = await this.prisma.lga.findUnique({
      where: { stateId_slug: { stateId: state.id, slug: lgaSlug } },
      include: {
        state: true,
        institutions: {
          where: { type: { code: "COUNCIL" } },
          include: { type: true },
        },
        offices: {
          include: { tenures: { include: { official: true }, orderBy: { startDate: "desc" } } },
        },
        wards: { orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, sourceCode: true } },
        allocations: {
          where: { verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] } },
          orderBy: { periodStart: "asc" },
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
          },
        },
      },
    });
    if (!lga) throw new NotFoundException("LGA not found");

    const currentOfficials = lga.offices
      .flatMap((office) => office.tenures.filter((t) => t.endDate === null).map((tenure) => ({ office, tenure })))
      .filter(({ tenure }) => isPubliclyVisible({
        verificationStatus: tenure.official.verificationStatus,
        hasSourceRecord: Boolean(tenure.official.primarySourceRecordId),
        verifiedAt: tenure.official.verifiedAt,
      }))
      .map(({ office, tenure }) => ({
        fullName: tenure.official.fullName,
        slug: tenure.official.slug,
        officeTitle: office.title,
        officeKind: classifyOfficeKind(office.title),
        tier: office.tier,
        tenureStart: tenure.startDate.toISOString(),
        tenureEnd: tenure.endDate?.toISOString() ?? null,
        verificationStatus: tenure.official.verificationStatus,
        lastVerifiedAt: tenure.official.verifiedAt?.toISOString() ?? null,
        source: tenure.official.primarySourceRecordId,
      }));

    const council = lga.institutions.find((institution) => isPubliclyVisible({
      verificationStatus: institution.verificationStatus,
      hasSourceRecord: Boolean(institution.primarySourceRecordId),
      verifiedAt: institution.verifiedAt,
    })) ?? null;

    const faacHistory = lga.allocations.map((allocation) => ({
      id: allocation.id,
      tier: allocation.tier,
      amount: allocation.amount.toString(),
      currency: allocation.currency,
      periodStart: allocation.periodStart.toISOString(),
      periodEnd: allocation.periodEnd.toISOString(),
      label: ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
      verificationStatus: allocation.verificationStatus,
      institution: allocation.institution,
      source: allocation.primarySourceRecord
        ? {
            name: allocation.primarySourceRecord.dataSource.name,
            slug: allocation.primarySourceRecord.dataSource.slug,
            documentName: allocation.primarySourceRecord.sourceSnapshot?.documentName ?? null,
            sourceUrl: allocation.primarySourceRecord.sourceSnapshot?.sourceUrl ?? null,
            publisherName: allocation.primarySourceRecord.sourceSnapshot?.publishingInstitutionName ?? null,
          }
        : null,
    }));

    // Stage 6 explorer tabs: budgets, contracts, projects, full
    // leadership history and documents. Empty sections become explicit
    // coverage gaps in the response, never omitted silently.
    const [budgetLines, lgaContracts, lgaProjects, boundaryRow] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: { lgaId: lga.id, verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] } },
        take: 2000,
        select: {
          proposedAmount: true,
          approvedAmount: true,
          revisedAmount: true,
          currency: true,
          description: true,
          budget: { select: { fiscalYear: true } },
          releases: { select: { amount: true } },
          expenditures: { select: { amount: true } },
        },
      }),
      this.prisma.contract.findMany({
        where: { lgaId: lga.id, verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] } },
        orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        take: 50,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
        },
      }),
      this.prisma.project.findMany({
        where: { lgaId: lga.id, verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] } },
        orderBy: { updatedAt: "desc" },
        take: 50,
        include: {
          fundingInstitution: { select: { id: true, name: true, slug: true } },
          locations: { select: { id: true, locationLabel: true, isPrimary: true } },
        },
      }),
      this.prisma.boundary.findFirst({
        where: { lgaId: lga.id, loadedAt: { not: null } },
        select: { licenceNote: true, loadedAt: true },
      }),
    ]);

    const budgetsByYearMap = new Map<number, { fiscalYear: number; lineCount: number; proposed: string[]; approved: string[]; revised: string[]; released: string[]; expenditure: string[]; currency: string }>();
    for (const line of budgetLines) {
      const fiscalYear = line.budget.fiscalYear;
      const entry = budgetsByYearMap.get(fiscalYear) ?? { fiscalYear, lineCount: 0, proposed: [], approved: [], revised: [], released: [], expenditure: [], currency: line.currency };
      entry.lineCount += 1;
      if (line.proposedAmount) entry.proposed.push(line.proposedAmount.toString());
      if (line.approvedAmount) entry.approved.push(line.approvedAmount.toString());
      if (line.revisedAmount) entry.revised.push(line.revisedAmount.toString());
      entry.released.push(...line.releases.map((r) => r.amount.toString()));
      entry.expenditure.push(...line.expenditures.map((e) => e.amount.toString()));
      budgetsByYearMap.set(fiscalYear, entry);
    }
    const sumOrNull = (values: string[]) => {
      if (!values.length) return null;
      let cents = 0n;
      for (const v of values) {
        const neg = v.startsWith("-");
        const [i = "0", f = ""] = v.replace("-", "").split(".");
        const part = BigInt(i || "0") * 100n + BigInt((f + "00").slice(0, 2) || "0");
        cents += neg ? -part : part;
      }
      const neg = cents < 0n;
      const abs = neg ? -cents : cents;
      return `${neg ? "-" : ""}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, "0")}`;
    };
    const budgetsByYear = [...budgetsByYearMap.values()]
      .sort((a, b) => b.fiscalYear - a.fiscalYear)
      .map((e) => ({
        fiscalYear: e.fiscalYear,
        lineCount: e.lineCount,
        currency: e.currency,
        proposedAmount: sumOrNull(e.proposed),
        approvedAmount: sumOrNull(e.approved),
        revisedAmount: sumOrNull(e.revised),
        releasedAmount: sumOrNull(e.released),
        expenditureAmount: sumOrNull(e.expenditure),
        note: "Budget line stages summed separately within each stage; proposed, approved, revised, released and expenditure are never added together.",
      }));

    const leadership = lga.offices
      .flatMap((office) => office.tenures.map((tenure) => ({ office, tenure })))
      .filter(({ tenure }) => isPubliclyVisible({
        verificationStatus: tenure.official.verificationStatus,
        hasSourceRecord: Boolean(tenure.official.primarySourceRecordId),
        verifiedAt: tenure.official.verifiedAt,
      }))
      .map(({ office, tenure }) => ({
        fullName: tenure.official.fullName,
        slug: tenure.official.slug,
        href: `/officials/${tenure.official.slug}`,
        officeTitle: office.title,
        officeKind: classifyOfficeKind(office.title),
        tier: office.tier,
        tenureStart: tenure.startDate.toISOString(),
        tenureEnd: tenure.endDate?.toISOString() ?? null,
        isCurrent: tenure.endDate === null,
        verificationStatus: tenure.official.verificationStatus,
      }))
      .sort((a, b) => b.tenureStart.localeCompare(a.tenureStart));

    const documentMap = new Map<string, { name: string; documentName: string | null; sourceUrl: string | null; publisherName: string | null; sourceName: string }>();
    for (const a of lga.allocations) {
      const rec = a.primarySourceRecord;
      if (!rec) continue;
      const key = `${rec.dataSource.slug}|${rec.sourceSnapshot?.documentName ?? ""}|${rec.sourceSnapshot?.sourceUrl ?? ""}`;
      documentMap.set(key, {
        name: rec.dataSource.name,
        documentName: rec.sourceSnapshot?.documentName ?? null,
        sourceUrl: rec.sourceSnapshot?.sourceUrl ?? null,
        publisherName: rec.sourceSnapshot?.publishingInstitutionName ?? null,
        sourceName: rec.dataSource.name,
      });
    }
    for (const c of lgaContracts) {
      const rec = c.primarySourceRecord;
      if (!rec) continue;
      const key = `${rec.dataSource.slug}|${rec.sourceSnapshot?.documentName ?? ""}|${rec.sourceSnapshot?.sourceUrl ?? ""}`;
      documentMap.set(key, {
        name: rec.dataSource.name,
        documentName: rec.sourceSnapshot?.documentName ?? null,
        sourceUrl: rec.sourceSnapshot?.sourceUrl ?? null,
        publisherName: rec.sourceSnapshot?.publishingInstitutionName ?? null,
        sourceName: rec.dataSource.name,
      });
    }

    const contractViews = lgaContracts.map((c) => ({
      slug: c.slug,
      title: c.title,
      href: `/contracts/${c.slug}`,
      institution: c.procuringEntity,
      contractor: c.contractor,
      awardValue: c.awardValue?.toString() ?? null,
      currency: c.currency,
      awardDate: c.awardDate?.toISOString() ?? null,
      verificationStatus: c.verificationStatus,
    }));
    const projectViews = lgaProjects.map((p) => ({
      slug: p.slug,
      title: p.title,
      href: `/projects/${p.slug}`,
      status: p.status,
      category: p.category,
      budgetYear: p.budgetYear,
      fundingInstitution: p.fundingInstitution,
      verificationStatus: p.verificationStatus,
      locations: p.locations.map((loc) => loc.locationLabel),
    }));

    const coverageGaps: string[] = [
      ...(faacHistory.length === 0 ? [faacGapNotice(lga.name)] : []),
      ...(budgetsByYear.length === 0 ? [`No annual budget lines have been published for ${lga.name} yet. Budget figures will appear here by fiscal year, with proposed, approved, revised, released and expenditure amounts labelled separately.`] : []),
      ...(contractViews.length === 0 ? [`No procurement records have been published for ${lga.name} yet.`] : []),
      ...(projectViews.length === 0 ? [`No tracked projects have been published for ${lga.name} yet.`] : []),
      ...(leadership.length === 0 ? [`No council leadership records have been published for ${lga.name} yet.`] : []),
      ...(!boundaryRow ? [`Boundary geometry for ${lga.name} has not been loaded yet; the map shows its centroid marker instead of an invented outline.`] : []),
      "Public reports are collected through the citizen reporting flow and published after moderation; none are published for this LGA yet.",
    ];

    return {
      id: lga.id,
      name: lga.name,
      slug: lga.slug,
      sourceCode: lga.sourceCode,
      latitude: lga.latitude,
      longitude: lga.longitude,
      boundaryLoaded: Boolean(boundaryRow),
      boundaryLicenceNote: boundaryRow?.licenceNote ?? null,
      wards: lga.wards,
      budgetsByYear,
      contracts: contractViews,
      projects: projectViews,
      leadership,
      documents: [...documentMap.values()],
      publicReports: [] as Array<{ id: string; title: string }>,
      coverageGaps,
      state: { id: lga.state.id, name: lga.state.name, slug: lga.state.slug, code: lga.state.code },
      council: council
        ? { id: council.id, name: council.name, slug: council.slug, acronym: council.acronym, verificationStatus: council.verificationStatus, lastVerifiedAt: council.verifiedAt?.toISOString() ?? null }
        : null,
      currentOfficials,
      hasFaacHistory: faacHistory.length > 0,
      faacHistory,
      faacGapNotice: faacHistory.length > 0 ? null : faacGapNotice(lga.name),
      allocationLabel: ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
    };
  }

  @Get("allocations")
  @Public()
  async allocations(
    @Query("tier") tier?: string,
    @Query("state") state?: string,
    @Query("lga") lga?: string,
    @Query("year") yearRaw?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const year = Number.parseInt(yearRaw ?? "", 10);
    const parsedLimit = Number.parseInt(limitRaw ?? "", 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 500) : 500;
    const parsedOffset = Number.parseInt(offsetRaw ?? "", 10);
    const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
    const rows = await this.prisma.allocation.findMany({
      where: {
        verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] },
        ...(tier ? { tier: tier.toUpperCase() as never } : {}),
        ...(state ? { state: { OR: [{ slug: state }, { code: state }] } } : {}),
        ...(lga ? { lga: { OR: [{ slug: lga }, { sourceCode: lga }] } } : {}),
        ...(Number.isFinite(year)
          ? {
              periodStart: {
                gte: new Date(Date.UTC(year, 0, 1)),
                lte: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
              },
            }
          : {}),
      },
      orderBy: [{ periodStart: "desc" }, { tier: "asc" }],
      take: limit,
      skip: offset,
      include: {
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        institution: { select: { id: true, name: true, slug: true } },
        primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
      },
    });
    return rows.map((allocation) => ({
      id: allocation.id,
      tier: allocation.tier,
      amount: allocation.amount.toString(),
      currency: allocation.currency,
      periodStart: allocation.periodStart.toISOString(),
      periodEnd: allocation.periodEnd.toISOString(),
      label: ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
      state: allocation.state,
      lga: allocation.lga,
      institution: allocation.institution,
      verificationStatus: allocation.verificationStatus,
      source: allocation.primarySourceRecord
        ? {
            name: allocation.primarySourceRecord.dataSource.name,
            slug: allocation.primarySourceRecord.dataSource.slug,
            documentName: allocation.primarySourceRecord.sourceSnapshot?.documentName ?? null,
            sourceUrl: allocation.primarySourceRecord.sourceSnapshot?.sourceUrl ?? null,
            publisherName: allocation.primarySourceRecord.sourceSnapshot?.publishingInstitutionName ?? null,
          }
        : null,
    }));
  }

  @Get("institutions")
  @Public()
  async institutions(
    @Query("tier") tier?: string,
    @Query("state") state?: string,
    @Query("type") type?: string,
  ) {
    const rows = await this.prisma.institution.findMany({
      where: {
        verificationStatus: { in: ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] },
        primarySourceRecordId: { not: null },
        verifiedAt: { not: null },
        ...(tier ? { tier: tier.toUpperCase() as never } : {}),
        ...(state ? { state: { OR: [{ slug: state }, { code: state }] } } : {}),
        ...(type ? { type: { code: type.toUpperCase() } } : {}),
      },
      orderBy: [{ tier: "asc" }, { name: "asc" }],
      take: 500,
      include: {
        type: true,
        parent: { select: { id: true, name: true, slug: true } },
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
      },
    });
    return rows.map((institution) => ({
      id: institution.id,
      name: institution.name,
      slug: institution.slug,
      acronym: institution.acronym,
      code: institution.code,
      tier: institution.tier,
      type: institution.type.code,
      parent: institution.parent,
      formerNames: institution.formerNames,
      state: institution.state,
      lga: institution.lga,
      status: institution.status,
      verificationStatus: institution.verificationStatus,
      lastVerifiedAt: institution.verifiedAt?.toISOString() ?? null,
    }));
  }

  @Get("officials")
  @Public()
  async officials(
    @Query("kind") kind?: string,
    @Query("tier") tier?: string,
    @Query("state") state?: string,
    @Query("current") current?: string,
  ) {
    const onlyCurrent = current !== "false";
    const rows = await this.prisma.officeTenure.findMany({
      where: {
        ...(onlyCurrent ? { endDate: null } : {}),
        ...(tier ? { office: { tier: tier.toUpperCase() as never } } : {}),
        ...(state ? { office: { state: { OR: [{ slug: state }, { code: state }] } } } : {}),
      },
      orderBy: { startDate: "desc" },
      take: 500,
      include: {
        official: { include: { affiliations: { include: { party: true } } } },
        office: {
          include: {
            institution: { select: { id: true, name: true, slug: true } },
            constituency: { select: { id: true, name: true, slug: true, kind: true } },
            state: { select: { name: true, slug: true, code: true } },
            lga: { select: { name: true, slug: true, sourceCode: true } },
          },
        },
      },
    });
    const wantedKind = kind ? kind.toUpperCase().replace(/[\s-]+/g, "_") : null;
    return rows
      .filter((row) => isPubliclyVisible({
        verificationStatus: row.official.verificationStatus,
        hasSourceRecord: Boolean(row.official.primarySourceRecordId),
        verifiedAt: row.official.verifiedAt,
      }))
      .filter((row) => !wantedKind || classifyOfficeKind(row.office.title) === wantedKind || wantedKind === classifyOfficeKind(row.office.title))
      .map((row) => ({
        fullName: row.official.fullName,
        slug: row.official.slug,
        officeTitle: row.office.title,
        officeKind: classifyOfficeKind(row.office.title),
        tier: row.office.tier,
        level: row.office.level,
        institution: row.office.institution,
        constituency: row.office.constituency,
        state: row.office.state,
        lga: row.office.lga,
        party: row.official.affiliations[0]
          ? { name: row.official.affiliations[0].party.name, abbreviation: row.official.affiliations[0].party.abbreviation }
          : null,
        tenureStart: row.startDate.toISOString(),
        tenureEnd: row.endDate?.toISOString() ?? null,
        isCurrent: row.endDate === null,
        verificationStatus: row.official.verificationStatus,
        lastVerifiedAt: row.official.verifiedAt?.toISOString() ?? null,
        hasSourceRecord: Boolean(row.official.primarySourceRecordId),
      }));
  }

  @Get("officials/:slug")
  @Public()
  async officialBySlug(@Param("slug") slug: string) {
    const official = await this.prisma.official.findUnique({
      where: { slug },
      include: {
        tenures: {
          include: {
            office: {
              include: {
                institution: { select: { id: true, name: true, slug: true } },
                constituency: { select: { id: true, name: true, slug: true, kind: true } },
                state: { select: { name: true, slug: true, code: true } },
                lga: { select: { name: true, slug: true, sourceCode: true } },
              },
            },
          },
        },
        affiliations: { include: { party: true } },
        publicProfile: true,
      },
    });
    if (!official) throw new NotFoundException("official not found");
    if (!isPubliclyVisible({
      verificationStatus: official.verificationStatus,
      hasSourceRecord: Boolean(official.primarySourceRecordId),
      verifiedAt: official.verifiedAt,
    })) {
      // Unverified entries stay out of the public directory, including
      // the single profile page.
      throw new NotFoundException("official not found");
    }
    return {
      fullName: official.fullName,
      slug: official.slug,
      verificationStatus: official.verificationStatus,
      lastVerifiedAt: official.verifiedAt?.toISOString() ?? null,
      hasSourceRecord: Boolean(official.primarySourceRecordId),
      tenures: official.tenures.map((tenure) => ({
        officeTitle: tenure.office.title,
        officeKind: classifyOfficeKind(tenure.office.title),
        tier: tenure.office.tier,
        level: tenure.office.level,
        institution: tenure.office.institution,
        constituency: tenure.office.constituency,
        state: tenure.office.state,
        lga: tenure.office.lga,
        startDate: tenure.startDate.toISOString(),
        endDate: tenure.endDate?.toISOString() ?? null,
        isCurrent: tenure.endDate === null,
      })),
      affiliations: official.affiliations.map((affiliation) => ({
        party: { name: affiliation.party.name, abbreviation: affiliation.party.abbreviation },
        startDate: affiliation.startDate.toISOString(),
        endDate: affiliation.endDate?.toISOString() ?? null,
      })),
    };
  }
}
