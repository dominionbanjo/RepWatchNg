-- Stage 8 people and projects: election events, approved public location
-- associations, publicly documented official activities and legislative
-- records (bills and motions). PublicLocationAssociation has no private
-- kind and no coordinate columns, so private location data cannot be stored.

-- CreateEnum
CREATE TYPE "PublicLocationKind" AS ENUM ('HOMETOWN', 'CONSTITUENCY', 'REPRESENTED_AREA', 'PLACE_OF_WORK', 'OFFICIAL_OFFICE_ADDRESS', 'CONSTITUENCY_OFFICE', 'GOVERNMENT_OFFICE', 'PUBLIC_VENUE');

-- CreateEnum
CREATE TYPE "LegislativeRecordKind" AS ENUM ('BILL', 'MOTION');

-- CreateTable
CREATE TABLE "election_events" (
    "id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "tenure_id" TEXT,
    "election_year" INTEGER NOT NULL,
    "election_type" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "election_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_location_associations" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "kind" "PublicLocationKind" NOT NULL,
    "label" TEXT,
    "public_address" TEXT,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_location_associations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_activities" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "activity_type" TEXT NOT NULL,
    "publicly_announced_date" TIMESTAMP(3) NOT NULL,
    "venue_locality" TEXT,
    "description" TEXT NOT NULL,
    "project_id" TEXT,
    "institution_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT NOT NULL,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "official_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legislative_records" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "kind" "LegislativeRecordKind" NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT,
    "introduced_date" TIMESTAMP(3),
    "tenure_id" TEXT,
    "institution_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT NOT NULL,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legislative_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "election_events_office_id_election_year_idx" ON "election_events"("office_id", "election_year");

-- CreateIndex
CREATE INDEX "election_events_tenure_id_idx" ON "election_events"("tenure_id");

-- CreateIndex
CREATE INDEX "public_location_associations_official_id_kind_idx" ON "public_location_associations"("official_id", "kind");

-- CreateIndex
CREATE INDEX "official_activities_official_id_publicly_announced_date_idx" ON "official_activities"("official_id", "publicly_announced_date");

-- CreateIndex
CREATE INDEX "legislative_records_official_id_kind_idx" ON "legislative_records"("official_id", "kind");

-- AddForeignKey
ALTER TABLE "election_events" ADD CONSTRAINT "election_events_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "election_events" ADD CONSTRAINT "election_events_tenure_id_fkey" FOREIGN KEY ("tenure_id") REFERENCES "office_tenures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "election_events" ADD CONSTRAINT "election_events_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_location_associations" ADD CONSTRAINT "public_location_associations_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_location_associations" ADD CONSTRAINT "public_location_associations_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_location_associations" ADD CONSTRAINT "public_location_associations_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_location_associations" ADD CONSTRAINT "public_location_associations_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_location_associations" ADD CONSTRAINT "public_location_associations_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_activities" ADD CONSTRAINT "official_activities_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_activities" ADD CONSTRAINT "official_activities_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_activities" ADD CONSTRAINT "official_activities_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_activities" ADD CONSTRAINT "official_activities_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legislative_records" ADD CONSTRAINT "legislative_records_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legislative_records" ADD CONSTRAINT "legislative_records_tenure_id_fkey" FOREIGN KEY ("tenure_id") REFERENCES "office_tenures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legislative_records" ADD CONSTRAINT "legislative_records_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legislative_records" ADD CONSTRAINT "legislative_records_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
