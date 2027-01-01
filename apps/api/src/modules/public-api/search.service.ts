import { Injectable } from "@nestjs/common";
import {
  groupSearchHits,
  scoreSearchCandidate,
  searchHitHref,
  type GroupedSearchResponse,
  type SearchHit,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { PUBLIC_VERIFICATION_STATUSES } from "../explorer/explorer-shaping";
import { SearchIndexService, type SearchDocument } from "./search-index.service";

/**
 * Grouped global search (blueprint Section 11). Meilisearch answers
 * first when it is configured and populated; the database query path
 * below produces the same groups with the same ranking rules, so
 * search keeps working in environments without the index. Ranking is
 * recomputed here for both engines: an exact budget code lands on its
 * budget line, and an exact LGA name such as Aba North outranks weaker
 * text matches in other groups.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly index: SearchIndexService,
  ) {}

  private hit(doc: SearchDocument, query: string): SearchHit {
    const scored = scoreSearchCandidate({
      query,
      title: doc.title,
      codes: doc.codes,
      subtitle: doc.subtitle,
      group: doc.group,
    });
    return {
      id: doc.id,
      kind: doc.kind,
      group: doc.group,
      title: doc.title,
      subtitle: doc.subtitle,
      href: doc.href,
      score: scored.score,
      matchQuality: scored.matchQuality,
      verificationStatus: doc.verificationStatus,
      sourceName: doc.sourceName,
    };
  }

  async groupedSearch(queryRaw: string): Promise<GroupedSearchResponse> {
    const query = queryRaw.trim();
    if (!query) {
      return { query, groups: [], total: 0, engine: "database", generatedAt: new Date().toISOString() };
    }

    const fromIndex = await this.index.searchMeilisearch(query, 100);
    if (fromIndex && fromIndex.length > 0) {
      const hits = fromIndex.map((doc) => this.hit(doc, query));
      const groups = groupSearchHits(query, hits);
      return {
        query,
        groups,
        total: groups.reduce((sum, g) => sum + g.hits.length, 0),
        engine: "meilisearch",
        generatedAt: new Date().toISOString(),
      };
    }

    const hits = await this.databaseHits(query);
    const groups = groupSearchHits(query, hits);
    return {
      query,
      groups,
      total: groups.reduce((sum, g) => sum + g.hits.length, 0),
      engine: "database",
      generatedAt: new Date().toISOString(),
    };
  }

  private async databaseHits(query: string): Promise<SearchHit[]> {
    const pub = { in: [...PUBLIC_VERIFICATION_STATUSES] };
    const contains = { contains: query, mode: "insensitive" as const };
    const take = 25;
    const [
      states, lgas, institutions, officials, budgetLines, budgets,
      contracts, contractors, projects, reports, sources,
    ] = await Promise.all([
      this.prisma.state.findMany({ where: { OR: [{ name: contains }, { slug: contains }, { code: contains }] }, take }),
      this.prisma.lga.findMany({
        where: { OR: [{ name: contains }, { slug: contains }, { sourceCode: contains }] },
        include: { state: { select: { name: true, slug: true } } }, take,
      }),
      this.prisma.institution.findMany({
        where: { verificationStatus: pub, OR: [{ name: contains }, { acronym: contains }, { slug: contains }] },
        include: { state: { select: { name: true } }, primarySourceRecord: { include: { dataSource: true } } }, take,
      }),
      this.prisma.official.findMany({
        where: { verificationStatus: pub, fullName: contains },
        include: {
          tenures: { include: { office: { select: { title: true } } }, orderBy: { startDate: "desc" }, take: 1 },
          primarySourceRecord: { include: { dataSource: true } },
        }, take,
      }),
      this.prisma.budgetLine.findMany({
        where: {
          verificationStatus: pub,
          OR: [
            { budgetCode: { equals: query, mode: "insensitive" as const } },
            { budgetCode: contains },
            { projectCode: { equals: query, mode: "insensitive" as const } },
            { description: contains },
            { projectDescription: contains },
          ],
        },
        include: { institution: { select: { name: true } }, budget: { select: { fiscalYear: true, tier: true } } },
        take,
      }),
      this.prisma.budget.findMany({
        where: { verificationStatus: pub, title: contains },
        include: { institution: { select: { name: true } } }, take,
      }),
      this.prisma.contract.findMany({
        where: {
          verificationStatus: pub,
          OR: [
            { title: contains }, { ocid: contains }, { slug: contains },
            { contractor: { name: contains } },
            { procuringEntity: { name: contains } },
          ],
        },
        include: {
          contractor: { select: { name: true } }, state: { select: { name: true } },
          lga: { select: { name: true } }, primarySourceRecord: { include: { dataSource: true } },
        }, take,
      }),
      this.prisma.contractor.findMany({
        where: { verificationStatus: pub, OR: [{ name: contains }, { registeredName: contains }, { slug: contains }] },
        include: { primarySourceRecord: { include: { dataSource: true } } }, take,
      }),
      this.prisma.project.findMany({
        where: { verificationStatus: pub, OR: [{ title: contains }, { slug: contains }] },
        include: {
          state: { select: { name: true } }, lga: { select: { name: true } },
          primarySourceRecord: { include: { dataSource: true } },
        }, take,
      }),
      this.prisma.publishedReport.findMany({
        where: { status: "PUBLISHED", OR: [{ title: contains }, { summary: contains }] }, take,
      }),
      this.prisma.dataSource.findMany({ where: { OR: [{ name: contains }, { slug: contains }] }, take }),
    ]);

    const docs: SearchDocument[] = [];
    for (const s of states) docs.push({
      id: `state_${s.id}`, kind: "state", group: "locations", title: s.name, subtitle: "State",
      codes: [s.slug, s.code], href: searchHitHref("state", { slug: s.slug, id: s.id }),
      verificationStatus: null, sourceName: null,
    });
    for (const l of lgas) docs.push({
      id: `lga_${l.id}`, kind: "lga", group: "locations", title: l.name,
      subtitle: `LGA in ${l.state.name}`, codes: [l.slug, l.sourceCode, `${l.state.name} ${l.name}`],
      href: searchHitHref("lga", { slug: l.slug, id: l.id, stateSlug: l.state.slug }),
      verificationStatus: null, sourceName: null,
    });
    for (const i of institutions) docs.push({
      id: `institution_${i.id}`, kind: "institution", group: "institutions", title: i.name,
      subtitle: [i.acronym, i.state?.name].filter(Boolean).join(" · ") || null,
      codes: [i.slug, i.acronym], href: searchHitHref("institution", { slug: i.slug, id: i.id }),
      verificationStatus: i.verificationStatus, sourceName: i.primarySourceRecord?.dataSource?.name ?? null,
    });
    for (const o of officials) docs.push({
      id: `official_${o.id}`, kind: "official", group: "officials", title: o.fullName,
      subtitle: o.tenures[0]?.office?.title ?? null, codes: [o.slug],
      href: searchHitHref("official", { slug: o.slug, id: o.id }),
      verificationStatus: o.verificationStatus, sourceName: o.primarySourceRecord?.dataSource?.name ?? null,
    });
    for (const b of budgetLines) docs.push({
      id: `budget-line_${b.id}`, kind: "budget-line", group: "budgets",
      title: b.description || b.budgetCode || "Budget line",
      subtitle: `${b.institution.name} · ${b.budget.fiscalYear}`,
      codes: [b.budgetCode, b.projectCode], href: searchHitHref("budget-line", { id: b.id }),
      verificationStatus: b.verificationStatus, sourceName: null,
    });
    for (const b of budgets) docs.push({
      id: `budget_${b.id}`, kind: "budget", group: "budgets",
      title: b.title || `${b.institution.name} budget ${b.fiscalYear}`,
      subtitle: `${b.institution.name} · ${b.fiscalYear}`, codes: [],
      href: searchHitHref("budget", { id: b.id, tier: b.tier, fiscalYear: b.fiscalYear }),
      verificationStatus: b.verificationStatus, sourceName: null,
    });
    for (const c of contracts) docs.push({
      id: `contract_${c.id}`, kind: "contract", group: "contracts", title: c.title,
      subtitle: [c.contractor?.name, c.lga?.name ?? c.state?.name].filter(Boolean).join(" · ") || null,
      codes: [c.slug, c.ocid], href: searchHitHref("contract", { slug: c.slug, id: c.id }),
      verificationStatus: c.verificationStatus, sourceName: c.primarySourceRecord?.dataSource?.name ?? null,
    });
    for (const c of contractors) docs.push({
      id: `contractor_${c.id}`, kind: "contractor", group: "contractors", title: c.name,
      subtitle: c.registeredName, codes: [c.slug, c.registrationIdentifier],
      href: searchHitHref("contractor", { slug: c.slug, id: c.id }),
      verificationStatus: c.verificationStatus, sourceName: c.primarySourceRecord?.dataSource?.name ?? null,
    });
    for (const p of projects) docs.push({
      id: `project_${p.id}`, kind: "project", group: "projects", title: p.title,
      subtitle: [p.lga?.name ?? p.state?.name, p.category].filter(Boolean).join(" · ") || null,
      codes: [p.slug], href: searchHitHref("project", { slug: p.slug, id: p.id }),
      verificationStatus: p.verificationStatus, sourceName: p.primarySourceRecord?.dataSource?.name ?? null,
    });
    for (const r of reports) docs.push({
      id: `published-report_${r.id}`, kind: "published-report", group: "documents", title: r.title,
      subtitle: r.summary?.slice(0, 160) ?? null, codes: [r.slug],
      href: searchHitHref("published-report", { slug: r.slug, id: r.id }),
      verificationStatus: null, sourceName: null,
    });
    for (const s of sources) docs.push({
      id: `source_${s.id}`, kind: "source", group: "documents", title: s.name, subtitle: s.publisherName,
      codes: [s.slug], href: searchHitHref("source", { slug: s.slug, id: s.id }),
      verificationStatus: null, sourceName: s.name,
    });

    return docs.map((doc) => this.hit(doc, query));
  }
}
