import { Module } from "@nestjs/common";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import {
  EVIDENCE_SCANNER,
  EVIDENCE_STORAGE,
  MagicByteEvidenceScanner,
  S3EvidenceStorage,
} from "./evidence-storage";
import { PublicSubmissionsController } from "./public-submissions.controller";
import { PublicSubmissionsService } from "./public-submissions.service";
import { SearchIndexModule } from "../public-api/search-index.module";

/**
 * Public submissions (Stage 9): guest citizen project reports with
 * evidence uploads, public correction requests, reference based status
 * tracking, the more-evidence flow, and the moderator decision endpoints
 * that publish reports and apply corrections auditablely. The full
 * moderation dashboard arrives with the Stage 10 admin task and consumes
 * these same service methods and queue shapes.
 */
@Module({
  imports: [SearchIndexModule],
  controllers: [PublicSubmissionsController],
  providers: [
    PublicSubmissionsService,
    AuditService,
    AuthorizationService,
    MagicByteEvidenceScanner,
    { provide: EVIDENCE_SCANNER, useExisting: MagicByteEvidenceScanner },
    { provide: EVIDENCE_STORAGE, useClass: S3EvidenceStorage },
  ],
  exports: [PublicSubmissionsService],
})
export class PublicSubmissionsModule {}
