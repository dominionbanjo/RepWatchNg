-- Stage 9 citizen reporting and corrections: public reports, correction
-- requests, private evidence attachments, moderation actions and
-- verification history (blueprint Sections 5.2, 6.3, 6.4, 8.5).
-- Guest submissions stay pending until moderator approval. Approving a
-- correction keeps the previous published value in corrections,
-- verifications and audit_logs; nothing is overwritten silently.

-- CreateEnum
CREATE TYPE "ObservationKind" AS ENUM ('CONSTRUCTION_ONGOING', 'APPEARS_COMPLETED', 'WORK_STOPPED', 'NO_EVIDENCE_AT_LOCATION', 'OTHER');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('PENDING_REVIEW', 'IN_REVIEW', 'APPROVED_AND_PUBLISHED', 'REJECTED', 'MORE_INFO_REQUESTED', 'MARKED_DUPLICATE');

-- CreateEnum
CREATE TYPE "AttachmentScanStatus" AS ENUM ('PENDING', 'CLEAN', 'FLAGGED');

-- CreateEnum
CREATE TYPE "CorrectionRecordType" AS ENUM ('CONTRACT', 'PROJECT', 'BUDGET_LINE', 'OFFICIAL');

-- AlterTable
ALTER TABLE "project_evidence" ADD COLUMN     "public_report_id" TEXT;

-- CreateTable
CREATE TABLE "public_reports" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "project_name" TEXT NOT NULL,
    "project_id" TEXT,
    "state_id" TEXT NOT NULL,
    "lga_id" TEXT NOT NULL,
    "observation_kind" "ObservationKind" NOT NULL,
    "description" TEXT NOT NULL,
    "contact_email" TEXT,
    "submitter_id" TEXT,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "spam_flagged" BOOLEAN NOT NULL DEFAULT false,
    "spam_reasons" JSONB,
    "duplicate_candidate_of_id" TEXT,
    "duplicate_of_id" TEXT,
    "submitter_ip_hash" TEXT,
    "consent_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "escalated" BOOLEAN NOT NULL DEFAULT false,
    "moderation_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_attachments" (
    "id" TEXT NOT NULL,
    "public_report_id" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "kind" "EvidenceType" NOT NULL,
    "scan_status" "AttachmentScanStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corrections" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "record_type" "CorrectionRecordType" NOT NULL,
    "record_id" TEXT NOT NULL,
    "record_reference" TEXT NOT NULL,
    "record_label" TEXT,
    "field_name" TEXT NOT NULL,
    "existing_value" JSONB NOT NULL,
    "suggested_value" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "supporting_source_url" TEXT,
    "contact_email" TEXT,
    "submitter_id" TEXT,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "spam_flagged" BOOLEAN NOT NULL DEFAULT false,
    "spam_reasons" JSONB,
    "duplicate_of_id" TEXT,
    "submitter_ip_hash" TEXT,
    "consent_at" TIMESTAMP(3) NOT NULL,
    "applied_at" TIMESTAMP(3),
    "applied_by_id" TEXT,
    "escalated" BOOLEAN NOT NULL DEFAULT false,
    "moderation_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "correction_attachments" (
    "id" TEXT NOT NULL,
    "correction_id" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "kind" "EvidenceType" NOT NULL,
    "scan_status" "AttachmentScanStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "correction_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moderation_actions" (
    "id" TEXT NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "public_report_id" TEXT,
    "correction_id" TEXT,
    "action" TEXT NOT NULL,
    "actor_id" TEXT,
    "assignee_id" TEXT,
    "reason" TEXT,
    "previous_value" JSONB,
    "new_value" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moderation_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "previous_status" TEXT,
    "new_status" TEXT NOT NULL,
    "actor_id" TEXT,
    "reason" TEXT,
    "source_record_id" TEXT,
    "correction_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "public_reports_reference_key" ON "public_reports"("reference");

-- CreateIndex
CREATE INDEX "public_reports_status_created_at_idx" ON "public_reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "public_reports_state_id_lga_id_idx" ON "public_reports"("state_id", "lga_id");

-- CreateIndex
CREATE INDEX "public_reports_project_id_observation_kind_idx" ON "public_reports"("project_id", "observation_kind");

-- CreateIndex
CREATE UNIQUE INDEX "report_attachments_file_key_key" ON "report_attachments"("file_key");

-- CreateIndex
CREATE INDEX "report_attachments_public_report_id_idx" ON "report_attachments"("public_report_id");

-- CreateIndex
CREATE UNIQUE INDEX "corrections_reference_key" ON "corrections"("reference");

-- CreateIndex
CREATE INDEX "corrections_status_created_at_idx" ON "corrections"("status", "created_at");

-- CreateIndex
CREATE INDEX "corrections_record_type_record_id_idx" ON "corrections"("record_type", "record_id");

-- CreateIndex
CREATE UNIQUE INDEX "correction_attachments_file_key_key" ON "correction_attachments"("file_key");

-- CreateIndex
CREATE INDEX "correction_attachments_correction_id_idx" ON "correction_attachments"("correction_id");

-- CreateIndex
CREATE INDEX "moderation_actions_subject_type_subject_id_created_at_idx" ON "moderation_actions"("subject_type", "subject_id", "created_at");

-- CreateIndex
CREATE INDEX "moderation_actions_assignee_id_idx" ON "moderation_actions"("assignee_id");

-- CreateIndex
CREATE INDEX "verifications_subject_type_subject_id_created_at_idx" ON "verifications"("subject_type", "subject_id", "created_at");

-- AddForeignKey
ALTER TABLE "project_evidence" ADD CONSTRAINT "project_evidence_public_report_id_fkey" FOREIGN KEY ("public_report_id") REFERENCES "public_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_submitter_id_fkey" FOREIGN KEY ("submitter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_duplicate_candidate_of_id_fkey" FOREIGN KEY ("duplicate_candidate_of_id") REFERENCES "public_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_reports" ADD CONSTRAINT "public_reports_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "public_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_attachments" ADD CONSTRAINT "report_attachments_public_report_id_fkey" FOREIGN KEY ("public_report_id") REFERENCES "public_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_submitter_id_fkey" FOREIGN KEY ("submitter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "corrections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrections" ADD CONSTRAINT "corrections_applied_by_id_fkey" FOREIGN KEY ("applied_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "correction_attachments" ADD CONSTRAINT "correction_attachments_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_public_report_id_fkey" FOREIGN KEY ("public_report_id") REFERENCES "public_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moderation_actions" ADD CONSTRAINT "moderation_actions_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_correction_id_fkey" FOREIGN KEY ("correction_id") REFERENCES "corrections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

