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
import { getBudgetLineStageFigures, getContractStageFigures } from "../finance/money-stages.service";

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
 * Public reads for records that entered through ingestion. The explorer
 * modules own the full public catalogue in a later stage; these two
 * linkable detail endpoints exist so a published federal contract and a
 * federal budget line are independently viewable with their source
 * document attribution right after review approval.
 */
@Controller()
export class IngestionPublicController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("contracts")
  @Public()
  async contracts(@Query("ocid") ocid?: string) {
    const rows = await this.prisma.contract.findMany({
      where: ocid ? { ocid } : {},
      orderBy: { awardDate: "desc" },
      take: 100,
      include: {
        procuringEntity: { select: { id: true, name: true, slug: true } },
        contractor: { select: { id: true, name: true, slug: true } },
        primarySourceRecord: {
          include: { sourceSnapshot: true, dataSource: true },
        },
      },
    });
    return rows.map((contract) => this.serializeContract(contract));
  }

  @Get("contracts/:id")
  @Public()
  async contractById(@Param("id") id: string) {
    const contract = await this.prisma.contract.findFirst({
      where: { OR: [{ id }, { ocid: id }] },
      include: {
        procuringEntity: { select: { id: true, name: true, slug: true } },
        contractor: { select: { id: true, name: true, slug: true } },
        tender: true,
        payments: true,
        primarySourceRecord: {
          include: { sourceSnapshot: true, dataSource: true },
        },
      },
    });
    if (!contract) throw new NotFoundException("contract not found");
    return this.serializeContract(contract);
  }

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

  private serializeContract(contract: {
    id: string;
    title: string;
    ocid: string | null;
    awardValue: { toString(): string } | null;
    currency: string;
    awardDate: Date | null;
    periodStart: Date | null;
    periodEnd: Date | null;
    status: string;
    verificationStatus: string;
    procuringEntity: { id: string; name: string; slug: string };
    contractor: { id: string; name: string; slug: string } | null;
    primarySourceRecord?: { sourceSnapshot: { documentName: string | null; storageKey: string | null; sourceUrl: string | null } | null; dataSource?: { name: string; slug: string } | null } | null;
    payments?: Array<{ amount: { toString(): string }; paymentDate: Date | null; periodStart: Date | null; periodEnd: Date | null }>;
  }) {
    const snapshot = contract.primarySourceRecord?.sourceSnapshot ?? null;
    return {
      id: contract.id,
      title: contract.title,
      ocid: contract.ocid,
      status: contract.status,
      procuringEntity: contract.procuringEntity,
      contractor: contract.contractor,
      verificationStatus: contract.verificationStatus,
      stages: getContractStageFigures({
        awardValue: contract.awardValue?.toString() ?? null,
        currency: contract.currency,
        awardDate: contract.awardDate,
        periodStart: contract.periodStart,
        periodEnd: contract.periodEnd,
        payments: (contract.payments ?? []).map((payment) => ({
          amount: payment.amount.toString(),
          date: payment.paymentDate,
          periodStart: payment.periodStart,
          periodEnd: payment.periodEnd,
        })),
      }),
      sourceDocument: snapshot
        ? { name: snapshot.documentName, storageKey: snapshot.storageKey, sourceUrl: snapshot.sourceUrl }
        : null,
      source: contract.primarySourceRecord?.dataSource ?? null,
    };
  }
}
