-- Stage 4 ingestion staging: import rows and the moderator review queue.
-- Generated DDL from apps/api/prisma/schema.prisma plus the unique
-- natural key indexes the duplicate detection queries rely on.

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('RECEIVED', 'PENDING_REVIEW', 'FAILED', 'DUPLICATE_IN_BATCH', 'SKIPPED_DUPLICATE', 'CONFLICT', 'PUBLISHED', 'APPROVED_STAGED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "import_rows" (
    "id" TEXT NOT NULL,
    "import_job_id" TEXT NOT NULL,
    "data_source_id" TEXT NOT NULL,
    "source_record_id" TEXT,
    "row_number" INTEGER NOT NULL,
    "source_identifier" TEXT,
    "natural_key" TEXT,
    "entity_type" TEXT NOT NULL,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'RECEIVED',
    "raw_payload" JSONB NOT NULL,
    "normalised_payload" JSONB,
    "content_hash" TEXT NOT NULL,
    "errors" JSONB,
    "warnings" JSONB,
    "duplicate_of" TEXT,
    "normalised_entity_type" TEXT,
    "normalised_entity_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_queue_items" (
    "id" TEXT NOT NULL,
    "import_row_id" TEXT NOT NULL,
    "import_job_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "natural_key" TEXT,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "reason" TEXT NOT NULL,
    "duplicate_of" TEXT,
    "assigned_to_id" TEXT,
    "decided_by_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_queue_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "import_rows_import_job_id_row_number_key" ON "import_rows"("import_job_id", "row_number");

-- CreateIndex
CREATE INDEX "import_rows_import_job_id_status_idx" ON "import_rows"("import_job_id", "status");

-- CreateIndex
CREATE INDEX "import_rows_data_source_id_natural_key_idx" ON "import_rows"("data_source_id", "natural_key");

-- CreateIndex
CREATE INDEX "import_rows_status_created_at_idx" ON "import_rows"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "review_queue_items_import_row_id_key" ON "review_queue_items"("import_row_id");

-- CreateIndex
CREATE INDEX "review_queue_items_status_created_at_idx" ON "review_queue_items"("status", "created_at");

-- CreateIndex
CREATE INDEX "review_queue_items_entity_type_status_idx" ON "review_queue_items"("entity_type", "status");

-- CreateIndex
CREATE INDEX "review_queue_items_import_job_id_idx" ON "review_queue_items"("import_job_id");

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_data_source_id_fkey" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_source_record_id_fkey" FOREIGN KEY ("source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_import_row_id_fkey" FOREIGN KEY ("import_row_id") REFERENCES "import_rows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
