import { Body, Controller, Get, NotFoundException, Param, Post, Query, Req } from "@nestjs/common";
import {
  createImportSchema,
  reviewDecisionSchema,
  type CreateImportBody,
  type ReviewDecisionBody,
} from "@repwatch/shared";
import { budgetCategoryLabel } from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { sumDecimalStrings } from "../explorer/explorer-shaping";
import { CurrentUser, Public, RequirePermissions, ScopedResource } from "../identity/decorators";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import { ImportService } from "./import.service";
import { listConnectors } from "./registry";
import { ReviewService } from "./review.service";
import { getBudgetLineStageFigures } from "../finance/money-stages.service";

interface HttpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

function meta(request: HttpRequestLike): RequestMeta {
  const userAgent = request.headers["user-agent"];
  return {
    ipAddress: request.ip,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent,
  };
}

/**
 * Admin ingestion endpoints (blueprint modules: data-imports and
 * data-quality). The API only enqueues and reads; import work runs in
 * the worker. Every route declares its permissions from the Stage 3
 * matrix, and review decisions carry the geographic layer in the service.
 */
@Controller("admin")
export class IngestionAdminController {
  constructor(
    private readonly imports: ImportService,
    private readonly review: ReviewService,
  ) {}

  @Get("imports/connectors")
  @RequirePermissions(["sources:view_health", "sources:configure", "imports:run"], { any: true })
  connectors() {
    return listConnectors();
  }

  @Post("imports")
  @RequirePermissions(["imports:run"])
  create(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createImportSchema)) body: CreateImportBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.imports.createImport(user, body, meta(request));
  }

  @Get("imports")
  @RequirePermissions(["imports:manage", "sources:view_health"], { any: true })
  list(
    @Query("status") status?: string,
    @Query("connectorKey") connectorKey?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.imports.listImports({
      status,
      connectorKey,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("imports/coverage")
  @RequirePermissions(["imports:manage", "sources:view_health", "analytics:view"], { any: true })
  coverage(@Query("connectorKey") connectorKey?: string) {
    return this.imports.coverage(connectorKey);
  }

  /**
   * Stage 13 source health: last success/failure, freshness and stale
   * flag per source, plus each resolved schedule. Mounted before
   * imports/:id so "health" is never parsed as an import id.
   */
  @Get("sources/health")
  @RequirePermissions(["sources:view_health", "imports:manage", "analytics:view"], { any: true })
  sourceHealth() {
    return this.imports.listSourceHealth();
  }

  @Get("imports/:id")
  @RequirePermissions(["imports:manage", "sources:view_health"], { any: true })
  detail(@Param("id") id: string) {
    return this.imports.getImport(id);
  }

  @Get("imports/:id/rows")
  @RequirePermissions(["imports:manage", "sources:view_health", "moderation:review"], { any: true })
  rows(
    @Param("id") id: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.imports.listRows(id, {
      status,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("review-queue")
  @RequirePermissions(["moderation:review", "moderation:approve", "imports:manage"], { any: true })
  queue(
    @Query("status") status?: string,
    @Query("entityType") entityType?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.review.listQueue({
      status,
      entityType,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("review-queue/:id")
  @RequirePermissions(["moderation:review", "moderation:approve", "imports:manage"], { any: true })
  queueItem(@Param("id") id: string) {
    return this.review.getItem(id);
  }

  @Post("review-queue/:id/approve")
  @RequirePermissions(["moderation:approve"])
  @ScopedResource()
  approve(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(reviewDecisionSchema)) body: ReviewDecisionBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.review.approve(user, id, body.reason, meta(request));
  }

  @Post("review-queue/:id/reject")
  @RequirePermissions(["moderation:approve"])
  @ScopedResource()
  reject(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(reviewDecisionSchema)) body: ReviewDecisionBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.review.reject(user, id, body.reason, meta(request));
  }
}

/**
 * Public budget line detail for records that entered through ingestion,
 * kept linkable with source document attribution right after review
 * approval. The public contracts catalogue moved to the Stage 6
 * explorer module (GET /contracts and /contracts/:slug, which also
 * resolves id and OCID), so this controller no longer duplicates it.
 */
@Controller()
export class IngestionPublicController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("budget-lines/:id")
  @Public()
  async budgetLineById(@Param("id") id: string) {
    const publicStatuses = ["OFFICIALLY_PUBLISHED", "INDEPENDENTLY_VERIFIED"] as const;
    const line = await this.prisma.budgetLine.findFirst({
      where: { id, verificationStatus: { in: [...publicStatuses] } },
      include: {
        institution: { select: { id: true, name: true, slug: true, code: true, tier: true } },
        state: { select: { name: true, slug: true, code: true } },
        lga: { select: { name: true, slug: true, sourceCode: true } },
        ward: { select: { name: true, slug: true } },
        budget: true,
        releases: {
          where: { verificationStatus: { in: [...publicStatuses] } },
          orderBy: { releaseDate: "asc" },
        },
        expenditures: {
          where: { verificationStatus: { in: [...publicStatuses] } },
          orderBy: { periodStart: "asc" },
        },
        contracts: {
          where: { verificationStatus: { in: [...publicStatuses] } },
          select: {
            id: true,
            slug: true,
            title: true,
            awardValue: true,
            currency: true,
            awardDate: true,
          },
          orderBy: { awardDate: "desc" },
        },
        projects: {
          where: { verificationStatus: { in: [...publicStatuses] } },
          select: { slug: true, title: true, status: true },
        },
        primarySourceRecord: {
          include: { sourceSnapshot: true, dataSource: true },
        },
      },
    });
    if (!line) throw new NotFoundException("budget line not found");
    const snapshot = line.primarySourceRecord?.sourceSnapshot ?? null;
    const expenditureByKind = (kind: "CAPITAL" | "RECURRENT" | "UNCLASSIFIED") =>
      sumDecimalStrings(
        line.expenditures
          .filter((e) =>
            kind === "UNCLASSIFIED" ? e.kind === null : e.kind === kind,
          )
          .map((e) => e.amount.toString()),
      );
    return {
      id: line.id,
      href: `/budgets/${line.id}`,
      budgetCode: line.budgetCode,
      description: line.description,
      category: line.category,
      categoryLabel: budgetCategoryLabel(line.category),
      economicClassification: line.economicClassification,
      projectCode: line.projectCode,
      projectDescription: line.projectDescription,
      fundingSource: line.fundingSource,
      fiscalYear: line.budget.fiscalYear,
      tier: line.budget.tier,
      budget: {
        id: line.budget.id,
        title: line.budget.title,
        status: line.budget.status,
        fiscalYear: line.budget.fiscalYear,
        tier: line.budget.tier,
      },
      institution: line.institution,
      state: line.state,
      lga: line.lga,
      ward: line.ward,
      locationLabel:
        [line.ward?.name, line.lga?.name, line.state?.name].filter(Boolean).join(", ") || null,
      proposedAmount: line.proposedAmount?.toString() ?? null,
      approvedAmount: line.approvedAmount?.toString() ?? null,
      revisedAmount: line.revisedAmount?.toString() ?? null,
      releasedAmount: sumDecimalStrings(line.releases.map((r) => r.amount.toString())),
      expenditureAmount: sumDecimalStrings(line.expenditures.map((e) => e.amount.toString())),
      expenditureBreakdown: {
        capitalAmount: expenditureByKind("CAPITAL"),
        recurrentAmount: expenditureByKind("RECURRENT"),
        unclassifiedAmount: expenditureByKind("UNCLASSIFIED"),
        capitalRecordCount: line.expenditures.filter((e) => e.kind === "CAPITAL").length,
        recurrentRecordCount: line.expenditures.filter((e) => e.kind === "RECURRENT").length,
        unclassifiedRecordCount: line.expenditures.filter((e) => e.kind === null).length,
        note: "Expenditure split by the kind recorded in the source. Amounts without a published kind stay unclassified and are never assigned to capital or recurrent.",
      },
      releases: line.releases.map((r) => ({
        amount: r.amount.toString(),
        currency: r.currency,
        releaseDate: r.releaseDate?.toISOString() ?? null,
        periodStart: r.periodStart?.toISOString() ?? null,
        periodEnd: r.periodEnd?.toISOString() ?? null,
        verificationStatus: r.verificationStatus,
      })),
      expenditures: line.expenditures.map((e) => ({
        amount: e.amount.toString(),
        currency: e.currency,
        kind: e.kind,
        periodStart: e.periodStart?.toISOString() ?? null,
        periodEnd: e.periodEnd?.toISOString() ?? null,
        verificationStatus: e.verificationStatus,
      })),
      contracts: line.contracts.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        awardValue: c.awardValue?.toString() ?? null,
        currency: c.currency,
        awardDate: c.awardDate?.toISOString() ?? null,
        href: `/contracts/${c.slug}`,
        note: "Contract award value is a separate money stage from this budget line amount.",
      })),
      projects: line.projects.map((p) => ({
        slug: p.slug,
        title: p.title,
        status: p.status,
        href: `/projects/${p.slug}`,
      })),
      currency: line.currency,
      verificationStatus: line.verificationStatus,
      stages: getBudgetLineStageFigures({
        proposedAmount: line.proposedAmount?.toString() ?? null,
        approvedAmount: line.approvedAmount?.toString() ?? null,
        revisedAmount: line.revisedAmount?.toString() ?? null,
        currency: line.currency,
        fiscalYear: line.budget.fiscalYear,
        releases: line.releases.map((release) => ({
          amount: release.amount.toString(),
          periodStart: release.periodStart,
          periodEnd: release.periodEnd,
        })),
        expenditures: line.expenditures.map((expenditure) => ({
          amount: expenditure.amount.toString(),
          periodStart: expenditure.periodStart,
          periodEnd: expenditure.periodEnd,
        })),
      }),
      sourceDocument: snapshot
        ? {
            name: snapshot.documentName,
            storageKey: snapshot.storageKey,
            sourceUrl: snapshot.sourceUrl,
            publisherName: snapshot.publishingInstitutionName,
            publicationDate: snapshot.publicationDate?.toISOString() ?? null,
            reportingPeriod: {
              start: snapshot.reportingPeriodStart?.toISOString() ?? null,
              end: snapshot.reportingPeriodEnd?.toISOString() ?? null,
            },
            extractionMethod: snapshot.extractionMethod,
            importedAt: snapshot.importedAt.toISOString(),
          }
        : null,
      source: line.primarySourceRecord?.dataSource
        ? { name: line.primarySourceRecord.dataSource.name, slug: line.primarySourceRecord.dataSource.slug }
        : null,
      updatedAt: line.updatedAt.toISOString(),
    };
  }
}
