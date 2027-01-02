import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { SearchIndexService } from "../public-api/search-index.service";
import type { Prisma } from "@prisma/client";
import {
  assessSpam,
  correctableField,
  makeSubmissionReference,
  normaliseForComparison,
  textSimilarity,
  validateEvidenceFile,
  validateEvidenceFileList,
  SUBMISSION_RATE_LIMIT_PER_HOUR,
  SUBMIT_MORE_EVIDENCE_ACTION,
  SUBMISSION_STATUS_LABELS,
  SUBMISSION_STATUS_MEANINGS,
  OBSERVATION_KIND_LABELS,
  CORRECTABLE_FIELDS,
  type CorrectionRecordType,
  type CreateCorrectionBody,
  type CreatePublicReportBody,
  type EvidenceUploadKind,
  type ModerationDecisionBody,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import type { AuthPrincipal } from "../identity/identity.types";
import {
  EVIDENCE_SCANNER,
  EVIDENCE_STORAGE,
  type EvidenceScanner,
  type EvidenceStorage,
} from "./evidence-storage";
import {
  coerceForDatabase,
  parseSuggestedValue,
  serialiseRecordValue,
  type CorrectionJsonValue,
} from "./public-submissions-shaping";

export interface UploadedFileLike {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface SubmissionRequestMeta {
  ipAddress?: string | null;
}

interface StoredFile {
  fileKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: EvidenceUploadKind;
  scanStatus: "CLEAN" | "FLAGGED";
}

type Row = Record<string, any>;

interface ResolvedRecord {
  id: string;
  label: string;
  referenceValue: string;
  verificationStatus: string;
  primarySourceRecordId: string | null;
  stateId: string | null;
  lgaId: string | null;
  tier: string | null;
  values: Record<string, unknown>;
}

const DUPLICATE_SIMILARITY_THRESHOLD = 0.75;
const DUPLICATE_WINDOW_DAYS = 7;

@Injectable()
export class PublicSubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    @Inject(EVIDENCE_STORAGE) private readonly storage: EvidenceStorage,
    @Inject(EVIDENCE_SCANNER) private readonly scanner: EvidenceScanner,
    @Optional() @Inject(SearchIndexService) private readonly searchIndex?: SearchIndexService,
  ) {}

  // ------------------------------------------------------------------ setup

  private ipHash(ipAddress?: string | null): string | null {
    if (!ipAddress) return null;
    return createHash("sha256").update(ipAddress).digest("hex");
  }

  private async assertNotRateLimited(ipHash: string | null): Promise<void> {
    if (!ipHash) return;
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const [reports, corrections] = await Promise.all([
      this.prisma.publicReport.count({ where: { submitterIpHash: ipHash, createdAt: { gte: since } } }),
      this.prisma.correction.count({ where: { submitterIpHash: ipHash, createdAt: { gte: since } } }),
    ]);
    if (reports + corrections >= SUBMISSION_RATE_LIMIT_PER_HOUR) {
      throw new HttpException(
        `Too many submissions from this connection in the last hour (limit ${SUBMISSION_RATE_LIMIT_PER_HOUR}). Wait a while and try again. Your reference numbers so far still work on the status page.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private validateFiles(files: UploadedFileLike[]): void {
    const verdict = validateEvidenceFileList(
      files.map((file) => ({ name: file.originalname, mimeType: file.mimetype, sizeBytes: file.size })),
    );
    if (!verdict.ok) throw new BadRequestException(verdict.reason);
  }

  private async storeFiles(reference: string, files: UploadedFileLike[]): Promise<StoredFile[]> {
    this.validateFiles(files);
    const stored: StoredFile[] = [];
    for (const file of files) {
      const verdict = validateEvidenceFile({
        name: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      });
      if (!verdict.ok || !verdict.kind) throw new BadRequestException(verdict.reason);
      const scanStatus = await this.scanner.scan({ mimeType: file.mimetype, bytes: file.buffer });
      const { storageKey } = await this.storage.putEvidence({
        reference,
        bytes: file.buffer,
        fileName: file.originalname,
      });
      stored.push({
        fileKey: storageKey,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        kind: verdict.kind,
        scanStatus,
      });
    }
    return stored;
  }

  private async newReference(kind: "REP" | "COR"): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const tail = randomBytes(3).toString("hex").toUpperCase();
      const reference = makeSubmissionReference(kind, new Date(), tail);
      const existing =
        kind === "REP"
          ? await this.prisma.publicReport.findUnique({ where: { reference }, select: { id: true } })
          : await this.prisma.correction.findUnique({ where: { reference }, select: { id: true } });
      if (!existing) return reference;
    }
    throw new ConflictException("could not allocate a reference number, please retry");
  }

  private submitterId(principal: AuthPrincipal): string | null {
    return principal.kind === "user" ? principal.id : null;
  }

  // ------------------------------------------------------------- geo lookup

  private async resolveState(ref: string) {
    const state = await this.prisma.state.findFirst({
      where: { OR: [{ id: ref }, { slug: ref }, { code: ref }] },
      select: { id: true, name: true, slug: true },
    });
    if (!state) throw new BadRequestException(`state "${ref}" does not exist`);
    return state;
  }

  private async resolveLga(ref: string, stateId: string) {
    const lga = await this.prisma.lga.findFirst({
      where: { stateId, OR: [{ id: ref }, { slug: ref }, { sourceCode: ref }] },
      select: { id: true, name: true, slug: true },
    });
    if (!lga) throw new BadRequestException(`LGA "${ref}" does not exist in the selected state`);
    return lga;
  }

  private async findDuplicateCandidate(input: {
    projectId: string | null;
    projectName: string;
    observationKind: string;
    description: string;
    stateId: string;
    lgaId: string;
  }): Promise<string | null> {
    const since = new Date(Date.now() - DUPLICATE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const candidates = await this.prisma.publicReport.findMany({
      where: {
        stateId: input.stateId,
        lgaId: input.lgaId,
        observationKind: input.observationKind as never,
        createdAt: { gte: since },
        status: { not: "REJECTED" },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, projectId: true, projectName: true, description: true },
    });
    let best: { id: string; score: number } | null = null;
    for (const candidate of candidates) {
      const sameProject =
        (input.projectId !== null && candidate.projectId === input.projectId) ||
        normaliseForComparison(candidate.projectName) === normaliseForComparison(input.projectName);
      if (!sameProject) continue;
      const exact = normaliseForComparison(candidate.description) === normaliseForComparison(input.description);
      const score = exact ? 1 : textSimilarity(candidate.description, input.description);
      if (score >= DUPLICATE_SIMILARITY_THRESHOLD && (!best || score > best.score)) {
        best = { id: candidate.id, score };
      }
    }
    return best?.id ?? null;
  }

  // --------------------------------------------------------- report intake

  async submitReport(
    body: CreatePublicReportBody,
    files: UploadedFileLike[],
    meta: SubmissionRequestMeta,
    principal: AuthPrincipal,
  ) {
    this.validateFiles(files);
    const ipHash = this.ipHash(meta.ipAddress);
    await this.assertNotRateLimited(ipHash);

    const state = await this.resolveState(body.stateId);
    const lga = await this.resolveLga(body.lgaId, state.id);

    let projectId: string | null = null;
    if (body.projectSlug) {
      const project = await this.prisma.project.findFirst({
        where: { OR: [{ id: body.projectSlug }, { slug: body.projectSlug }] },
        select: { id: true },
      });
      if (!project) throw new BadRequestException(`project "${body.projectSlug}" does not exist`);
      projectId = project.id;
    }

    const spam = assessSpam({ honeypot: body.website, description: body.description });
    const duplicateCandidateOfId = await this.findDuplicateCandidate({
      projectId,
      projectName: body.projectName,
      observationKind: body.observationKind,
      description: body.description,
      stateId: state.id,
      lgaId: lga.id,
    });

    const reference = await this.newReference("REP");
    const stored = await this.storeFiles(reference, files);
    const report = await this.prisma.publicReport.create({
      data: {
        reference,
        projectName: body.projectName,
        projectId,
        stateId: state.id,
        lgaId: lga.id,
        observationKind: body.observationKind,
        description: body.description,
        contactEmail: body.contactEmail ?? null,
        submitterId: this.submitterId(principal),
        status: "PENDING_REVIEW",
        spamFlagged: spam.flagged,
        spamReasons: spam.flagged ? (spam.reasons as unknown as Prisma.InputJsonValue) : undefined,
        duplicateCandidateOfId,
        submitterIpHash: ipHash,
        consentAt: new Date(),
      },
    });
    for (const file of stored) {
      await this.prisma.reportAttachment.create({
        data: {
          publicReportId: report.id,
          fileKey: file.fileKey,
          fileName: file.fileName,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          kind: file.kind,
          scanStatus: file.scanStatus,
        },
      });
    }

    return {
      reference,
      kind: "REPORT" as const,
      status: report.status,
      statusLabel: SUBMISSION_STATUS_LABELS[report.status],
      statusUrl: `/submission/${reference}`,
      duplicateCandidate: duplicateCandidateOfId !== null,
      spamFlagged: spam.flagged,
      attachmentCount: stored.length,
      message:
        "Report saved as pending. Nothing from it is public until a moderator approves it. Keep this reference number to track the submission.",
    };
  }

  // ------------------------------------------------------- correction intake

  private async resolveRecord(
    client: PrismaService | Prisma.TransactionClient,
    recordType: CorrectionRecordType,
    reference: string,
    byIdOnly = false,
  ): Promise<ResolvedRecord> {
    const db = client as PrismaService;
    if (recordType === "CONTRACT") {
      const row = await db.contract.findFirst({
        where: byIdOnly ? { id: reference } : { OR: [{ id: reference }, { slug: reference }, { ocid: reference }] },
      });
      if (!row) throw new NotFoundException(`contract "${reference}" could not be found`);
      return {
        id: row.id,
        label: row.title,
        referenceValue: row.slug,
        verificationStatus: row.verificationStatus,
        primarySourceRecordId: row.primarySourceRecordId,
        stateId: row.stateId,
        lgaId: row.lgaId,
        tier: null,
        values: {
          awardValue: row.awardValue,
          title: row.title,
          status: row.status,
          awardDate: row.awardDate,
          method: row.method,
          category: row.category,
        },
      };
    }
    if (recordType === "PROJECT") {
      const row = await db.project.findFirst({
        where: byIdOnly ? { id: reference } : { OR: [{ id: reference }, { slug: reference }] },
      });
      if (!row) throw new NotFoundException(`project "${reference}" could not be found`);
      return {
        id: row.id,
        label: row.title,
        referenceValue: row.slug,
        verificationStatus: row.verificationStatus,
        primarySourceRecordId: row.primarySourceRecordId,
        stateId: row.stateId,
        lgaId: row.lgaId,
        tier: row.tier,
        values: {
          title: row.title,
          description: row.description,
          category: row.category,
          status: row.status,
          budgetYear: row.budgetYear,
        },
      };
    }
    if (recordType === "BUDGET_LINE") {
      const row = await db.budgetLine.findFirst({ where: { id: reference } });
      if (!row) throw new NotFoundException(`budget line "${reference}" could not be found`);
      return {
        id: row.id,
        label: row.description,
        referenceValue: row.id,
        verificationStatus: row.verificationStatus,
        primarySourceRecordId: row.primarySourceRecordId,
        stateId: row.stateId,
        lgaId: row.lgaId,
        tier: null,
        values: {
          description: row.description,
          proposedAmount: row.proposedAmount,
          approvedAmount: row.approvedAmount,
          revisedAmount: row.revisedAmount,
        },
      };
    }
    const row = await db.official.findFirst({
      where: byIdOnly ? { id: reference } : { OR: [{ id: reference }, { slug: reference }] },
    });
    if (!row) throw new NotFoundException(`official "${reference}" could not be found`);
    // Footprint from the most recent tenure office (Stage 10): an
    // official correction follows that office's state and LGA, so a
    // regional moderator can work corrections inside their scope.
    let stateId: string | null = null;
    let lgaId: string | null = null;
    let tier: string | null = null;
    try {
      const tenureModel = (db as unknown as Record<string, any>).officeTenure;
      if (tenureModel?.findMany) {
        const tenures = await tenureModel.findMany({
          where: { officialId: row.id },
          orderBy: { startDate: "desc" },
          take: 5,
          select: { officeId: true, startDate: true },
        });
        const officeIds = (tenures ?? []).map((tenure: Row) => tenure.officeId);
        const officeModel = (db as unknown as Record<string, any>).office;
        if (officeIds.length > 0 && officeModel?.findMany) {
          const offices = await officeModel.findMany({
            where: { id: { in: officeIds } },
            select: { id: true, stateId: true, lgaId: true, tier: true },
          });
          const first = (offices ?? []).find((office: Row) => office.id === officeIds[0]) ?? (offices ?? [])[0];
          if (first) {
            stateId = first.stateId ?? null;
            lgaId = first.lgaId ?? null;
            tier = first.tier ?? null;
          }
        }
      }
    } catch {
      stateId = null;
      lgaId = null;
      tier = null;
    }
    return {
      id: row.id,
      label: row.fullName,
      referenceValue: row.slug,
      verificationStatus: row.verificationStatus,
      primarySourceRecordId: row.primarySourceRecordId,
      stateId,
      lgaId,
      tier,
      values: { fullName: row.fullName },
    };
  }

  async lookupCorrection(recordType: CorrectionRecordType, reference: string) {
    const record = await this.resolveRecord(this.prisma, recordType, reference);
    return {
      recordType,
      recordId: record.id,
      recordReference: record.referenceValue,
      recordLabel: record.label,
      verificationStatus: record.verificationStatus,
      fields: CORRECTABLE_FIELDS[recordType].map((field) => ({
        fieldName: field.fieldName,
        label: field.label,
        kind: field.kind,
        hint: field.hint ?? null,
        existingValue: serialiseRecordValue(field, record.values[field.fieldName]),
      })),
    };
  }

  async submitCorrection(
    body: CreateCorrectionBody,
    files: UploadedFileLike[],
    meta: SubmissionRequestMeta,
    principal: AuthPrincipal,
  ) {
    this.validateFiles(files);
    const field = correctableField(body.recordType, body.fieldName);
    if (!field) {
      const allowed = CORRECTABLE_FIELDS[body.recordType].map((entry) => entry.fieldName).join(", ");
      throw new BadRequestException(
        `field "${body.fieldName}" cannot be corrected on a ${body.recordType} record. Correctable fields are: ${allowed}.`,
      );
    }

    let record: ResolvedRecord;
    try {
      record = await this.resolveRecord(this.prisma, body.recordType, body.recordReference);
    } catch (error) {
      if (error instanceof NotFoundException) throw new BadRequestException(error.message);
      throw error;
    }

    const suggestedValue = parseSuggestedValue(field, body.suggestedCorrection);
    const existingValue = serialiseRecordValue(field, record.values[field.fieldName]);
    if (JSON.stringify(existingValue) === JSON.stringify(suggestedValue)) {
      throw new BadRequestException(
        `the suggested correction for ${field.label} is the same as the published value (${existingValue ?? "not published"}). Nothing to correct.`,
      );
    }

    const ipHash = this.ipHash(meta.ipAddress);
    await this.assertNotRateLimited(ipHash);
    const spam = assessSpam({ honeypot: body.website, description: body.explanation });

    const reference = await this.newReference("COR");
    const stored = await this.storeFiles(reference, files);
    const correction = await this.prisma.correction.create({
      data: {
        reference,
        recordType: body.recordType,
        recordId: record.id,
        recordReference: body.recordReference,
        recordLabel: record.label,
        fieldName: field.fieldName,
        existingValue: existingValue as unknown as Prisma.InputJsonValue,
        suggestedValue: suggestedValue as unknown as Prisma.InputJsonValue,
        explanation: body.explanation,
        supportingSourceUrl: body.supportingSourceUrl ?? null,
        contactEmail: body.contactEmail ?? null,
        submitterId: this.submitterId(principal),
        status: "PENDING_REVIEW",
        spamFlagged: spam.flagged,
        spamReasons: spam.flagged ? (spam.reasons as unknown as Prisma.InputJsonValue) : undefined,
        submitterIpHash: ipHash,
        consentAt: new Date(),
      },
    });
    for (const file of stored) {
      await this.prisma.correctionAttachment.create({
        data: {
          correctionId: correction.id,
          fileKey: file.fileKey,
          fileName: file.fileName,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          kind: file.kind,
          scanStatus: file.scanStatus,
        },
      });
    }

    return {
      reference,
      kind: "CORRECTION" as const,
      status: correction.status,
      statusLabel: SUBMISSION_STATUS_LABELS[correction.status],
      statusUrl: `/submission/${reference}`,
      spamFlagged: spam.flagged,
      attachmentCount: stored.length,
      existingValue,
      suggestedValue,
      message:
        "Correction saved as pending. The published record is unchanged until a moderator approves it. Keep this reference number to track the correction.",
    };
  }

  // ------------------------------------------------------------ status view

  private attachmentView(file: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    kind: string;
    scanStatus: string;
    createdAt: Date;
  }) {
    return {
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      kind: file.kind,
      scanStatus: file.scanStatus,
      createdAt: file.createdAt.toISOString(),
    };
  }

  private historyView(actions: Array<{ action: string; reason: string | null; createdAt: Date }>) {
    return actions.map((action) => ({
      action: action.action,
      reason: action.reason,
      createdAt: action.createdAt.toISOString(),
    }));
  }

  async getStatusByReference(reference: string) {
    const report = await this.prisma.publicReport.findUnique({
      where: { reference },
      include: {
        state: { select: { id: true, name: true, slug: true } },
        lga: { select: { id: true, name: true, slug: true } },
        project: { select: { id: true, slug: true, title: true } },
        attachments: { orderBy: { createdAt: "asc" } },
        moderationActions: { orderBy: { createdAt: "asc" }, select: { action: true, reason: true, createdAt: true } },
        duplicateOf: { select: { reference: true } },
        duplicateCandidateOf: { select: { reference: true } },
      },
    });
    if (report) {
      return {
        kind: "REPORT" as const,
        reference: report.reference,
        status: report.status,
        statusLabel: SUBMISSION_STATUS_LABELS[report.status],
        statusMeaning: SUBMISSION_STATUS_MEANINGS[report.status],
        createdAt: report.createdAt.toISOString(),
        updatedAt: report.updatedAt.toISOString(),
        publishedAt: report.publishedAt?.toISOString() ?? null,
        escalated: report.escalated,
        moderationReason:
          report.status === "REJECTED" || report.status === "MORE_INFO_REQUESTED" ? report.moderationReason : null,
        canAddEvidence: report.status === "MORE_INFO_REQUESTED",
        report: {
          projectName: report.projectName,
          project: report.project
            ? { slug: report.project.slug, title: report.project.title, href: `/projects/${report.project.slug}` }
            : null,
          state: report.state,
          lga: report.lga,
          observationKind: report.observationKind,
          observationLabel: OBSERVATION_KIND_LABELS[report.observationKind],
          description: report.description,
        },
        attachments: report.attachments.map((file) => this.attachmentView(file)),
        history: this.historyView(report.moderationActions),
        duplicateOfReference: report.duplicateOf?.reference ?? null,
        duplicateCandidateOfReference: report.duplicateCandidateOf?.reference ?? null,
      };
    }

    const correction = await this.prisma.correction.findUnique({
      where: { reference },
      include: {
        attachments: { orderBy: { createdAt: "asc" } },
        moderationActions: { orderBy: { createdAt: "asc" }, select: { action: true, reason: true, createdAt: true } },
        duplicateOf: { select: { reference: true } },
      },
    });
    if (!correction) throw new NotFoundException(`no submission found for reference "${reference}"`);

    const field = correctableField(correction.recordType, correction.fieldName);
    return {
      kind: "CORRECTION" as const,
      reference: correction.reference,
      status: correction.status,
      statusLabel: SUBMISSION_STATUS_LABELS[correction.status],
      statusMeaning: SUBMISSION_STATUS_MEANINGS[correction.status],
      createdAt: correction.createdAt.toISOString(),
      updatedAt: correction.updatedAt.toISOString(),
      publishedAt: correction.appliedAt?.toISOString() ?? null,
      escalated: correction.escalated,
      moderationReason:
        correction.status === "REJECTED" || correction.status === "MORE_INFO_REQUESTED" ? correction.moderationReason : null,
      canAddEvidence: correction.status === "MORE_INFO_REQUESTED",
      correction: {
        recordType: correction.recordType,
        recordId: correction.recordId,
        recordReference: correction.recordReference,
        recordLabel: correction.recordLabel,
        fieldName: correction.fieldName,
        fieldLabel: field?.label ?? correction.fieldName,
        existingValue: correction.existingValue,
        suggestedValue: correction.suggestedValue,
        explanation: correction.explanation,
        supportingSourceUrl: correction.supportingSourceUrl,
      },
      appliedChange:
        correction.status === "APPROVED_AND_PUBLISHED"
          ? {
              fieldName: correction.fieldName,
              fieldLabel: field?.label ?? correction.fieldName,
              previousValue: correction.existingValue,
              newValue: correction.suggestedValue,
              appliedAt: correction.appliedAt?.toISOString() ?? null,
            }
          : null,
      attachments: correction.attachments.map((file) => this.attachmentView(file)),
      history: this.historyView(correction.moderationActions),
      duplicateOfReference: correction.duplicateOf?.reference ?? null,
      duplicateCandidateOfReference: null,
    };
  }

  async addEvidence(reference: string, files: UploadedFileLike[], meta: SubmissionRequestMeta, principal: AuthPrincipal) {
    this.validateFiles(files);
    if (files.length === 0) throw new BadRequestException("attach at least one file");
    const ipHash = this.ipHash(meta.ipAddress);
    await this.assertNotRateLimited(ipHash);

    const report = await this.prisma.publicReport.findUnique({
      where: { reference },
      include: { attachments: { select: { id: true } } },
    });
    if (report) {
      if (report.status !== "MORE_INFO_REQUESTED") {
        throw new ConflictException(
          `evidence can only be added while the submission status is MORE_INFO_REQUESTED (current status: ${report.status})`,
        );
      }
      if (report.attachments.length + files.length > 10) {
        throw new BadRequestException("a submission may carry at most 10 files in total");
      }
      const stored = await this.storeFiles(reference, files);
      await this.prisma.$transaction(async (tx) => {
        for (const file of stored) {
          await tx.reportAttachment.create({
            data: {
              publicReportId: report.id,
              fileKey: file.fileKey,
              fileName: file.fileName,
              mimeType: file.mimeType,
              sizeBytes: file.sizeBytes,
              kind: file.kind,
              scanStatus: file.scanStatus,
            },
          });
        }
        await tx.publicReport.update({
          where: { id: report.id },
          data: { status: "PENDING_REVIEW", moderationReason: null, escalated: false },
        });
        await tx.moderationAction.create({
          data: {
            subjectType: "PUBLIC_REPORT",
            subjectId: report.id,
            publicReportId: report.id,
            action: SUBMIT_MORE_EVIDENCE_ACTION,
            actorId: this.submitterId(principal),
            previousValue: { status: "MORE_INFO_REQUESTED" } as Prisma.InputJsonValue,
            newValue: { status: "PENDING_REVIEW", filesAdded: stored.length } as Prisma.InputJsonValue,
          },
        });
      });
      return { reference, status: "PENDING_REVIEW", statusLabel: SUBMISSION_STATUS_LABELS.PENDING_REVIEW, filesAdded: stored.length };
    }

    const correction = await this.prisma.correction.findUnique({
      where: { reference },
      include: { attachments: { select: { id: true } } },
    });
    if (!correction) throw new NotFoundException(`no submission found for reference "${reference}"`);
    if (correction.status !== "MORE_INFO_REQUESTED") {
      throw new ConflictException(
        `evidence can only be added while the submission status is MORE_INFO_REQUESTED (current status: ${correction.status})`,
      );
    }
    if (correction.attachments.length + files.length > 10) {
      throw new BadRequestException("a submission may carry at most 10 files in total");
    }
    const stored = await this.storeFiles(reference, files);
    await this.prisma.$transaction(async (tx) => {
      for (const file of stored) {
        await tx.correctionAttachment.create({
          data: {
            correctionId: correction.id,
            fileKey: file.fileKey,
            fileName: file.fileName,
            mimeType: file.mimeType,
            sizeBytes: file.sizeBytes,
            kind: file.kind,
            scanStatus: file.scanStatus,
          },
        });
      }
      await tx.correction.update({
        where: { id: correction.id },
        data: { status: "PENDING_REVIEW", moderationReason: null, escalated: false },
      });
      await tx.moderationAction.create({
        data: {
          subjectType: "CORRECTION",
          subjectId: correction.id,
          correctionId: correction.id,
          action: SUBMIT_MORE_EVIDENCE_ACTION,
          actorId: this.submitterId(principal),
          previousValue: { status: "MORE_INFO_REQUESTED" } as Prisma.InputJsonValue,
          newValue: { status: "PENDING_REVIEW", filesAdded: stored.length } as Prisma.InputJsonValue,
        },
      });
    });
    return { reference, status: "PENDING_REVIEW", statusLabel: SUBMISSION_STATUS_LABELS.PENDING_REVIEW, filesAdded: stored.length };
  }

  // --------------------------------------------------------- moderator queue

  private scopeResourceForReport(report: { stateId: string; lgaId: string }) {
    return { stateId: report.stateId, lgaId: report.lgaId, tier: null };
  }

  private async scopeResourceForCorrection(correction: {
    recordType: CorrectionRecordType;
    recordId: string;
  }) {
    try {
      const record = await this.resolveRecord(this.prisma, correction.recordType, correction.recordId, true);
      return { stateId: record.stateId, lgaId: record.lgaId, tier: record.tier };
    } catch {
      return { stateId: null, lgaId: null, tier: null };
    }
  }

  async listQueue(
    principal: AuthPrincipal,
    query: { kind?: string; status?: string; limit?: number; offset?: number },
  ) {
    this.authorization.assertPermission(principal, "moderation:review");
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 100);
    const offset = Math.max(query.offset ?? 0, 0);
    const statusFilter = query.status
      ? { status: query.status as never }
      : { status: { in: ["PENDING_REVIEW", "IN_REVIEW", "MORE_INFO_REQUESTED"] as never[] } };

    const items: Array<Record<string, unknown>> = [];
    if (!query.kind || query.kind === "ALL" || query.kind === "REPORT") {
      const reports = await this.prisma.publicReport.findMany({
        where: statusFilter,
        orderBy: { createdAt: "asc" },
        take: 200,
        select: {
          id: true, reference: true, projectName: true, projectId: true,
          stateId: true, lgaId: true, observationKind: true, status: true,
          spamFlagged: true, escalated: true, createdAt: true,
          state: { select: { name: true } }, lga: { select: { name: true } },
          _count: { select: { attachments: true } },
        },
      });
      for (const report of reports) {
        if (!this.authorization.canActOn(principal, "moderation:review", this.scopeResourceForReport(report))) continue;
        items.push({
          kind: "REPORT",
          reference: report.reference,
          status: report.status,
          projectName: report.projectName,
          projectId: report.projectId,
          state: report.state.name,
          lga: report.lga.name,
          observationKind: report.observationKind,
          spamFlagged: report.spamFlagged,
          escalated: report.escalated,
          attachmentCount: report._count.attachments,
          createdAt: report.createdAt.toISOString(),
        });
      }
    }
    if (!query.kind || query.kind === "ALL" || query.kind === "CORRECTION") {
      const corrections = await this.prisma.correction.findMany({
        where: statusFilter,
        orderBy: { createdAt: "asc" },
        take: 200,
        select: {
          id: true, reference: true, recordType: true, recordId: true, recordLabel: true,
          fieldName: true, status: true, spamFlagged: true, escalated: true, createdAt: true,
          _count: { select: { attachments: true } },
        },
      });
      for (const correction of corrections) {
        const resource = await this.scopeResourceForCorrection(correction);
        if (!this.authorization.canActOn(principal, "moderation:review", resource)) continue;
        const field = correctableField(correction.recordType, correction.fieldName);
        items.push({
          kind: "CORRECTION",
          reference: correction.reference,
          status: correction.status,
          recordType: correction.recordType,
          recordLabel: correction.recordLabel,
          fieldName: correction.fieldName,
          fieldLabel: field?.label ?? correction.fieldName,
          spamFlagged: correction.spamFlagged,
          escalated: correction.escalated,
          attachmentCount: correction._count.attachments,
          createdAt: correction.createdAt.toISOString(),
        });
      }
    }

    items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return { data: items.slice(offset, offset + limit), meta: { limit, offset, total: items.length } };
  }

  /**
   * Conflict-of-interest facts for the reviewer (Stage 10 dashboard):
   * submitting your own item blocks approval, and a matching submitter
   * name is surfaced as a warning to check before deciding.
   */
  private async conflictContext(principal: AuthPrincipal, submitterId: string | null) {
    const reasons: string[] = [];
    const isOwnSubmission = Boolean(submitterId && principal.id && submitterId === principal.id);
    if (isOwnSubmission) {
      reasons.push(
        "You submitted this item, so you cannot approve it. Another moderator must decide it (researchers and all staff: no self-approval).",
      );
    }
    let submitterName: string | null = null;
    if (submitterId) {
      try {
        const submitter = await this.prisma.user.findUnique({
          where: { id: submitterId },
          select: { name: true },
        });
        submitterName = submitter?.name ?? null;
      } catch {
        submitterName = null;
      }
    }
    if (
      !isOwnSubmission &&
      submitterName &&
      principal.name &&
      submitterName.toLowerCase() === principal.name.toLowerCase()
    ) {
      reasons.push("The submitter name matches your account name. Check for a conflict of interest before deciding.");
    }
    return {
      hasConflict: reasons.length > 0,
      reasons,
      isOwnSubmission,
      canApproveByYou: !isOwnSubmission && this.authorization.hasPermission(principal, "moderation:approve"),
      submitterName,
    };
  }

  async getAdminDetail(principal: AuthPrincipal, reference: string) {
    this.authorization.assertPermission(principal, "moderation:review");
    const report = await this.prisma.publicReport.findUnique({
      where: { reference },
      include: {
        state: { select: { id: true, name: true, slug: true } },
        lga: { select: { id: true, name: true, slug: true } },
        project: { select: { id: true, slug: true, title: true } },
        attachments: { orderBy: { createdAt: "asc" } },
        moderationActions: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { name: true } }, assignee: { select: { name: true } } },
        },
        duplicateOf: { select: { reference: true } },
        duplicateCandidateOf: { select: { reference: true } },
      },
    });
    if (report) {
      this.authorization.assertCanActOn(principal, "moderation:review", this.scopeResourceForReport(report), report.submitterId);
      const publicView = await this.getStatusByReference(reference);
      // Stage 10 review context: the published project record the report
      // talks about (when linked), its source, and conflict facts for
      // the signed-in reviewer. Approving publishes clean evidence on
      // that project as COMMUNITY_REPORTED and never changes its status.
      let publishedProject: Record<string, unknown> | null = null;
      if (report.projectId) {
        try {
          const project = await this.prisma.project.findUnique({
            where: { id: report.projectId },
            select: {
              id: true, slug: true, title: true, status: true, tier: true,
              verificationStatus: true, primarySourceRecordId: true, budgetYear: true,
              stateId: true, lgaId: true, updatedAt: true,
            },
          });
          publishedProject = project
            ? { ...project, updatedAt: project.updatedAt?.toISOString?.() ?? project.updatedAt }
            : null;
        } catch {
          publishedProject = null;
        }
      }
      return {
        ...publicView,
        reviewContext: {
          publishedRecord: publishedProject
            ? { recordType: "PROJECT", ...publishedProject }
            : null,
          publishedRecordNote: publishedProject
            ? "The published project record this observation refers to. Approval publishes only clean evidence files as community reported and does not change the project status."
            : "No linked published project: the report names a project that is not in the catalogue yet.",
          proposedChange: null,
          sources: [
            ...(publishedProject?.primarySourceRecordId
              ? [{ kind: "PROJECT_SOURCE_RECORD", sourceRecordId: publishedProject.primarySourceRecordId }]
              : []),
            ...report.attachments.map((file) => ({
              kind: "EVIDENCE_FILE",
              fileName: file.fileName,
              scanStatus: file.scanStatus,
            })),
          ],
          conflict: await this.conflictContext(principal, report.submitterId),
        },
        admin: {
          contactEmail: report.contactEmail,
          submitterId: report.submitterId,
          spamFlagged: report.spamFlagged,
          spamReasons: report.spamReasons,
          hasSubmitterIpHash: Boolean(report.submitterIpHash),
          moderationActions: report.moderationActions.map((action) => ({
            action: action.action,
            reason: action.reason,
            actorName: action.actor?.name ?? null,
            assigneeName: action.assignee?.name ?? null,
            createdAt: action.createdAt.toISOString(),
          })),
        },
      };
    }

    const correction = await this.prisma.correction.findUnique({
      where: { reference },
      include: {
        attachments: { orderBy: { createdAt: "asc" } },
        moderationActions: {
          orderBy: { createdAt: "asc" },
          include: { actor: { select: { name: true } }, assignee: { select: { name: true } } },
        },
        verificationRows: { orderBy: { createdAt: "asc" } },
        duplicateOf: { select: { reference: true } },
      },
    });
    if (!correction) throw new NotFoundException(`no submission found for reference "${reference}"`);
    const resource = await this.scopeResourceForCorrection(correction);
    this.authorization.assertCanActOn(principal, "moderation:review", resource, correction.submitterId);

    let currentValue: CorrectionJsonValue = null;
    let publishedRecord: Record<string, unknown> | null = null;
    let currentFieldValues: Record<string, CorrectionJsonValue> = {};
    try {
      const record = await this.resolveRecord(this.prisma, correction.recordType, correction.recordId, true);
      const field = correctableField(correction.recordType, correction.fieldName);
      if (field) currentValue = serialiseRecordValue(field, record.values[field.fieldName]);
      for (const candidate of CORRECTABLE_FIELDS[correction.recordType]) {
        currentFieldValues[candidate.fieldName] = serialiseRecordValue(
          candidate,
          record.values[candidate.fieldName],
        );
      }
      publishedRecord = {
        recordType: correction.recordType,
        recordId: record.id,
        label: record.label,
        reference: record.referenceValue,
        verificationStatus: record.verificationStatus,
        primarySourceRecordId: record.primarySourceRecordId,
        stateId: record.stateId,
        lgaId: record.lgaId,
        tier: record.tier,
        correctableFieldValues: currentFieldValues,
      };
    } catch {
      currentValue = null;
    }
    const publicView = await this.getStatusByReference(reference);
    const changedSinceSubmission =
      JSON.stringify(currentValue) !== JSON.stringify(correction.existingValue as CorrectionJsonValue);
    return {
      ...publicView,
      reviewContext: {
        publishedRecord,
        proposedChange: {
          fieldName: correction.fieldName,
          fieldLabel: correctableField(correction.recordType, correction.fieldName)?.label ?? correction.fieldName,
          valueAtSubmission: correction.existingValue,
          currentPublishedValue: currentValue,
          suggestedValue: correction.suggestedValue,
          changedSinceSubmission,
          note: changedSinceSubmission
            ? "The published value changed after this correction was submitted. Approval applies the suggested value over the current published value, and both earlier values stay in the audit log."
            : "The published value is still the value captured at submission.",
        },
        sources: [
          ...(correction.supportingSourceUrl
            ? [{ kind: "SUPPORTING_SOURCE_URL" as const, url: correction.supportingSourceUrl }]
            : []),
          ...(publishedRecord?.primarySourceRecordId
            ? [{ kind: "RECORD_SOURCE_RECORD" as const, sourceRecordId: publishedRecord.primarySourceRecordId as string }]
            : []),
          ...correction.attachments.map((file) => ({
            kind: "EVIDENCE_FILE" as const,
            fileName: file.fileName,
            scanStatus: file.scanStatus,
          })),
        ],
        conflict: await this.conflictContext(principal, correction.submitterId),
      },
      admin: {
        contactEmail: correction.contactEmail,
        submitterId: correction.submitterId,
        spamFlagged: correction.spamFlagged,
        spamReasons: correction.spamReasons,
        hasSubmitterIpHash: Boolean(correction.submitterIpHash),
        currentRecordValue: currentValue,
        moderationActions: correction.moderationActions.map((action) => ({
          action: action.action,
          reason: action.reason,
          actorName: action.actor?.name ?? null,
          assigneeName: action.assignee?.name ?? null,
          createdAt: action.createdAt.toISOString(),
        })),
        verificationRows: correction.verificationRows.map((row) => ({
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          previousStatus: row.previousStatus,
          newStatus: row.newStatus,
          reason: row.reason,
          createdAt: row.createdAt.toISOString(),
        })),
      },
    };
  }

  private async applyCorrectionValue(
    tx: Prisma.TransactionClient,
    recordType: CorrectionRecordType,
    recordId: string,
    fieldName: string,
    value: CorrectionJsonValue,
  ): Promise<ResolvedRecord> {
    const db = tx as unknown as PrismaService;
    const record = await this.resolveRecord(db, recordType, recordId, true);
    const field = correctableField(recordType, fieldName);
    if (!field) throw new BadRequestException(`field "${fieldName}" is not correctable`);
    const data = { [fieldName]: coerceForDatabase(field, value) } as Record<string, unknown>;
    if (recordType === "CONTRACT") await db.contract.update({ where: { id: recordId }, data });
    else if (recordType === "PROJECT") await db.project.update({ where: { id: recordId }, data });
    else if (recordType === "BUDGET_LINE") await db.budgetLine.update({ where: { id: recordId }, data });
    else await db.official.update({ where: { id: recordId }, data });
    return record;
  }

  async decide(
    principal: AuthPrincipal,
    reference: string,
    body: ModerationDecisionBody,
    meta: SubmissionRequestMeta,
  ) {
    const needsApprove = body.action === "APPROVE" || body.action === "REJECT";
    this.authorization.assertPermission(principal, needsApprove ? "moderation:approve" : "moderation:review");

    const report = await this.prisma.publicReport.findUnique({
      where: { reference },
      include: { attachments: true },
    });
    const result = report
      ? await this.decideReport(principal, report, body, meta)
      : await (async () => {
          const correction = await this.prisma.correction.findUnique({
            where: { reference },
            include: { attachments: true },
          });
          if (!correction) throw new NotFoundException(`no submission found for reference "${reference}"`);
          return this.decideCorrection(principal, correction, body, meta);
        })();
    // Stage 11: an approved correction changes a published record, so
    // global search should reflect it without waiting for a rebuild.
    if (body.action === "APPROVE") this.searchIndex?.queueResync("moderation approval");
    return result;
  }

  private assertDecidable(status: string, reference: string): void {
    if (status === "APPROVED_AND_PUBLISHED" || status === "REJECTED" || status === "MARKED_DUPLICATE") {
      throw new ConflictException(`submission ${reference} is already decided with status ${status}`);
    }
  }

  private async decideReport(
    principal: AuthPrincipal,
    report: {
      id: string; reference: string; status: string; projectId: string | null;
      stateId: string; lgaId: string; observationKind: keyof typeof OBSERVATION_KIND_LABELS;
      submitterId: string | null;
      attachments: Array<{ id: string; fileKey: string; fileName: string; kind: string; scanStatus: string }>;
      createdAt: Date;
    },
    body: ModerationDecisionBody,
    meta: SubmissionRequestMeta,
  ) {
    this.assertDecidable(report.status, report.reference);
    const resource = this.scopeResourceForReport(report);
    if (body.action === "APPROVE") {
      this.authorization.assertCanActOn(principal, "moderation:approve", resource, report.submitterId);
    } else {
      this.authorization.assertCanActOn(principal, "moderation:review", resource, report.submitterId);
      if (body.action === "REJECT") {
        // Rejecting your own submission is allowed; approving it is not.
        if (!this.authorization.hasPermission(principal, "moderation:approve")) {
          throw new ForbiddenException("rejecting a submission requires moderation:approve");
        }
      }
    }

    let duplicateOfId: string | null = null;
    if (body.action === "MARK_DUPLICATE") {
      const target = await this.prisma.publicReport.findUnique({
        where: { reference: body.duplicateOfReference },
        select: { id: true },
      });
      if (!target || target.id === report.id) {
        throw new BadRequestException(`duplicate target "${body.duplicateOfReference}" is not an existing report`);
      }
      duplicateOfId = target.id;
    }
    let assigneeId: string | null = null;
    if (body.action === "ASSIGN") {
      const user = await this.prisma.user.findUnique({ where: { id: body.assigneeId }, select: { id: true } });
      if (!user) throw new BadRequestException(`assignee "${body.assigneeId}" is not an existing user`);
      assigneeId = user.id;
    }

    const statusByAction: Record<string, string> = {
      APPROVE: "APPROVED_AND_PUBLISHED",
      REJECT: "REJECTED",
      REQUEST_MORE_INFO: "MORE_INFO_REQUESTED",
      MARK_DUPLICATE: "MARKED_DUPLICATE",
      ESCALATE: "IN_REVIEW",
      ASSIGN: "IN_REVIEW",
    };
    const nextStatus = statusByAction[body.action];
    const previousStatus = report.status;

    const result = await this.prisma.$transaction(async (tx) => {
      let publishedEvidenceCount = 0;
      let flaggedAttachmentCount = 0;
      if (body.action === "APPROVE" && report.projectId) {
        for (const file of report.attachments) {
          if (file.scanStatus !== "CLEAN") {
            flaggedAttachmentCount += 1;
            continue;
          }
          await tx.projectEvidence.create({
            data: {
              projectId: report.projectId,
              evidenceType: file.kind as never,
              title: file.fileName,
              description: `${OBSERVATION_KIND_LABELS[report.observationKind]} reported by a citizen. Reference ${report.reference}.`,
              storageKey: file.fileKey,
              capturedAt: report.createdAt,
              verificationStatus: "COMMUNITY_REPORTED",
              publicReportId: report.id,
            },
          });
          publishedEvidenceCount += 1;
        }
      } else if (body.action === "APPROVE") {
        flaggedAttachmentCount = report.attachments.filter((file) => file.scanStatus !== "CLEAN").length;
      }

      const updated = await tx.publicReport.update({
        where: { id: report.id },
        data: {
          status: nextStatus as never,
          publishedAt: body.action === "APPROVE" ? new Date() : undefined,
          moderationReason: body.action === "APPROVE" ? (body.reason ?? null) : body.reason,
          duplicateOfId: duplicateOfId ?? undefined,
          escalated: body.action === "ESCALATE" ? true : undefined,
        },
      });
      await tx.moderationAction.create({
        data: {
          subjectType: "PUBLIC_REPORT",
          subjectId: report.id,
          publicReportId: report.id,
          action: body.action,
          actorId: principal.id,
          assigneeId,
          reason: body.reason ?? null,
          previousValue: { status: previousStatus } as Prisma.InputJsonValue,
          newValue: {
            status: nextStatus,
            publishedEvidenceCount,
            flaggedAttachmentCount,
          } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          actorId: principal.id,
          action: `public_report.${body.action.toLowerCase()}`,
          resourceType: "PublicReport",
          resourceId: report.id,
          previousValue: { status: previousStatus },
          newValue: { status: nextStatus, publishedEvidenceCount, flaggedAttachmentCount },
          reason: body.reason,
          ipAddress: meta.ipAddress ?? undefined,
        },
        tx,
      );
      return { updated, publishedEvidenceCount, flaggedAttachmentCount };
    });

    return {
      reference: report.reference,
      kind: "REPORT" as const,
      status: result.updated.status,
      statusLabel: SUBMISSION_STATUS_LABELS[result.updated.status],
      publishedEvidenceCount: result.publishedEvidenceCount,
      flaggedAttachmentCount: result.flaggedAttachmentCount,
    };
  }

  private async decideCorrection(
    principal: AuthPrincipal,
    correction: {
      id: string; reference: string; status: string; recordType: CorrectionRecordType;
      recordId: string; fieldName: string; existingValue: unknown; suggestedValue: unknown;
      explanation: string; submitterId: string | null; createdAt: Date;
    },
    body: ModerationDecisionBody,
    meta: SubmissionRequestMeta,
  ) {
    this.assertDecidable(correction.status, correction.reference);
    const resource = await this.scopeResourceForCorrection(correction);
    if (body.action === "APPROVE") {
      this.authorization.assertCanActOn(principal, "moderation:approve", resource, correction.submitterId);
    } else {
      this.authorization.assertCanActOn(principal, "moderation:review", resource, correction.submitterId);
      if (body.action === "REJECT" && !this.authorization.hasPermission(principal, "moderation:approve")) {
        throw new ForbiddenException("rejecting a correction requires moderation:approve");
      }
    }

    let duplicateOfId: string | null = null;
    if (body.action === "MARK_DUPLICATE") {
      const target = await this.prisma.correction.findUnique({
        where: { reference: body.duplicateOfReference },
        select: { id: true },
      });
      if (!target || target.id === correction.id) {
        throw new BadRequestException(`duplicate target "${body.duplicateOfReference}" is not an existing correction`);
      }
      duplicateOfId = target.id;
    }
    let assigneeId: string | null = null;
    if (body.action === "ASSIGN") {
      const user = await this.prisma.user.findUnique({ where: { id: body.assigneeId }, select: { id: true } });
      if (!user) throw new BadRequestException(`assignee "${body.assigneeId}" is not an existing user`);
      assigneeId = user.id;
    }

    const statusByAction: Record<string, string> = {
      APPROVE: "APPROVED_AND_PUBLISHED",
      REJECT: "REJECTED",
      REQUEST_MORE_INFO: "MORE_INFO_REQUESTED",
      MARK_DUPLICATE: "MARKED_DUPLICATE",
      ESCALATE: "IN_REVIEW",
      ASSIGN: "IN_REVIEW",
    };
    const nextStatus = statusByAction[body.action];
    const previousStatus = correction.status;
    const field = correctableField(correction.recordType, correction.fieldName);
    if (!field) throw new BadRequestException(`field "${correction.fieldName}" is not correctable`);

    const result = await this.prisma.$transaction(async (tx) => {
      let currentBefore: CorrectionJsonValue = correction.existingValue as CorrectionJsonValue;
      let appliedRecord: ResolvedRecord | null = null;

      if (body.action === "APPROVE") {
        const current = await this.resolveRecord(tx, correction.recordType, correction.recordId, true);
        currentBefore = serialiseRecordValue(field, current.values[field.fieldName]);
        appliedRecord = await this.applyCorrectionValue(
          tx,
          correction.recordType,
          correction.recordId,
          correction.fieldName,
          correction.suggestedValue as CorrectionJsonValue,
        );
        await tx.verification.create({
          data: {
            subjectType: correction.recordType,
            subjectId: correction.recordId,
            previousStatus: current.verificationStatus,
            newStatus: current.verificationStatus,
            actorId: principal.id,
            reason: `Correction ${correction.reference}: ${correction.explanation}`,
            sourceRecordId: current.primarySourceRecordId,
            correctionId: correction.id,
          },
        });
      }

      const updated = await tx.correction.update({
        where: { id: correction.id },
        data: {
          status: nextStatus as never,
          moderationReason: body.action === "APPROVE" ? (body.reason ?? null) : body.reason,
          duplicateOfId: duplicateOfId ?? undefined,
          escalated: body.action === "ESCALATE" ? true : undefined,
          appliedAt: body.action === "APPROVE" ? new Date() : undefined,
          appliedById: body.action === "APPROVE" ? principal.id : undefined,
        },
      });
      await tx.moderationAction.create({
        data: {
          subjectType: "CORRECTION",
          subjectId: correction.id,
          correctionId: correction.id,
          action: body.action,
          actorId: principal.id,
          assigneeId,
          reason: body.reason ?? null,
          previousValue: {
            status: previousStatus,
            fieldName: correction.fieldName,
            value: currentBefore,
          } as Prisma.InputJsonValue,
          newValue: {
            status: nextStatus,
            fieldName: correction.fieldName,
            value: correction.suggestedValue,
          } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          actorId: principal.id,
          action: `correction.${body.action.toLowerCase()}`,
          resourceType: correction.recordType,
          resourceId: correction.recordId,
          previousValue: {
            fieldName: correction.fieldName,
            value: currentBefore,
            // The value captured when the correction was submitted stays
            // visible even if the record changed again before approval.
            submittedExistingValue: correction.existingValue,
            correctionReference: correction.reference,
          },
          newValue:
            body.action === "APPROVE"
              ? { fieldName: correction.fieldName, value: correction.suggestedValue }
              : { status: nextStatus },
          reason: body.reason ?? correction.explanation,
          ipAddress: meta.ipAddress ?? undefined,
        },
        tx,
      );
      return { updated, currentBefore, appliedRecord };
    });

    return {
      reference: correction.reference,
      kind: "CORRECTION" as const,
      status: result.updated.status,
      statusLabel: SUBMISSION_STATUS_LABELS[result.updated.status],
      applied:
        body.action === "APPROVE"
          ? {
              recordType: correction.recordType,
              recordId: correction.recordId,
              fieldName: correction.fieldName,
              previousValue: result.currentBefore,
              preservedSubmittedValue: correction.existingValue,
              newValue: correction.suggestedValue,
            }
          : null,
    };
  }
}
