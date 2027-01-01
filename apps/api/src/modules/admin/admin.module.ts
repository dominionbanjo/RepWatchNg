import { Module } from "@nestjs/common";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import { AdminController, AdminPublicController } from "./admin.controller";
import {
  EVIDENCE_SCANNER,
  EVIDENCE_STORAGE,
  MagicByteEvidenceScanner,
  S3EvidenceStorage,
} from "../public-submissions/evidence-storage";
import { AdminDashboardService } from "./admin-dashboard.service";
import { AdminEvidenceService } from "./admin-evidence.service";
import { AdminRecordsService } from "./admin-records.service";

/**
 * Stage 10 admin, moderation dashboard and audit timeline surfaces.
 * IdentityModule already provides the global guards plus AuditService
 * and AuthorizationService as exports; this module adds the record
 * entry services and the dashboard aggregation on top. The Stage 9
 * submission decision endpoints and the Stage 4 import review
 * endpoints remain the decision paths and are not duplicated here.
 */
@Module({
  controllers: [AdminController, AdminPublicController],
  providers: [
    AdminRecordsService,
    AdminDashboardService,
    AdminEvidenceService,
    AuditService,
    AuthorizationService,
    MagicByteEvidenceScanner,
    { provide: EVIDENCE_SCANNER, useExisting: MagicByteEvidenceScanner },
    { provide: EVIDENCE_STORAGE, useClass: S3EvidenceStorage },
  ],
  exports: [AdminRecordsService, AdminDashboardService],
})
export class AdminModule {}
