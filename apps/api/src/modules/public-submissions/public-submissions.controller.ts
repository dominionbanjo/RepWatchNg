import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import {
  createCorrectionSchema,
  createPublicReportSchema,
  moderationDecisionSchema,
  RECORD_TYPES,
  SUBMISSION_STATUSES,
  UPLOAD_LIMITS,
  type CreateCorrectionBody,
  type CreatePublicReportBody,
  type CorrectionRecordType,
  type ModerationDecisionBody,
} from "@repwatch/shared";
import { CurrentUser, Public, RequirePermissions } from "../identity/decorators";
import type { AuthPrincipal } from "../identity/identity.types";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import {
  PublicSubmissionsService,
  type SubmissionRequestMeta,
  type UploadedFileLike,
} from "./public-submissions.service";

interface HttpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  user?: AuthPrincipal;
}

function metaOf(request: HttpRequestLike): SubmissionRequestMeta {
  const forwarded = request.headers["x-forwarded-for"];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
  return { ipAddress: firstForwarded ?? request.ip ?? null };
}

function filesOf(files: unknown): UploadedFileLike[] {
  if (!files) return [];
  const list = Array.isArray(files) ? files : [files];
  return list.filter(
    (file): file is UploadedFileLike =>
      typeof file === "object" && file !== null && "buffer" in file && "originalname" in file,
  );
}

const uploadInterceptor = () =>
  // The multer cap sits above the largest allowed upload so oversized
  // files reach the shared validator and fail with a clear message.
  FilesInterceptor("files", UPLOAD_LIMITS.maxFilesPerSubmission, {
    limits: { fileSize: UPLOAD_LIMITS.videoMaxBytes + 10 * 1024 * 1024, files: UPLOAD_LIMITS.maxFilesPerSubmission },
  });

/**
 * Stage 9 public submissions (blueprint 05: public-submissions owns
 * POST /reports, POST /corrections and GET /submissions/:reference).
 *
 * Guest endpoints are @Public: the global guards still resolve a visitor
 * principal, and the service enforces consent, validation, rate limiting,
 * spam and duplicate checks before anything is stored. The status
 * endpoint never selects contact email or submitter IP data.
 *
 * Moderator endpoints declare moderation permissions. Approve and reject
 * additionally require moderation:approve inside the service (the guard
 * allows either review or approve to reach the handler so per-action
 * checks can produce the right message), and every decision re-checks
 * geographic scope and the no-self-approval rule against the stored
 * submission, not against request input.
 */
@Controller()
export class PublicSubmissionsController {
  constructor(private readonly submissions: PublicSubmissionsService) {}

  @Post("reports")
  @Public()
  @HttpCode(201)
  @UseInterceptors(uploadInterceptor())
  submitReport(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createPublicReportSchema)) body: CreatePublicReportBody,
    @UploadedFiles() files: unknown,
  ) {
    return this.submissions.submitReport(body, filesOf(files), metaOf(request), user);
  }

  @Post("corrections")
  @Public()
  @HttpCode(201)
  @UseInterceptors(uploadInterceptor())
  submitCorrection(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createCorrectionSchema)) body: CreateCorrectionBody,
    @UploadedFiles() files: unknown,
  ) {
    return this.submissions.submitCorrection(body, filesOf(files), metaOf(request), user);
  }

  @Get("corrections/lookup")
  @Public()
  lookupCorrection(@Query("recordType") recordType?: string, @Query("reference") reference?: string) {
    if (!recordType || !(RECORD_TYPES as readonly string[]).includes(recordType)) {
      throw new BadRequestException(`recordType must be one of ${RECORD_TYPES.join(", ")}`);
    }
    if (!reference || !reference.trim()) {
      throw new BadRequestException("reference is required");
    }
    return this.submissions.lookupCorrection(recordType as CorrectionRecordType, reference.trim());
  }

  @Get("submissions/:reference")
  @Public()
  statusByReference(@Param("reference") reference: string) {
    return this.submissions.getStatusByReference(reference);
  }

  @Post("submissions/:reference/evidence")
  @Public()
  @UseInterceptors(uploadInterceptor())
  addEvidence(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Param("reference") reference: string,
    @UploadedFiles() files: unknown,
  ) {
    return this.submissions.addEvidence(reference, filesOf(files), metaOf(request), user);
  }

  @Get("admin/submissions")
  @RequirePermissions(["moderation:review", "moderation:approve"], { any: true })
  listQueue(
    @CurrentUser() user: AuthPrincipal,
    @Query("kind") kind?: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    if (status && !(SUBMISSION_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException(`status must be one of ${SUBMISSION_STATUSES.join(", ")}`);
    }
    return this.submissions.listQueue(user, {
      kind,
      status,
      limit: limit ? Number.parseInt(limit, 10) : undefined,
      offset: offset ? Number.parseInt(offset, 10) : undefined,
    });
  }

  @Get("admin/submissions/:reference")
  @RequirePermissions(["moderation:review", "moderation:approve"], { any: true })
  adminDetail(@CurrentUser() user: AuthPrincipal, @Param("reference") reference: string) {
    return this.submissions.getAdminDetail(user, reference);
  }

  @Post("admin/submissions/:reference/decide")
  @RequirePermissions(["moderation:review", "moderation:approve"], { any: true })
  decide(
    @Req() request: HttpRequestLike,
    @CurrentUser() user: AuthPrincipal,
    @Param("reference") reference: string,
    @Body(new ZodBodyPipe(moderationDecisionSchema)) body: ModerationDecisionBody,
  ) {
    return this.submissions.decide(user, reference, body, metaOf(request));
  }
}
