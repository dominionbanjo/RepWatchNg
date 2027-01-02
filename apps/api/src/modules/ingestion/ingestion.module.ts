import { Module } from "@nestjs/common";
import { PrismaModule } from "../../infrastructure/prisma.module";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import { IngestionAdminController, IngestionPublicController } from "./controllers";
import { PublicDirectoryController } from "./public-directory.controller";
import { ImportService } from "./import.service";
import { ReviewService } from "./review.service";
import { BullMqIngestionQueue, INGESTION_QUEUE } from "./queue";
import { RAW_STORAGE, S3RawStorage } from "./storage";
import { SearchIndexModule } from "../public-api/search-index.module";

/**
 * Ingestion engine and federal imports (Stage 4).
 *
 * Owns ImportJob staging rows and the review queue. The API enqueues
 * BullMQ jobs and reads status; the worker entrypoint runs the stages
 * through the same services. Publication into tenders, contracts,
 * budgets and budget lines happens only through ReviewService.approve.
 */
@Module({
  imports: [PrismaModule, SearchIndexModule],
  controllers: [IngestionAdminController, IngestionPublicController, PublicDirectoryController],
  providers: [
    ImportService,
    ReviewService,
    AuditService,
    AuthorizationService,
    { provide: RAW_STORAGE, useClass: S3RawStorage },
    { provide: INGESTION_QUEUE, useClass: BullMqIngestionQueue },
  ],
  exports: [ImportService, ReviewService],
})
export class IngestionModule {}
