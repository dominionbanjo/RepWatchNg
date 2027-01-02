import { Injectable, NotFoundException } from "@nestjs/common";
import {
  publicDetailEnvelope,
  publicListEnvelope,
  publicMoney,
  type PublicPagination,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { PUBLIC_VERIFICATION_STATUSES } from "../explorer/explorer-shaping";
import { bulkDownloadManifest, contractSummary, isExportDataset, rowsToCsv, sourceAttribution, type ExportDataset } from "./public-api-shaping";

const SOURCE_INCLUDE = {
  primarySourceRecord: { include: { dataSource: true, sourceSnapshot: true } },
} as const;

const PUB = { in: [...PUBLIC_VERIFICATION_STATUSES] };

function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return new Date(value).toISOString().slice(0, 10);
}

function sortOrder(pagination: PublicPagination): "asc" | "desc" {
  return pagination.order;
}

@Injectable()
export class PublicApiService {
  constructor(private readonly prisma: PrismaService) {}

  private async stateByRef(ref?: string) {
    if (!ref) return null;
    return this.prisma.state.findFirst({ where: { OR: [{ slug: ref }, { code: ref }, { id: ref }] } });
  }

  // ---------------------------------------------------------------- states

  async listStates(pagination: PublicPagination, query: { q?: string }) {
    const where = query.q ? { name: { contains: query.q, mode: "insensitive" as const } } : {};
    const [rows, total] = await Promise.all([
      this.prisma.state.findMany({
        where, orderBy: { name: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: { _count: { select: { lgas: true } } },
      }),
      this.prisma.state.count({ where }),
    ]);
    return publicListEnvelope(
      rows.map((s) => ({
        id: s.id, name: s.name, slug: s.slug, code: s.code,
        isFederalCapital: s.isFederalCapital, lgaCount: s._count.lgas,
        href: `/explore/states/${s.slug}`,
      })),
      pagination, total,
    );
  }

  async getState(ref: string) {
    const state = await this.stateByRef(ref);
    if (!state) throw new NotFoundException("state not found");
    const lgas = await this.prisma.lga.findMany({
      where: { stateId: state.id }, orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, sourceCode: true },
    });
    return publicDetailEnvelope({
      id: state.id, name: state.name, slug: state.slug, code: state.code,
      isFederalCapital: state.isFederalCapital,
      latitude: state.latitude, longitude: state.longitude,
      lgas: lgas.map((l) => ({ ...l, href: `/explore/states/${state.slug}/lgas/${l.slug}` })),
      href: `/explore/states/${state.slug}`,
    });
  }

  async listLgas(pagination: PublicPagination, query: { state?: string; q?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const where: Record<string, unknown> = {
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" as const } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.lga.findMany({
        where: where as never, orderBy: { name: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: { state: { select: { id: true, name: true, slug: true, code: true } } },
      }),
      this.prisma.lga.count({ where: where as never }),
    ]);
    return publicListEnvelope(
      rows.map((l) => ({
        id: l.id, name: l.name, slug: l.slug, sourceCode: l.sourceCode,
        state: l.state, href: `/explore/states/${l.state.slug}/lgas/${l.slug}`,
      })),
      pagination, total,
    );
  }

  async getLga(ref: string, stateRef?: string) {
    const state = stateRef ? await this.stateByRef(stateRef) : null;
    const lga = await this.prisma.lga.findFirst({
      where: {
        ...(state ? { stateId: state.id } : {}),
        OR: [{ slug: ref }, { sourceCode: ref }, { id: ref }],
      },
      include: { state: { select: { id: true, name: true, slug: true, code: true } } },
    });
    if (!lga) throw new NotFoundException("lga not found");
    return publicDetailEnvelope({
      id: lga.id, name: lga.name, slug: lga.slug, sourceCode: lga.sourceCode,
      latitude: lga.latitude, longitude: lga.longitude, state: lga.state,
      href: `/explore/states/${lga.state.slug}/lgas/${lga.slug}`,
    });
  }

  // -------------------------------------------------------------- officials

  private officialSummary(o: {
    id: string; slug: string; fullName: string; verificationStatus: string;
    tenures: Array<{ startDate: Date; endDate: Date | null; office: { title: string; tier: string; institution: { name: string } | null } }>;
    affiliations?: Array<{ party: { name: string; abbreviation: string | null } | null }>;
    primarySourceRecord?: Parameters<typeof sourceAttribution>[0];
  }) {
    const current = o.tenures.find((t) => t.endDate === null) ?? o.tenures[0] ?? null;
    return {
      id: o.id, slug: o.slug, fullName: o.fullName,
      officeTitle: current?.office.title ?? null,
      tier: current?.office.tier ?? null,
      institution: current?.office.institution?.name ?? null,
      party: o.affiliations?.[0]?.party?.name ?? null,
      status: o.tenures.some((t) => t.endDate === null) ? "CURRENT" : "FORMER",
      verificationStatus: o.verificationStatus,
      source: sourceAttribution(o.primarySourceRecord),
      href: `/officials/${o.slug}`,
    };
  }

  async listOfficials(pagination: PublicPagination, query: { q?: string; tier?: string; state?: string; lga?: string; status?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const officeFilter: Record<string, unknown> = {};
    if (query.tier) officeFilter.tier = query.tier.toUpperCase();
    if (state) officeFilter.stateId = state.id;
    if (query.lga) officeFilter.lga = { OR: [{ slug: query.lga }, { sourceCode: query.lga }] };
    const tenureFilter: Record<string, unknown> = {};
    if (query.status === "CURRENT") tenureFilter.endDate = null;
    if (query.status === "FORMER") tenureFilter.endDate = { not: null };
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(query.q ? { fullName: { contains: query.q, mode: "insensitive" as const } } : {}),
      ...(Object.keys(officeFilter).length || Object.keys(tenureFilter).length
        ? { tenures: { some: { ...tenureFilter, ...(Object.keys(officeFilter).length ? { office: officeFilter } : {}) } } }
        : {}),
    };
    const include = {
      tenures: { include: { office: { include: { institution: { select: { name: true } } } } }, orderBy: { startDate: "desc" as const } },
      affiliations: { include: { party: true }, take: 1 },
      ...SOURCE_INCLUDE,
    };
    const [rows, total] = await Promise.all([
      this.prisma.official.findMany({ where: where as never, orderBy: { fullName: sortOrder(pagination) }, skip: pagination.offset, take: pagination.limit, include }),
      this.prisma.official.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((o) => this.officialSummary(o as never)), pagination, total);
  }

  async getOfficial(ref: string) {
    const official = await this.prisma.official.findFirst({
      where: { verificationStatus: PUB, OR: [{ slug: ref }, { id: ref }] },
      include: {
        tenures: { include: { office: { include: { institution: { select: { id: true, name: true, slug: true } } } } }, orderBy: { startDate: "desc" } },
        affiliations: { include: { party: true } },
        ...SOURCE_INCLUDE,
      },
    });
    if (!official) throw new NotFoundException("official not found");
    return publicDetailEnvelope({
      ...this.officialSummary(official as never),
      tenures: official.tenures.map((t) => ({
        officeTitle: t.office.title, tier: t.office.tier,
        institution: t.office.institution?.name ?? null,
        startDate: isoDate(t.startDate), endDate: isoDate(t.endDate),
        status: t.endDate === null ? "CURRENT" : "FORMER",
      })),
    });
  }

  // ---------------------------------------------------------------- budgets

  async listBudgets(pagination: PublicPagination, query: { tier?: string; year?: string; institutionId?: string; q?: string }) {
    const year = query.year ? Number.parseInt(query.year, 10) : Number.NaN;
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.tier ? { tier: query.tier.toUpperCase() } : {}),
      ...(Number.isFinite(year) ? { fiscalYear: year } : {}),
      ...(query.institutionId ? { institutionId: query.institutionId } : {}),
      ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" as const } }, { institution: { name: { contains: query.q, mode: "insensitive" as const } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.budget.findMany({
        where: where as never, orderBy: { fiscalYear: pagination.order === "asc" ? "asc" : "desc" },
        skip: pagination.offset, take: pagination.limit,
        include: { institution: { select: { id: true, name: true, slug: true } }, ...SOURCE_INCLUDE },
      }),
      this.prisma.budget.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((b) => ({
      id: b.id, title: b.title, tier: b.tier, budgetYear: b.fiscalYear,
      institution: b.institution.name, institutionId: b.institution.id,
      proposedAmount: publicMoney(b.proposedAmount?.toString() ?? null, b.currency),
      approvedAmount: publicMoney(b.approvedAmount?.toString() ?? null, b.currency),
      revisedAmount: publicMoney(b.revisedAmount?.toString() ?? null, b.currency),
      verificationStatus: b.verificationStatus,
      source: sourceAttribution(b.primarySourceRecord, String(b.fiscalYear)),
      href: `/budgets?tier=${b.tier}&year=${b.fiscalYear}`,
    })), pagination, total);
  }

  private budgetLineSummary(b: {
    id: string; description: string; budgetCode: string | null; category: string | null;
    projectCode: string | null; fiscalYear?: number; currency: string;
    proposedAmount: unknown; approvedAmount: unknown; revisedAmount: unknown;
    verificationStatus: string; institution: { name: string };
    budget?: { fiscalYear: number; tier: string };
    primarySourceRecord?: Parameters<typeof sourceAttribution>[0];
  }) {
    const year = b.fiscalYear ?? b.budget?.fiscalYear ?? null;
    const toStr = (v: unknown) => (v === null || v === undefined ? null : String(v));
    return {
      id: b.id, description: b.description, code: b.budgetCode, category: b.category,
      projectCode: b.projectCode, institution: b.institution.name, budgetYear: year,
      proposedAmount: publicMoney(toStr(b.proposedAmount), b.currency),
      approvedAmount: publicMoney(toStr(b.approvedAmount), b.currency),
      revisedAmount: publicMoney(toStr(b.revisedAmount), b.currency),
      verificationStatus: b.verificationStatus,
      source: sourceAttribution(b.primarySourceRecord, year ? String(year) : null),
      href: `/budgets/${b.id}`,
    };
  }

  async listBudgetLines(pagination: PublicPagination, query: { year?: string; category?: string; institutionId?: string; code?: string; projectCode?: string; q?: string; tier?: string }) {
    const year = query.year ? Number.parseInt(query.year, 10) : Number.NaN;
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(Number.isFinite(year) ? { budget: { fiscalYear: year } } : {}),
      ...(query.tier ? { budget: { ...(Number.isFinite(year) ? { fiscalYear: year } : {}), tier: query.tier.toUpperCase() } } : {}),
      ...(query.category ? { category: { equals: query.category, mode: "insensitive" as const } } : {}),
      ...(query.institutionId ? { institutionId: query.institutionId } : {}),
      ...(query.code ? { budgetCode: { contains: query.code, mode: "insensitive" as const } } : {}),
      ...(query.projectCode ? { projectCode: { equals: query.projectCode, mode: "insensitive" as const } } : {}),
      ...(query.q ? { OR: [{ description: { contains: query.q, mode: "insensitive" as const } }, { budgetCode: { equals: query.q, mode: "insensitive" as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.budgetLine.findMany({
        where: where as never, orderBy: { description: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: { institution: { select: { name: true } }, budget: { select: { fiscalYear: true, tier: true } }, ...SOURCE_INCLUDE },
      }),
      this.prisma.budgetLine.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((b) => this.budgetLineSummary(b as never)), pagination, total);
  }

  async getBudgetLine(id: string) {
    const line = await this.prisma.budgetLine.findFirst({
      where: { verificationStatus: PUB, OR: [{ id }, { budgetCode: id }] },
      include: { institution: { select: { id: true, name: true, slug: true } }, budget: { select: { fiscalYear: true, tier: true } }, ...SOURCE_INCLUDE },
    });
    if (!line) throw new NotFoundException("budget line not found");
    return publicDetailEnvelope(this.budgetLineSummary(line as never));
  }

  // ------------------------------------------------------------ allocations

  async listAllocations(pagination: PublicPagination, query: { state?: string; lga?: string; from?: string; to?: string; tier?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const period: Record<string, unknown> = {};
    if (query.from && !Number.isNaN(Date.parse(query.from))) period.gte = new Date(query.from);
    if (query.to && !Number.isNaN(Date.parse(query.to))) period.lte = new Date(query.to);
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(query.lga ? { lga: { OR: [{ slug: query.lga }, { sourceCode: query.lga }] } } : {}),
      ...(query.tier ? { tier: query.tier.toUpperCase() } : {}),
      ...(Object.keys(period).length ? { periodStart: period } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.allocation.findMany({
        where: where as never, orderBy: { periodStart: pagination.order === "asc" ? "asc" : "desc" },
        skip: pagination.offset, take: pagination.limit,
        include: {
          state: { select: { name: true, slug: true } }, lga: { select: { name: true, slug: true } },
          institution: { select: { name: true } }, ...SOURCE_INCLUDE,
        },
      }),
      this.prisma.allocation.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((a) => ({
      id: a.id, tier: a.tier,
      state: a.state?.name ?? null, lga: a.lga?.name ?? null,
      institution: a.institution?.name ?? null,
      faacAmount: publicMoney(a.amount.toString(), a.currency),
      periodStart: isoDate(a.periodStart), periodEnd: isoDate(a.periodEnd),
      verificationStatus: a.verificationStatus,
      source: sourceAttribution(a.primarySourceRecord, isoDate(a.periodStart)),
    })), pagination, total);
  }

  // -------------------------------------------------------------- contracts

  async listContracts(pagination: PublicPagination, query: { state?: string; lga?: string; year?: string; minAmount?: string; maxAmount?: string; contractorId?: string; status?: string; q?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const year = query.year ? Number.parseInt(query.year, 10) : Number.NaN;
    const decimal = (raw?: string) => (raw && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? raw.trim() : null);
    const min = decimal(query.minAmount); const max = decimal(query.maxAmount);
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(query.lga ? { lga: { OR: [{ slug: query.lga }, { sourceCode: query.lga }] } } : {}),
      ...(Number.isFinite(year) ? { awardDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)) } } : {}),
      ...(min || max ? { awardValue: { ...(min ? { gte: min } : {}), ...(max ? { lte: max } : {}) } } : {}),
      ...(query.contractorId ? { contractorId: query.contractorId } : {}),
      ...(query.status ? { status: query.status.toUpperCase() } : {}),
      ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" as const } }, { ocid: { contains: query.q, mode: "insensitive" as const } }, { contractor: { name: { contains: query.q, mode: "insensitive" as const } } }, { procuringEntity: { name: { contains: query.q, mode: "insensitive" as const } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.contract.findMany({
        where: where as never, orderBy: [{ awardDate: "desc" }, { createdAt: "desc" }],
        skip: pagination.offset, take: pagination.limit,
        include: {
          procuringEntity: { select: { id: true, name: true, slug: true } },
          contractor: { select: { id: true, name: true, slug: true } },
          state: { select: { name: true, slug: true, code: true } },
          lga: { select: { name: true, slug: true, sourceCode: true } },
          ...SOURCE_INCLUDE,
        },
      }),
      this.prisma.contract.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((c) => contractSummary({
      id: c.id, slug: c.slug, title: c.title,
      awardValue: c.awardValue?.toString() ?? null, currency: c.currency,
      awardDate: c.awardDate, status: c.status, ocid: c.ocid, category: c.category, method: c.method,
      verificationStatus: c.verificationStatus, contractor: c.contractor,
      procuringEntity: c.procuringEntity, state: c.state, lga: c.lga,
      source: c.primarySourceRecord,
    })), pagination, total);
  }

  async getContract(ref: string) {
    const contract = await this.prisma.contract.findFirst({
      where: { verificationStatus: PUB, OR: [{ slug: ref }, { id: ref }, { ocid: ref }] },
      include: {
        procuringEntity: { select: { id: true, name: true, slug: true } },
        contractor: { select: { id: true, name: true, slug: true } },
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        amendments: true, payments: true,
        budgetLine: { select: { id: true, budgetCode: true, description: true } },
        project: { select: { slug: true, title: true } },
        ...SOURCE_INCLUDE,
      },
    });
    if (!contract) throw new NotFoundException("contract not found");
    return publicDetailEnvelope({
      ...contractSummary({
        id: contract.id, slug: contract.slug, title: contract.title,
        awardValue: contract.awardValue?.toString() ?? null, currency: contract.currency,
        awardDate: contract.awardDate, status: contract.status, ocid: contract.ocid,
        category: contract.category, method: contract.method,
        verificationStatus: contract.verificationStatus, contractor: contract.contractor,
        procuringEntity: contract.procuringEntity, state: contract.state, lga: contract.lga,
        source: contract.primarySourceRecord,
      }),
      amendments: contract.amendments.map((a) => ({
        valueDelta: publicMoney(a.valueDelta?.toString() ?? null, a.currency),
        resultingValue: publicMoney(a.resultingValue?.toString() ?? null, a.currency),
        reason: a.reason ?? null,
        amendmentDate: isoDate(a.amendmentDate),
      })),
      payments: contract.payments.map((p) => ({
        paidAmount: publicMoney(p.amount?.toString() ?? null, p.currency),
        paymentDate: isoDate(p.paymentDate),
      })),
      budgetLine: contract.budgetLine ? { id: contract.budgetLine.id, code: contract.budgetLine.budgetCode, href: `/budgets/${contract.budgetLine.id}` } : null,
      project: contract.project ? { slug: contract.project.slug, title: contract.project.title, href: `/projects/${contract.project.slug}` } : null,
    });
  }

  async listContractors(pagination: PublicPagination, query: { q?: string }) {
    const where = query.q
      ? { verificationStatus: PUB, OR: [{ name: { contains: query.q, mode: "insensitive" as const } }, { slug: { contains: query.q, mode: "insensitive" as const } }] }
      : { verificationStatus: PUB };
    const [rows, total] = await Promise.all([
      this.prisma.contractor.findMany({
        where: where as never, orderBy: { name: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: { _count: { select: { contracts: true } }, ...SOURCE_INCLUDE },
      }),
      this.prisma.contractor.count({ where: where as never }),
    ]);
    const grouped = rows.length
      ? await this.prisma.contract.groupBy({
          by: ["contractorId"], where: { contractorId: { in: rows.map((r) => r.id) }, verificationStatus: PUB },
          _sum: { awardValue: true }, _count: { awardValue: true },
        })
      : [];
    const totals = new Map(grouped.map((g) => [g.contractorId, g]));
    return publicListEnvelope(rows.map((c) => {
      const agg = totals.get(c.id);
      return {
        id: c.id, slug: c.slug, name: c.name, registeredName: c.registeredName,
        awardCount: c._count.contracts,
        documentedAwardsCount: agg?._count.awardValue ?? 0,
        totalDocumentedAwardValue: publicMoney(agg?._sum.awardValue?.toString() ?? null),
        verificationStatus: c.verificationStatus,
        source: sourceAttribution(c.primarySourceRecord),
        note: "Multiple documented awards are not evidence of wrongdoing.",
        href: `/contractors/${c.slug}`,
      };
    }), pagination, total);
  }

  // --------------------------------------------------------------- projects

  async listProjects(pagination: PublicPagination, query: { state?: string; lga?: string; year?: string; status?: string; category?: string; q?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const year = query.year ? Number.parseInt(query.year, 10) : Number.NaN;
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(query.lga ? { lga: { OR: [{ slug: query.lga }, { sourceCode: query.lga }] } } : {}),
      ...(Number.isFinite(year) ? { budgetYear: year } : {}),
      ...(query.status ? { status: query.status.toUpperCase() } : {}),
      ...(query.category ? { category: { equals: query.category, mode: "insensitive" as const } } : {}),
      ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" as const } }, { slug: { contains: query.q, mode: "insensitive" as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.project.findMany({
        where: where as never, orderBy: { title: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: {
          fundingInstitution: { select: { name: true, slug: true } },
          implementingInstitution: { select: { name: true, slug: true } },
          state: { select: { name: true, slug: true } }, lga: { select: { name: true, slug: true } },
          ...SOURCE_INCLUDE,
        },
      }),
      this.prisma.project.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((p) => ({
      id: p.id, slug: p.slug, title: p.title, status: p.status, category: p.category, budgetYear: p.budgetYear,
      fundingInstitution: p.fundingInstitution.name, implementingInstitution: p.implementingInstitution.name,
      location: { state: p.state?.name ?? null, lga: p.lga?.name ?? null },
      verificationStatus: p.verificationStatus, source: sourceAttribution(p.primarySourceRecord),
      href: `/projects/${p.slug}`,
    })), pagination, total);
  }

  async getProject(ref: string) {
    const project = await this.prisma.project.findFirst({
      where: { verificationStatus: PUB, OR: [{ slug: ref }, { id: ref }] },
      include: {
        fundingInstitution: { select: { name: true, slug: true } },
        implementingInstitution: { select: { name: true, slug: true } },
        state: { select: { name: true, slug: true } }, lga: { select: { name: true, slug: true } },
        ...SOURCE_INCLUDE,
      },
    });
    if (!project) throw new NotFoundException("project not found");
    return publicDetailEnvelope({
      id: project.id, slug: project.slug, title: project.title, description: project.description,
      status: project.status, category: project.category, budgetYear: project.budgetYear,
      fundingInstitution: project.fundingInstitution.name,
      implementingInstitution: project.implementingInstitution.name,
      location: { state: project.state?.name ?? null, lga: project.lga?.name ?? null },
      verificationStatus: project.verificationStatus,
      source: sourceAttribution(project.primarySourceRecord),
      href: `/projects/${project.slug}`,
    });
  }

  // ----------------------------------------------------------- institutions

  async listInstitutions(pagination: PublicPagination, query: { tier?: string; state?: string; q?: string }) {
    const state = query.state ? await this.stateByRef(query.state) : null;
    const where: Record<string, unknown> = {
      verificationStatus: PUB,
      ...(query.tier ? { tier: query.tier.toUpperCase() } : {}),
      ...(state ? { stateId: state.id } : {}),
      ...(query.state && !state ? { id: "__no_match__" } : {}),
      ...(query.q ? { OR: [{ name: { contains: query.q, mode: "insensitive" as const } }, { acronym: { contains: query.q, mode: "insensitive" as const } }, { slug: { contains: query.q, mode: "insensitive" as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.institution.findMany({
        where: where as never, orderBy: { name: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: {
          type: { select: { name: true } }, state: { select: { name: true, slug: true } },
          lga: { select: { name: true, slug: true } }, ...SOURCE_INCLUDE,
        },
      }),
      this.prisma.institution.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((i) => ({
      id: i.id, name: i.name, slug: i.slug, acronym: i.acronym, code: i.code,
      type: i.type?.name ?? null, tier: i.tier,
      state: i.state?.name ?? null, lga: i.lga?.name ?? null,
      verificationStatus: i.verificationStatus, source: sourceAttribution(i.primarySourceRecord),
      href: `/institutions/${i.slug}`,
    })), pagination, total);
  }

  async getInstitution(ref: string) {
    const institution = await this.prisma.institution.findFirst({
      where: { verificationStatus: PUB, OR: [{ slug: ref }, { id: ref }] },
      include: {
        type: { select: { name: true } }, state: { select: { name: true, slug: true } },
        lga: { select: { name: true, slug: true } },
        _count: { select: { budgets: true, contractsAsProcurer: true, projectsFunded: true, offices: true } },
        ...SOURCE_INCLUDE,
      },
    });
    if (!institution) throw new NotFoundException("institution not found");
    const [budgets, contracts, projects] = await Promise.all([
      this.prisma.budget.findMany({ where: { institutionId: institution.id, verificationStatus: PUB }, orderBy: { fiscalYear: "desc" }, take: 10, select: { id: true, fiscalYear: true, tier: true, approvedAmount: true, currency: true } }),
      this.prisma.contract.findMany({ where: { procuringEntityId: institution.id, verificationStatus: PUB }, orderBy: { awardDate: "desc" }, take: 10, select: { slug: true, title: true, awardValue: true, currency: true } }),
      this.prisma.project.findMany({ where: { fundingInstitutionId: institution.id, verificationStatus: PUB }, orderBy: { title: "asc" }, take: 10, select: { slug: true, title: true, status: true } }),
    ]);
    return publicDetailEnvelope({
      id: institution.id, name: institution.name, slug: institution.slug, acronym: institution.acronym,
      type: institution.type?.name ?? null, tier: institution.tier,
      state: institution.state?.name ?? null, lga: institution.lga?.name ?? null,
      formerNames: institution.formerNames,
      counts: { budgets: institution._count.budgets, contracts: institution._count.contractsAsProcurer, projectsFunded: institution._count.projectsFunded, offices: institution._count.offices },
      recentBudgets: budgets.map((b) => ({ id: b.id, budgetYear: b.fiscalYear, tier: b.tier, approvedAmount: publicMoney(b.approvedAmount?.toString() ?? null, b.currency), href: `/budgets?tier=${b.tier}&year=${b.fiscalYear}` })),
      recentContracts: contracts.map((c) => ({ slug: c.slug, title: c.title, contractAmount: publicMoney(c.awardValue?.toString() ?? null, c.currency), href: `/contracts/${c.slug}` })),
      recentProjects: projects.map((p) => ({ slug: p.slug, title: p.title, status: p.status, href: `/projects/${p.slug}` })),
      verificationStatus: institution.verificationStatus,
      source: sourceAttribution(institution.primarySourceRecord),
      href: `/institutions/${institution.slug}`,
    });
  }

  // ---------------------------------------------------------------- sources

  async listSources(pagination: PublicPagination, query: { q?: string }) {
    const where = query.q ? { OR: [{ name: { contains: query.q, mode: "insensitive" as const } }, { slug: { contains: query.q, mode: "insensitive" as const } }] } : {};
    const [rows, total] = await Promise.all([
      this.prisma.dataSource.findMany({
        where: where as never, orderBy: { name: sortOrder(pagination) },
        skip: pagination.offset, take: pagination.limit,
        include: { publisherInstitution: { select: { name: true } } },
      }),
      this.prisma.dataSource.count({ where: where as never }),
    ]);
    return publicListEnvelope(rows.map((s) => ({
      id: s.id, slug: s.slug, name: s.name,
      publisher: s.publisherName, publisherInstitution: s.publisherInstitution?.name ?? null,
      sourceUrl: s.baseUrl, sourceType: s.sourceType,
      licenceName: s.licenceName, licenceUrl: s.licenceUrl, licenceNote: s.termsNotes,
      coveragePeriod: s.coverageNotes,
    })), pagination, total);
  }

  // ------------------------------------------------------------- statistics

  async statistics(yearRaw?: string) {
    const year = yearRaw ? Number.parseInt(yearRaw, 10) : Number.NaN;
    const budgetWhere = Number.isFinite(year) ? { fiscalYear: year } : {};
    const [contractAgg, budgetAgg, allocationAgg, projects, completed, unverified, counts] = await Promise.all([
      this.prisma.contract.aggregate({ where: { verificationStatus: PUB }, _sum: { awardValue: true }, _count: { awardValue: true } }),
      this.prisma.budget.aggregate({ where: { verificationStatus: PUB, ...budgetWhere }, _sum: { approvedAmount: true }, _count: { approvedAmount: true } }),
      this.prisma.allocation.aggregate({
        where: { verificationStatus: PUB, ...(Number.isFinite(year) ? { periodStart: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)) } } : {}) },
        _sum: { amount: true }, _count: { amount: true },
      }),
      this.prisma.project.count({ where: { verificationStatus: PUB } }),
      this.prisma.project.count({ where: { verificationStatus: PUB, status: "COMPLETED" } }),
      this.prisma.project.count({ where: { verificationStatus: PUB, status: "UNVERIFIED" } }),
      Promise.all([
        this.prisma.contract.count({ where: { verificationStatus: PUB } }),
        this.prisma.allocation.count({ where: { verificationStatus: PUB } }),
        this.prisma.budgetLine.count({ where: { verificationStatus: PUB } }),
        this.prisma.official.count({ where: { verificationStatus: PUB } }),
      ]),
    ]);
    return publicDetailEnvelope({
      approvedBudgetTotal: publicMoney(budgetAgg._sum.approvedAmount?.toString() ?? null),
      documentedContractAwardsTotal: publicMoney(contractAgg._sum.awardValue?.toString() ?? null),
      faacAllocationsTotal: publicMoney(allocationAgg._sum.amount?.toString() ?? null),
      year: Number.isFinite(year) ? year : null,
      trackedProjects: projects,
      completedProjects: completed,
      projectsAwaitingVerification: unverified,
      coverage: {
        contracts: counts[0], allocations: counts[1], budgetLines: counts[2], officials: counts[3],
        note: "Published records only. Money totals sum one named stage and never mix stages; null means no published figure for that stage.",
      },
    });
  }

  // ---------------------------------------------------------------- exports

  async exportCounts(): Promise<Record<string, number>> {
    const [contracts, allocations, budgetLines, projects, officials, institutions, states, lgas, contractors, sources, budgets] = await Promise.all([
      this.prisma.contract.count({ where: { verificationStatus: PUB } }),
      this.prisma.allocation.count({ where: { verificationStatus: PUB } }),
      this.prisma.budgetLine.count({ where: { verificationStatus: PUB } }),
      this.prisma.project.count({ where: { verificationStatus: PUB } }),
      this.prisma.official.count({ where: { verificationStatus: PUB } }),
      this.prisma.institution.count({ where: { verificationStatus: PUB } }),
      this.prisma.state.count(),
      this.prisma.lga.count(),
      this.prisma.contractor.count({ where: { verificationStatus: PUB } }),
      this.prisma.dataSource.count(),
      this.prisma.budget.count({ where: { verificationStatus: PUB } }),
    ]);
    return { contracts, allocations, "budget-lines": budgetLines, projects, officials, institutions, states, lgas, contractors, sources, budgets };
  }

  async exportManifest() {
    return publicDetailEnvelope(bulkDownloadManifest(await this.exportCounts()));
  }

  /** Flat rows for one dataset export, capped at 10,000 published records. */
  async exportRows(dataset: ExportDataset): Promise<{ columns: string[]; rows: Array<Record<string, string | number | boolean | null>> }> {
    const take = 10_000;
    switch (dataset) {
      case "contracts": {
        const rows = await this.prisma.contract.findMany({
          where: { verificationStatus: PUB }, take, orderBy: { awardDate: "desc" },
          include: {
            procuringEntity: { select: { name: true } }, contractor: { select: { name: true } },
            state: { select: { name: true } }, lga: { select: { name: true } }, ...SOURCE_INCLUDE,
          },
        });
        return {
          columns: ["id", "slug", "title", "contract_amount", "currency", "contractor", "procuring_entity", "state", "lga", "award_date", "status", "ocid", "verification_status", "source"],
          rows: rows.map((c) => ({
            id: c.id, slug: c.slug, title: c.title, contract_amount: c.awardValue?.toString() ?? null,
            currency: c.currency, contractor: c.contractor?.name ?? null, procuring_entity: c.procuringEntity.name,
            state: c.state?.name ?? null, lga: c.lga?.name ?? null, award_date: isoDate(c.awardDate),
            status: c.status, ocid: c.ocid, verification_status: c.verificationStatus,
            source: sourceAttribution(c.primarySourceRecord)?.name ?? null,
          })),
        };
      }
      case "allocations": {
        const rows = await this.prisma.allocation.findMany({
          where: { verificationStatus: PUB }, take, orderBy: { periodStart: "asc" },
          include: { state: { select: { name: true } }, lga: { select: { name: true } }, ...SOURCE_INCLUDE },
        });
        return {
          columns: ["id", "tier", "state", "lga", "amount", "currency", "period_start", "period_end", "verification_status", "source"],
          rows: rows.map((a) => ({
            id: a.id, tier: a.tier, state: a.state?.name ?? null, lga: a.lga?.name ?? null,
            amount: a.amount.toString(), currency: a.currency,
            period_start: isoDate(a.periodStart), period_end: isoDate(a.periodEnd),
            verification_status: a.verificationStatus, source: sourceAttribution(a.primarySourceRecord)?.name ?? null,
          })),
        };
      }
      case "budget-lines": {
        const rows = await this.prisma.budgetLine.findMany({
          where: { verificationStatus: PUB }, take, orderBy: { description: "asc" },
          include: { institution: { select: { name: true } }, budget: { select: { fiscalYear: true } }, ...SOURCE_INCLUDE },
        });
        return {
          columns: ["id", "description", "budget_code", "category", "project_code", "institution", "fiscal_year", "proposed_amount", "approved_amount", "revised_amount", "currency", "verification_status", "source"],
          rows: rows.map((b) => ({
            id: b.id, description: b.description, budget_code: b.budgetCode, category: b.category,
            project_code: b.projectCode, institution: b.institution.name, fiscal_year: b.budget.fiscalYear,
            proposed_amount: b.proposedAmount?.toString() ?? null, approved_amount: b.approvedAmount?.toString() ?? null,
            revised_amount: b.revisedAmount?.toString() ?? null, currency: b.currency,
            verification_status: b.verificationStatus, source: sourceAttribution(b.primarySourceRecord)?.name ?? null,
          })),
        };
      }
      case "projects": {
        const rows = await this.prisma.project.findMany({
          where: { verificationStatus: PUB }, take, orderBy: { title: "asc" },
          include: { state: { select: { name: true } }, lga: { select: { name: true } }, ...SOURCE_INCLUDE },
        });
        return {
          columns: ["id", "slug", "title", "status", "category", "budget_year", "state", "lga", "verification_status", "source"],
          rows: rows.map((p) => ({
            id: p.id, slug: p.slug, title: p.title, status: p.status, category: p.category,
            budget_year: p.budgetYear, state: p.state?.name ?? null, lga: p.lga?.name ?? null,
            verification_status: p.verificationStatus, source: sourceAttribution(p.primarySourceRecord)?.name ?? null,
          })),
        };
      }
      case "officials": {
        const rows = await this.prisma.official.findMany({ where: { verificationStatus: PUB }, take, orderBy: { fullName: "asc" } });
        return {
          columns: ["id", "slug", "full_name", "verification_status"],
          rows: rows.map((o) => ({ id: o.id, slug: o.slug, full_name: o.fullName, verification_status: o.verificationStatus })),
        };
      }
      case "institutions": {
        const rows = await this.prisma.institution.findMany({ where: { verificationStatus: PUB }, take, orderBy: { name: "asc" } });
        return {
          columns: ["id", "slug", "name", "acronym", "tier", "verification_status"],
          rows: rows.map((i) => ({ id: i.id, slug: i.slug, name: i.name, acronym: i.acronym, tier: i.tier, verification_status: i.verificationStatus })),
        };
      }
      case "states": {
        const rows = await this.prisma.state.findMany({ take, orderBy: { name: "asc" } });
        return {
          columns: ["id", "name", "slug", "code", "is_federal_capital"],
          rows: rows.map((s) => ({ id: s.id, name: s.name, slug: s.slug, code: s.code, is_federal_capital: s.isFederalCapital })),
        };
      }
      case "lgas": {
        const rows = await this.prisma.lga.findMany({ take, orderBy: { name: "asc" }, include: { state: { select: { name: true } } } });
        return {
          columns: ["id", "name", "slug", "source_code", "state"],
          rows: rows.map((l) => ({ id: l.id, name: l.name, slug: l.slug, source_code: l.sourceCode, state: l.state.name })),
        };
      }
      case "contractors": {
        const rows = await this.prisma.contractor.findMany({ where: { verificationStatus: PUB }, take, orderBy: { name: "asc" } });
        return {
          columns: ["id", "slug", "name", "registered_name", "verification_status"],
          rows: rows.map((c) => ({ id: c.id, slug: c.slug, name: c.name, registered_name: c.registeredName, verification_status: c.verificationStatus })),
        };
      }
      case "sources": {
        const rows = await this.prisma.dataSource.findMany({ take, orderBy: { name: "asc" } });
        return {
          columns: ["id", "slug", "name", "publisher", "source_type", "licence_name", "coverage_notes"],
          rows: rows.map((s) => ({ id: s.id, slug: s.slug, name: s.name, publisher: s.publisherName, source_type: s.sourceType, licence_name: s.licenceName, coverage_notes: s.coverageNotes })),
        };
      }
      case "budgets": {
        const rows = await this.prisma.budget.findMany({
          where: { verificationStatus: PUB }, take, orderBy: { fiscalYear: "desc" },
          include: { institution: { select: { name: true } } },
        });
        return {
          columns: ["id", "title", "tier", "fiscal_year", "institution", "proposed_amount", "approved_amount", "revised_amount", "currency", "verification_status"],
          rows: rows.map((b) => ({
            id: b.id, title: b.title, tier: b.tier, fiscal_year: b.fiscalYear, institution: b.institution.name,
            proposed_amount: b.proposedAmount?.toString() ?? null, approved_amount: b.approvedAmount?.toString() ?? null,
            revised_amount: b.revisedAmount?.toString() ?? null, currency: b.currency, verification_status: b.verificationStatus,
          })),
        };
      }
    }
  }

  async exportCsv(dataset: string): Promise<string> {
    if (!isExportDataset(dataset)) throw new NotFoundException(`unknown export dataset: ${dataset}`);
    const { columns, rows } = await this.exportRows(dataset);
    return rowsToCsv(columns, rows);
  }

  async exportJson(dataset: string) {
    if (!isExportDataset(dataset)) throw new NotFoundException(`unknown export dataset: ${dataset}`);
    const { rows } = await this.exportRows(dataset);
    return {
      dataset,
      licence: "CC BY 4.0",
      generatedAt: new Date().toISOString(),
      count: rows.length,
      data: rows,
    };
  }
}
