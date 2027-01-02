import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  addTenureSchema,
  closeVerificationRequestSchema,
  createCategorySchema,
  createContractSchema,
  createDataSourceSchema,
  createImportSchema,
  evidenceSignedUrlSchema,
  createInstitutionSchema,
  createOfficialSchema,
  createProjectSchema,
  createPublishedReportSchema,
  createVerificationRequestSchema,
  publishReportSchema,
  updateContractSchema,
  updateDataSourceSchema,
  QUEUE_TABS,
  type AddTenureBody,
  type CloseVerificationRequestBody,
  type CreateCategoryBody,
  type CreateContractBody,
  type CreateDataSourceBody,
  type CreateImportBody,
  type CreateInstitutionBody,
  type CreateOfficialBody,
  type CreateProjectBody,
  type CreatePublishedReportBody,
  type CreateVerificationRequestBody,
  type EvidenceSignedUrlBody,
  type PublishReportBody,
  type UpdateContractBody,
  type UpdateDataSourceBody,
} from "@repwatch/shared";
import { UploadedFiles, UseInterceptors } from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import { UPLOAD_LIMITS } from "@repwatch/shared";
import { AuditService } from "../identity/audit.service";
import { CurrentUser, Public, RequirePermissions } from "../identity/decorators";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import { connectorByKey } from "../ingestion/registry";
import type { UploadedFileLike } from "../public-submissions/public-submissions.service";
import { AdminDashboardService } from "./admin-dashboard.service";
import { AdminEvidenceService } from "./admin-evidence.service";
import { AdminRecordsService } from "./admin-records.service";

interface HttpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

function metaOf(request: HttpRequestLike): RequestMeta {
  // Client IP comes from Express request.ip, which honours the proxy
  // hop count configured at boot (TRUST_PROXY_HOPS). Reading
  // X-Forwarded-For directly here would let any caller spoof their IP
  // in audit rows and rate-limit buckets when no proxy is configured.
  return { ipAddress: request.ip };
}

const RECORDS_ANY = ["records:manage_data", "records:manage_platform"] as const;
const DASHBOARD_ANY = [
  "moderation:review",
  "moderation:approve",
  "imports:manage",
  "sources:view_health",
  "records:manage_data",
  "records:manage_platform",
] as const;

/**
 * Stage 10 admin endpoints (blueprint 05 admin modules, 09 section 3).
 *
 * Manual record entry lives under /admin/records and /admin/sources,
 * categories, verification requests and published reports have their
 * own catalogue routes, and the moderator dashboard aggregates the
 * Stage 9 submission queue plus the Stage 4 import review queue
 * without replacing either decision path. Every mutating route
 * declares its matrix permission here and re-checks scope inside the
 * service; every mutation writes an audit row with reason and IP.
 */
@Controller("admin")
export class AdminController {
  constructor(
    private readonly records: AdminRecordsService,
    private readonly dashboard: AdminDashboardService,
    private readonly audit: AuditService,
    private readonly evidence: AdminEvidenceService,
  ) {}

  // ------------------------------------------------------------ form options

  @Get("forms/options")
  @RequirePermissions([...RECORDS_ANY], { any: true })
  options(@CurrentUser() user: AuthPrincipal) {
    return this.records.listOptions(user);
  }

  @Get("forms/lgas")
  @RequirePermissions([...RECORDS_ANY], { any: true })
  lgas(@CurrentUser() user: AuthPrincipal, @Query("stateId") stateId: string) {
    return this.records.listLgas(user, stateId);
  }

  // ------------------------------------------------------------ evidence files

  @Post("evidence")
  @HttpCode(201)
  @RequirePermissions(["records:manage_data", "records:manage_platform", "moderation:review"], { any: true })
  @UseInterceptors(
    FilesInterceptor("files", UPLOAD_LIMITS.maxFilesPerSubmission, {
      limits: { fileSize: UPLOAD_LIMITS.videoMaxBytes + 10 * 1024 * 1024, files: UPLOAD_LIMITS.maxFilesPerSubmission },
    }),
  )
  uploadEvidence(
    @CurrentUser() user: AuthPrincipal,
    @Req() request: HttpRequestLike,
    @UploadedFiles() files: unknown,
  ) {
    const list = (Array.isArray(files) ? files : files ? [files] : []).filter(
      (file): file is UploadedFileLike =>
        typeof file === "object" && file !== null && "buffer" in file && "originalname" in file,
    );
    return this.evidence.uploadEvidence(user, list, metaOf(request));
  }

  /**
   * Stage 13: mint a short-lived signed URL for private evidence.
   * Same permission set as upload; every mint is audited in the service.
   */
  @Post("evidence/signed-url")
  @RequirePermissions(["records:manage_data", "records:manage_platform", "moderation:review"], { any: true })
  signedEvidenceUrl(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(evidenceSignedUrlSchema)) body: EvidenceSignedUrlBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.evidence.createSignedUrl(user, body, metaOf(request));
  }

  // --------------------------------------------------------------- dashboard

  @Get("dashboard")
  @RequirePermissions([...DASHBOARD_ANY], { any: true })
  dashboardSummary(@CurrentUser() user: AuthPrincipal) {
    return this.dashboard.getDashboard(user);
  }

  @Get("dashboard/queue")
  @RequirePermissions([...DASHBOARD_ANY], { any: true })
  dashboardQueue(
    @CurrentUser() user: AuthPrincipal,
    @Query("tab") tab: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const safeTab = (QUEUE_TABS as readonly string[]).includes(tab) ? tab : "PROJECT_REPORTS";
    return this.dashboard.getQueue(user, safeTab, limit ? Number(limit) : undefined, offset ? Number(offset) : undefined);
  }

  @Get("dashboard/import-reviews/:id")
  @RequirePermissions([...DASHBOARD_ANY], { any: true })
  dashboardImportItem(@CurrentUser() user: AuthPrincipal, @Param("id") id: string) {
    return this.dashboard.getImportItemForReview(user, id);
  }

  // ------------------------------------------------------------ record entry

  @Post("records/institutions")
  @HttpCode(201)
  @RequirePermissions([...RECORDS_ANY], { any: true })
  createInstitution(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createInstitutionSchema)) body: CreateInstitutionBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createInstitution(user, body, metaOf(request));
  }

  @Post("records/officials")
  @HttpCode(201)
  @RequirePermissions(["records:manage_platform"])
  createOfficial(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createOfficialSchema)) body: CreateOfficialBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createOfficial(user, body, metaOf(request));
  }

  @Post("records/officials/:id/tenures")
  @HttpCode(201)
  @RequirePermissions(["records:manage_platform"])
  addTenure(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(addTenureSchema)) body: AddTenureBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.addTenure(user, id, body, metaOf(request));
  }

  @Post("records/contracts")
  @HttpCode(201)
  @RequirePermissions(["records:manage_data"])
  createContract(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createContractSchema)) body: CreateContractBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createContract(user, body, metaOf(request));
  }

  @Patch("records/contracts/:id")
  @RequirePermissions(["records:manage_data"])
  updateContract(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(updateContractSchema)) body: UpdateContractBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.updateContract(user, id, body, metaOf(request));
  }

  @Post("records/projects")
  @HttpCode(201)
  @RequirePermissions([...RECORDS_ANY], { any: true })
  createProject(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createProjectSchema)) body: CreateProjectBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createProject(user, body, metaOf(request));
  }

  // -------------------------------------------------------------- data sources

  @Get("sources")
  @RequirePermissions(["sources:view_health", "sources:configure"], { any: true })
  listSources(@CurrentUser() user: AuthPrincipal) {
    return this.records.listDataSources(user);
  }

  @Post("sources")
  @HttpCode(201)
  @RequirePermissions(["sources:configure"])
  createSource(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createDataSourceSchema)) body: CreateDataSourceBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createDataSource(user, body, metaOf(request));
  }

  @Patch("sources/:id")
  @RequirePermissions(["sources:configure"])
  updateSource(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(updateDataSourceSchema)) body: UpdateDataSourceBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.updateDataSource(user, id, body, metaOf(request));
  }

  // ------------------------------------------------- import dry run (8.1 flag)

  /**
   * Dry run: fetch, normalise and validate through the registered
   * connector, then report counts and errors. Nothing is stored, no
   * job is enqueued and no review item is created. The run itself is
   * audited against the connector key (resource id is the key).
   */
  @Post("imports/dry-run")
  @RequirePermissions(["imports:run"])
  async dryRunImport(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createImportSchema)) body: CreateImportBody,
    @Req() request: HttpRequestLike,
  ) {
    const meta = metaOf(request);
    const connector = connectorByKey(body.connectorKey);
    const content = body.contentBase64 ? new Uint8Array(Buffer.from(body.contentBase64, "base64")) : null;
    const rawRecords = await connector.fetch({
      sourceUrl: body.sourceUrl ?? null,
      content,
      payload: body.records ?? null,
    });
    const provenance = {
      sourceUrl: body.sourceUrl ?? null,
      sourceDocumentName: body.documentTitle ?? null,
      storageKey: null,
      publisherName: connector.sourceName,
      publicationDate: body.publicationDate ?? null,
      reportingPeriodStart: body.reportingPeriodStart ?? null,
      reportingPeriodEnd: body.reportingPeriodEnd ?? null,
      extractionMethod: connector.extractionMethod,
      originalSourceIdentifier: null,
    };
    let valid = 0;
    let failed = 0;
    const errors: string[] = [];
    const warnings: string[] = [];
    for (let index = 0; index < rawRecords.length; index += 1) {
      const normalised = await connector.normalize(rawRecords[index], {
        rowNumber: index + 1,
        provenanceBase: provenance,
      });
      for (const record of normalised) {
        const verdict = await connector.validate(record);
        if (verdict.valid) {
          valid += 1;
        } else {
          failed += 1;
          errors.push(...verdict.errors.map((error) => `row ${index + 1}: ${error}`));
        }
        warnings.push(...verdict.warnings.map((warning) => `row ${index + 1}: ${warning}`));
      }
      if (normalised.length === 0) {
        failed += 1;
        errors.push(`row ${index + 1}: connector produced no normalised record`);
      }
    }
    await this.audit.record({
      actorId: user.id,
      action: "import.dry_run",
      resourceType: "ConnectorDryRun",
      resourceId: body.connectorKey,
      newValue: { fetched: rawRecords.length, valid, failed, stored: false },
      reason: "import dry run: validate and report without writing",
      ipAddress: meta.ipAddress,
    });
    return {
      dryRun: true,
      stored: false,
      connectorKey: body.connectorKey,
      fetched: rawRecords.length,
      valid,
      failed,
      errors: errors.slice(0, 50),
      warnings: warnings.slice(0, 50),
      note: "Dry run only: nothing was stored and no import job was enqueued. Fix the errors above, then run the real import.",
    };
  }

  // ------------------------------------------- categories, verification, reports

  @Get("categories")
  @RequirePermissions([...RECORDS_ANY, "content:publish"], { any: true })
  listCategories(@CurrentUser() user: AuthPrincipal, @Query("family") family?: string) {
    return this.records.listCategories(user, family);
  }

  @Post("categories")
  @HttpCode(201)
  @RequirePermissions(["records:manage_platform", "settings:manage"], { any: true })
  createCategory(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createCategorySchema)) body: CreateCategoryBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createCategory(user, body, metaOf(request));
  }

  @Get("verification-requests")
  @RequirePermissions(["moderation:review", "moderation:assign"], { any: true })
  listVerificationRequests(@CurrentUser() user: AuthPrincipal, @Query("status") status?: string) {
    return this.records.listVerificationRequests(user, status);
  }

  @Post("verification-requests")
  @HttpCode(201)
  @RequirePermissions(["moderation:assign"])
  createVerificationRequest(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createVerificationRequestSchema)) body: CreateVerificationRequestBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createVerificationRequest(user, body, metaOf(request));
  }

  @Post("verification-requests/:id/close")
  @RequirePermissions(["moderation:assign"])
  closeVerificationRequest(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(closeVerificationRequestSchema)) body: CloseVerificationRequestBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.closeVerificationRequest(user, id, body, metaOf(request));
  }

  @Get("published-reports")
  @RequirePermissions(["content:publish"])
  listPublishedReports(@CurrentUser() user: AuthPrincipal) {
    return this.records.listPublishedReports(user);
  }

  @Post("published-reports")
  @HttpCode(201)
  @RequirePermissions(["content:publish"])
  createPublishedReport(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createPublishedReportSchema)) body: CreatePublishedReportBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.createPublishedReport(user, body, metaOf(request));
  }

  @Post("published-reports/:id/publish")
  @RequirePermissions(["content:publish"])
  publishReport(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(publishReportSchema)) body: PublishReportBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.records.publishReport(user, id, body, metaOf(request));
  }

  // ------------------------------------------------------------ audit timeline

  /**
   * Full change timeline for one record. Read-only: there is no edit
   * or delete route for audit rows anywhere in the API.
   */
  @Get("records/:resourceType/:resourceId/timeline")
  @RequirePermissions(["audit:view", "audit:view_own"], { any: true })
  recordTimeline(
    @CurrentUser() user: AuthPrincipal,
    @Param("resourceType") resourceType: string,
    @Param("resourceId") resourceId: string,
  ) {
    return this.audit.timelineForRecord(user, resourceType, resourceId);
  }
}

/** Public published reports and public record timelines (no account). */
@Controller()
export class AdminPublicController {
  constructor(
    private readonly records: AdminRecordsService,
    private readonly audit: AuditService,
  ) {}

  @Get("published-reports")
  @Public()
  listPublicReports() {
    return this.records.listPublicReports();
  }

  @Get("published-reports/:slug")
  @Public()
  getPublicReport(@Param("slug") slug: string) {
    return this.records.getPublicReport(slug);
  }

  @Get("public/records/:recordType/:id/timeline")
  @Public()
  publicTimeline(@Param("recordType") recordType: string, @Param("id") id: string) {
    return this.audit.publicTimelineForRecord(recordType, id);
  }
}
