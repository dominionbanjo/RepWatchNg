import { Body, Controller, Get, NotFoundException, Param, Post, Query, Req } from "@nestjs/common";
import {
  createImportSchema,
  reviewDecisionSchema,
  type CreateImportBody,
  type ReviewDecisionBody,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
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
    const line = await this.prisma.budgetLine.findUnique({
      where: { id },
      include: {
        institution: { select: { id: true, name: true, slug: true, code: true } },
        budget: true,
        releases: true,
        expenditures: true,
        primarySourceRecord: {
          include: { sourceSnapshot: true, dataSource: true },
        },
      },
    });
    if (!line) throw new NotFoundException("budget line not found");
    const snapshot = line.primarySourceRecord?.sourceSnapshot ?? null;
    return {
      id: line.id,
      budgetCode: line.budgetCode,
      description: line.description,
      category: line.category,
      economicClassification: line.economicClassification,
      fundingSource: line.fundingSource,
      fiscalYear: line.budget.fiscalYear,
      institution: line.institution,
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
