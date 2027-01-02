import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { evidenceSignedUrlSchema, validateEvidenceFile, validateEvidenceFileList, type EvidenceSignedUrlBody } from "@repwatch/shared";
import { AuditService } from "../identity/audit.service";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import {
  EVIDENCE_SCANNER,
  EVIDENCE_STORAGE,
  type EvidenceScanner,
  type EvidenceStorage,
} from "../public-submissions/evidence-storage";
import type { UploadedFileLike } from "../public-submissions/public-submissions.service";

/**
 * Admin evidence uploads (Section 8.6 file standards): the same type
 * and size rules, magic-byte scan seam and private storage the citizen
 * forms use. Files are stored flagged or clean and are never given a
 * public URL here; records reference the storage key only after the
 * scan verdict is known, and flagged files must not be attached to a
 * published record as if they were clean evidence.
 */
@Injectable()
export class AdminEvidenceService {
  constructor(
    private readonly audit: AuditService,
    @Inject(EVIDENCE_STORAGE) private readonly storage: EvidenceStorage,
    @Inject(EVIDENCE_SCANNER) private readonly scanner: EvidenceScanner,
  ) {}

  async uploadEvidence(actor: AuthPrincipal, files: UploadedFileLike[], meta: RequestMeta) {
    if (files.length === 0) throw new BadRequestException("attach at least one file");
    const verdict = validateEvidenceFileList(
      files.map((file) => ({ name: file.originalname, mimeType: file.mimetype, sizeBytes: file.size })),
    );
    if (!verdict.ok) throw new BadRequestException(verdict.reason);

    const stored: Array<Record<string, unknown>> = [];
    for (const file of files) {
      const fileVerdict = validateEvidenceFile({
        name: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      });
      if (!fileVerdict.ok || !fileVerdict.kind) throw new BadRequestException(fileVerdict.reason);
      const scanStatus = await this.scanner.scan({ mimeType: file.mimetype, bytes: file.buffer });
      const reference = `admin-${actor.id ?? "staff"}`;
      const { storageKey } = await this.storage.putEvidence({
        reference,
        bytes: file.buffer,
        fileName: file.originalname,
      });
      await this.audit.record({
        actorId: actor.id,
        action: "evidence.upload",
        resourceType: "EvidenceFile",
        resourceId: storageKey,
        newValue: { fileName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, scanStatus },
        reason: "admin evidence upload through a staff form",
        ipAddress: meta.ipAddress,
      });
      stored.push({
        storageKey,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        kind: fileVerdict.kind,
        scanStatus,
      });
    }
    return { files: stored };
  }

  /**
   * Stage 13: mint a short-lived signed URL for one private evidence
   * object. Staff-only by controller permission, audited on every
   * mint, and the URL itself expires (default 5 minutes from
   * EVIDENCE_SIGNED_URL_TTL_SECONDS, hard cap 1 hour). Storage keys are
   * accepted only under the known evidence prefixes so this endpoint
   * cannot be used to sign arbitrary bucket objects.
   */
  async createSignedUrl(actor: AuthPrincipal, body: EvidenceSignedUrlBody, meta: RequestMeta) {
    const parsed = evidenceSignedUrlSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => i.message).join("; "));
    const { storageKey, expiresInSeconds } = parsed.data;
    const allowedPrefixes = ["citizen-submissions/", "admin-evidence/"];
    if (!allowedPrefixes.some((prefix) => storageKey.startsWith(prefix))) {
      throw new BadRequestException("storageKey does not belong to private evidence storage");
    }
    const url = await this.storage.createSignedUrl(storageKey, expiresInSeconds);
    await this.audit.record({
      actorId: actor.id,
      action: "evidence.signed_url_minted",
      resourceType: "EvidenceFile",
      resourceId: storageKey,
      newValue: { expiresInSeconds: expiresInSeconds ?? null },
      reason: "staff evidence review download",
      ipAddress: meta.ipAddress,
    });
    return { signedUrl: url, expiresInSeconds: expiresInSeconds ?? null, storageKey };
  }
}
