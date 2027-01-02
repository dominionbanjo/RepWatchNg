import { Injectable, Logger } from "@nestjs/common";
import { searchHitHref, type SearchGroupKey } from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { PUBLIC_VERIFICATION_STATUSES } from "../explorer/explorer-shaping";

export const SEARCH_INDEX_UID = "repwatch_public_v1";

export interface SearchDocument {
  id: string;
  kind: string;
  group: SearchGroupKey;
  title: string;
  subtitle: string | null;
  codes: Array<string | null>;
  href: string;
  verificationStatus: string | null;
  sourceName: string | null;
}

function meiliConfig(): { url: string; key: string } | null {
  const url = process.env.MEILISEARCH_URL?.replace(/\/$/, "");
  const key = process.env.MEILI_MASTER_KEY;
  if (!url || !key) return null;
  return { url, key };
}

/**
 * Meilisearch indexing for grouped global search (Stage 11, decision
 * D-01). The database stays the source of truth: this service builds
 * rebuildable documents from published records, pushes them to the
 * `repwatch_public_v1` index, and fails soft to the database query
 * path when Meilisearch is unreachable.
 */
@Injectable()
export class SearchIndexService {
  private readonly logger = new Logger(SearchIndexService.name);
  private syncInFlight = false;

  constructor(private readonly prisma: PrismaService) {}

  private async meili(path: string, init?: RequestInit): Promise<Response> {
    const config = meiliConfig();
    if (!config) throw new Error("Meilisearch is not configured");
    return fetch(`${config.url}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  }

  async ping(): Promise<boolean> {
    try {
      const response = await this.meili("/health");
      return response.ok;
    } catch {
      return false;
    }
  }

  async searchMeilisearch(query: string, limit = 100): Promise<SearchDocument[] | null> {
    try {
      const response = await this.meili(`/indexes/${SEARCH_INDEX_UID}/search`, {
        method: "POST",
        body: JSON.stringify({ q: query, limit }),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { hits?: SearchDocument[] };
      return body.hits ?? [];
    } catch (error) {
      this.logger.warn(`Meilisearch search unavailable, falling back to database: ${String(error)}`);
      return null;
    }
  }

  async indexDocuments(documents: SearchDocument[]): Promise<number> {
    let indexed = 0;
    for (let i = 0; i < documents.length; i += 200) {
      const chunk = documents.slice(i, i + 200);
      const response = await this.meili(`/indexes/${SEARCH_INDEX_UID}/documents?primaryKey=id`, {
        method: "POST",
        body: JSON.stringify(chunk),
      });
      if (!response.ok) throw new Error(`Meilisearch indexing failed (${response.status})`);
      indexed += chunk.length;
    }
    return indexed;
  }

  async buildDocuments(): Promise<SearchDocument[]> {
    const pub = { in: [...PUBLIC_VERIFICATION_STATUSES] };
    const [states, lgas, institutions, officials, budgetLines, budgets, contracts, contractors, projects, reports, sources] =
      await Promise.all([
        this.prisma.state.findMany({ select: { id: true, name: true, slug: true, code: true } }),
        this.prisma.lga.findMany({ include: { state: { select: { name: true, slug: true } } } }),
        this.prisma.institution.findMany({
          where: { verificationStatus: pub },
          include: { state: { select: { name: true } }, type: { select: { name: true } }, primarySourceRecord: { include: { dataSource: true } } },
        }),
        this.prisma.official.findMany({
          where: { verificationStatus: pub },
          include: {
            tenures: { include: { office: { select: { title: true } } }, orderBy: { startDate: "desc" }, take: 1 },
            primarySourceRecord: { include: { dataSource: true } },
          },
          take: 5000,
        }),
        this.prisma.budgetLine.findMany({
          where: { verificationStatus: pub },
          include: { institution: { select: { name: true } }, budget: { select: { fiscalYear: true, tier: true } } },
          take: 5000,
        }),
        this.prisma.budget.findMany({
          where: { verificationStatus: pub },
          include: { institution: { select: { name: true } } },
          take: 2000,
        }),
        this.prisma.contract.findMany({
          where: { verificationStatus: pub },
          include: {
            contractor: { select: { name: true } },
            state: { select: { name: true } },
            lga: { select: { name: true } },
            primarySourceRecord: { include: { dataSource: true } },
          },
          take: 5000,
        }),
        this.prisma.contractor.findMany({
          where: { verificationStatus: pub },
          include: { primarySourceRecord: { include: { dataSource: true } } },
          take: 5000,
        }),
        this.prisma.project.findMany({
          where: { verificationStatus: pub },
          include: {
            state: { select: { name: true } },
            lga: { select: { name: true } },
            primarySourceRecord: { include: { dataSource: true } },
          },
          take: 5000,
        }),
        this.prisma.publishedReport.findMany({ where: { status: "PUBLISHED" }, take: 1000 }),
        this.prisma.dataSource.findMany({ take: 1000 }),
      ]);

    const docs: SearchDocument[] = [];
    for (const s of states) {
      docs.push({
        id: `state_${s.id}`, kind: "state", group: "locations", title: s.name,
        subtitle: "State", codes: [s.slug, s.code], href: searchHitHref("state", { slug: s.slug, id: s.id }),
        verificationStatus: null, sourceName: null,
      });
    }
    for (const l of lgas) {
      docs.push({
        id: `lga_${l.id}`, kind: "lga", group: "locations", title: l.name,
        subtitle: `LGA in ${l.state.name}`, codes: [l.slug, l.sourceCode, `${l.state.name} ${l.name}`],
        href: searchHitHref("lga", { slug: l.slug, id: l.id, stateSlug: l.state.slug }),
        verificationStatus: null, sourceName: null,
      });
    }
    for (const i of institutions) {
      docs.push({
        id: `institution_${i.id}`, kind: "institution", group: "institutions", title: i.name,
        subtitle: [i.acronym, i.type?.name, i.state?.name].filter(Boolean).join(" · ") || null,
        codes: [i.slug, i.acronym, ...(i.formerNames ?? [])],
        href: searchHitHref("institution", { slug: i.slug, id: i.id }),
        verificationStatus: i.verificationStatus, sourceName: i.primarySourceRecord?.dataSource?.name ?? null,
      });
    }
    for (const o of officials) {
      const office = o.tenures[0]?.office?.title ?? null;
      docs.push({
        id: `official_${o.id}`, kind: "official", group: "officials", title: o.fullName,
        subtitle: office, codes: [o.slug], href: searchHitHref("official", { slug: o.slug, id: o.id }),
        verificationStatus: o.verificationStatus, sourceName: o.primarySourceRecord?.dataSource?.name ?? null,
      });
    }
    for (const b of budgetLines) {
      docs.push({
        id: `budget-line_${b.id}`, kind: "budget-line", group: "budgets",
        title: b.description || b.budgetCode || "Budget line",
        subtitle: `${b.institution.name} · ${b.budget.fiscalYear}`,
        codes: [b.budgetCode, b.projectCode], href: searchHitHref("budget-line", { id: b.id }),
        verificationStatus: b.verificationStatus, sourceName: null,
      });
    }
    for (const b of budgets) {
      docs.push({
        id: `budget_${b.id}`, kind: "budget", group: "budgets",
        title: b.title || `${b.institution.name} budget ${b.fiscalYear}`,
        subtitle: `${b.institution.name} · ${b.fiscalYear}`,
        codes: [], href: searchHitHref("budget", { id: b.id, tier: b.tier, fiscalYear: b.fiscalYear }),
        verificationStatus: b.verificationStatus, sourceName: null,
      });
    }
    for (const c of contracts) {
      docs.push({
        id: `contract_${c.id}`, kind: "contract", group: "contracts", title: c.title,
        subtitle: [c.contractor?.name, c.lga?.name ?? c.state?.name].filter(Boolean).join(" · ") || null,
        codes: [c.slug, c.ocid], href: searchHitHref("contract", { slug: c.slug, id: c.id }),
        verificationStatus: c.verificationStatus, sourceName: c.primarySourceRecord?.dataSource?.name ?? null,
      });
    }
    for (const c of contractors) {
      docs.push({
        id: `contractor_${c.id}`, kind: "contractor", group: "contractors", title: c.name,
        subtitle: c.registeredName, codes: [c.slug, c.registrationIdentifier],
        href: searchHitHref("contractor", { slug: c.slug, id: c.id }),
        verificationStatus: c.verificationStatus, sourceName: c.primarySourceRecord?.dataSource?.name ?? null,
      });
    }
    for (const p of projects) {
      docs.push({
        id: `project_${p.id}`, kind: "project", group: "projects", title: p.title,
        subtitle: [p.lga?.name ?? p.state?.name, p.category].filter(Boolean).join(" · ") || null,
        codes: [p.slug], href: searchHitHref("project", { slug: p.slug, id: p.id }),
        verificationStatus: p.verificationStatus, sourceName: p.primarySourceRecord?.dataSource?.name ?? null,
      });
    }
    for (const r of reports) {
      docs.push({
        id: `published-report_${r.id}`, kind: "published-report", group: "documents", title: r.title,
        subtitle: r.summary?.slice(0, 160) ?? null, codes: [r.slug],
        href: searchHitHref("published-report", { slug: r.slug, id: r.id }),
        verificationStatus: null, sourceName: null,
      });
    }
    for (const s of sources) {
      docs.push({
        id: `source_${s.id}`, kind: "source", group: "documents", title: s.name,
        subtitle: s.publisherName, codes: [s.slug], href: searchHitHref("source", { slug: s.slug, id: s.id }),
        verificationStatus: null, sourceName: s.name,
      });
    }
    return docs;
  }

  async rebuild(): Promise<{ indexed: number; engine: "meilisearch" }> {
    const documents = await this.buildDocuments();
    try {
      await this.meili(`/indexes/${SEARCH_INDEX_UID}`, { method: "DELETE" });
    } catch {
      // A missing index is the normal first-run case.
    }
    const indexed = await this.indexDocuments(documents);
    this.logger.log(`search index rebuilt with ${indexed} documents`);
    return { indexed, engine: "meilisearch" };
  }

  /** Fire-and-forget freshness hook used after imports and moderation approvals. */
  queueResync(reason: string): void {
    if (this.syncInFlight) return;
    this.syncInFlight = true;
    void this.rebuild()
      .catch((error) => this.logger.warn(`search resync after ${reason} failed (database fallback stays live): ${String(error)}`))
      .finally(() => {
        this.syncInFlight = false;
      });
  }
}
