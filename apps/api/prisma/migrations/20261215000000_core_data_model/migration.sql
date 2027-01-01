-- Stage 2 core data model: geography, institutions/people/projects, finance/procurement, provenance.
-- Generated table and enum DDL from apps/api/prisma/schema.prisma, plus hand-written
-- PostGIS, constraint and trigger additions appended below the generated DDL.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "GovernmentTier" AS ENUM ('FEDERAL', 'STATE', 'LOCAL');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('OFFICIALLY_PUBLISHED', 'INDEPENDENTLY_VERIFIED', 'COMMUNITY_REPORTED');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('PROPOSED', 'BUDGETED', 'PROCUREMENT', 'AWARDED', 'ONGOING', 'DELAYED', 'COMPLETED', 'ABANDONED', 'UNVERIFIED');

-- CreateEnum
CREATE TYPE "BoundaryKind" AS ENUM ('STATE', 'LGA', 'WARD');

-- CreateEnum
CREATE TYPE "ExpenditureKind" AS ENUM ('CAPITAL', 'RECURRENT');

-- CreateEnum
CREATE TYPE "AttributionRole" AS ENUM ('SPONSOR', 'NOMINATOR', 'BUDGET_OWNER', 'IMPLEMENTING_AGENCY', 'OVERSIGHT');

-- CreateEnum
CREATE TYPE "CommitmentStatus" AS ENUM ('PROMISED', 'IN_PROGRESS', 'FULFILLED', 'UNVERIFIED', 'BROKEN');

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('PHOTO', 'DOCUMENT', 'VIDEO', 'INSPECTION_REPORT', 'PUBLISHED_REPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "ConstituencyKind" AS ENUM ('SENATORIAL_DISTRICT', 'FEDERAL', 'STATE');

-- CreateEnum
CREATE TYPE "OfficeLevel" AS ENUM ('EXECUTIVE', 'LEGISLATURE');

-- CreateEnum
CREATE TYPE "PublicContactType" AS ENUM ('OFFICIAL_PHONE', 'OFFICIAL_EMAIL', 'OFFICE_ADDRESS', 'WEBSITE');

-- CreateTable
CREATE TABLE "countries" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Nigeria',
    "code" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "countries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "states" (
    "id" TEXT NOT NULL,
    "country_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "is_federal_capital" BOOLEAN NOT NULL DEFAULT false,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lgas" (
    "id" TEXT NOT NULL,
    "state_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "source_code" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lgas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wards" (
    "id" TEXT NOT NULL,
    "lga_id" TEXT NOT NULL,
    "state_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "source_code" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boundaries" (
    "id" TEXT NOT NULL,
    "kind" "BoundaryKind" NOT NULL,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "geo" geometry(MultiPolygon,4326),
    "geojson_key" TEXT,
    "licence_note" TEXT,
    "source_record_id" TEXT,
    "loaded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boundaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institution_types" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institutions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "acronym" TEXT,
    "code" TEXT,
    "type_id" TEXT NOT NULL,
    "tier" "GovernmentTier" NOT NULL,
    "parent_id" TEXT,
    "state_id" TEXT,
    "lga_id" TEXT,
    "former_names" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "officials" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "officials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parties" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "abbreviation" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "political_affiliations" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "political_affiliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offices" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "tier" "GovernmentTier" NOT NULL,
    "level" "OfficeLevel" NOT NULL,
    "institution_id" TEXT NOT NULL,
    "constituency_id" TEXT,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_tenures" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "office_id" TEXT NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "office_tenures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "constituencies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "ConstituencyKind" NOT NULL,
    "state_id" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "constituencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_profiles" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "official_website_url" TEXT,
    "verified_socials" JSONB,
    "profession" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biographies" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "biographies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photographs" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "url" TEXT,
    "caption" TEXT,
    "credit" TEXT,
    "taken_at" TIMESTAMP(3),
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "photographs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_career_history" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "institution_id" TEXT,
    "start_date" TIMESTAMP(3),
    "end_date" TIMESTAMP(3),
    "description" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_career_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public_office_contacts" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "contact_type" "PublicContactType" NOT NULL,
    "contact_value" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_office_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budgets" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "tier" "GovernmentTier" NOT NULL,
    "fiscal_year" INTEGER NOT NULL,
    "title" TEXT,
    "status" TEXT,
    "proposed_amount" DECIMAL(20,2),
    "approved_amount" DECIMAL(20,2),
    "revised_amount" DECIMAL(20,2),
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_lines" (
    "id" TEXT NOT NULL,
    "budget_id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "budget_code" TEXT,
    "description" TEXT NOT NULL,
    "category" TEXT,
    "economic_classification" TEXT,
    "project_code" TEXT,
    "project_description" TEXT,
    "funding_source" TEXT,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "proposed_amount" DECIMAL(20,2),
    "approved_amount" DECIMAL(20,2),
    "revised_amount" DECIMAL(20,2),
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budget_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "releases" (
    "id" TEXT NOT NULL,
    "budget_line_id" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "release_date" TIMESTAMP(3),
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenditures" (
    "id" TEXT NOT NULL,
    "budget_line_id" TEXT NOT NULL,
    "kind" "ExpenditureKind",
    "amount" DECIMAL(20,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenditures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocations" (
    "id" TEXT NOT NULL,
    "tier" "GovernmentTier" NOT NULL,
    "state_id" TEXT,
    "lga_id" TEXT,
    "institution_id" TEXT,
    "amount" DECIMAL(20,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenders" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ocid" TEXT,
    "source_identifier" TEXT,
    "procuring_entity_id" TEXT NOT NULL,
    "method" TEXT,
    "category" TEXT,
    "status" TEXT,
    "estimated_value" DECIMAL(20,2),
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "published_date" TIMESTAMP(3),
    "close_date" TIMESTAMP(3),
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contractors" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "registered_name" TEXT,
    "registration_identifier" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contractors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ocid" TEXT,
    "source_identifier" TEXT,
    "tender_id" TEXT,
    "budget_line_id" TEXT,
    "procuring_entity_id" TEXT NOT NULL,
    "contractor_id" TEXT,
    "project_id" TEXT,
    "award_value" DECIMAL(20,2),
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "award_date" TIMESTAMP(3),
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'AWARDED',
    "method" TEXT,
    "category" TEXT,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_amendments" (
    "id" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "value_delta" DECIMAL(20,2) NOT NULL,
    "resulting_value" DECIMAL(20,2),
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "reason" TEXT,
    "amendment_date" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_amendments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "payment_date" TIMESTAMP(3),
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "tier" "GovernmentTier" NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "funding_institution_id" TEXT NOT NULL,
    "implementing_institution_id" TEXT NOT NULL,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "constituency_id" TEXT,
    "budget_line_id" TEXT,
    "budget_year" INTEGER,
    "start_date" TIMESTAMP(3),
    "expected_completion_date" TIMESTAMP(3),
    "actual_completion_date" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_locations" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "state_id" TEXT NOT NULL,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "constituency_id" TEXT,
    "location_label" TEXT NOT NULL,
    "geo" geometry(Point,4326),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_evidence" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "evidence_type" "EvidenceType" NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "storage_key" TEXT NOT NULL,
    "source_url" TEXT,
    "captured_at" TIMESTAMP(3),
    "verification_status" "VerificationStatus" NOT NULL,
    "primary_source_record_id" TEXT,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_attributions" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "role" "AttributionRole" NOT NULL,
    "official_id" TEXT,
    "institution_id" TEXT,
    "office_tenure_id" TEXT,
    "evidence_note" TEXT,
    "primary_source_record_id" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_commitments" (
    "id" TEXT NOT NULL,
    "official_id" TEXT NOT NULL,
    "project_id" TEXT,
    "institution_id" TEXT,
    "commitment_text" TEXT NOT NULL,
    "commitment_date" TIMESTAMP(3),
    "due_date" TIMESTAMP(3),
    "status" "CommitmentStatus" NOT NULL DEFAULT 'PROMISED',
    "primary_source_record_id" TEXT NOT NULL,
    "verification_status" "VerificationStatus" NOT NULL,
    "verified_by_id" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "official_commitments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_sources" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publisher_institution_id" TEXT,
    "publisher_name" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "base_url" TEXT,
    "licence_name" TEXT,
    "licence_url" TEXT,
    "terms_notes" TEXT,
    "update_schedule" TEXT,
    "coverage_notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "data_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" TEXT NOT NULL,
    "data_source_id" TEXT NOT NULL,
    "connector_key" TEXT NOT NULL,
    "extraction_method" TEXT NOT NULL,
    "source_url" TEXT,
    "document_title" TEXT,
    "publication_date" TIMESTAMP(3),
    "reporting_period_start" TIMESTAMP(3),
    "reporting_period_end" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "imported_by_id" TEXT,
    "counts" JSONB,
    "error_summary" TEXT,
    "content_hash" TEXT,
    "transform_version" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_snapshots" (
    "id" TEXT NOT NULL,
    "import_job_id" TEXT,
    "data_source_id" TEXT NOT NULL,
    "source_url" TEXT,
    "document_name" TEXT,
    "storage_key" TEXT,
    "mime_type" TEXT,
    "byte_size" INTEGER,
    "content_hash" TEXT NOT NULL,
    "publishing_institution_id" TEXT,
    "publishing_institution_name" TEXT NOT NULL,
    "publication_date" TIMESTAMP(3),
    "reporting_period_start" TIMESTAMP(3),
    "reporting_period_end" TIMESTAMP(3),
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "extraction_method" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_records" (
    "id" TEXT NOT NULL,
    "source_snapshot_id" TEXT,
    "data_source_id" TEXT NOT NULL,
    "import_job_id" TEXT,
    "original_source_identifier" TEXT,
    "raw_payload" JSONB NOT NULL,
    "raw_row_number" INTEGER,
    "source_path" TEXT,
    "content_hash" TEXT NOT NULL,
    "extraction_method" TEXT NOT NULL,
    "extracted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transformation_history" (
    "id" TEXT NOT NULL,
    "normalised_entity_type" TEXT NOT NULL,
    "normalised_entity_id" TEXT NOT NULL,
    "source_record_id" TEXT,
    "import_job_id" TEXT,
    "event_type" TEXT NOT NULL,
    "field_name" TEXT,
    "previous_value" JSONB,
    "new_value" JSONB,
    "reason" TEXT,
    "actor_type" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_label" TEXT,
    "transform_version" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transformation_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "countries_code_key" ON "countries"("code");

-- CreateIndex
CREATE UNIQUE INDEX "states_slug_key" ON "states"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "states_code_key" ON "states"("code");

-- CreateIndex
CREATE INDEX "states_country_id_idx" ON "states"("country_id");

-- CreateIndex
CREATE INDEX "lgas_state_id_idx" ON "lgas"("state_id");

-- CreateIndex
CREATE UNIQUE INDEX "lgas_state_id_slug_key" ON "lgas"("state_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "lgas_state_id_source_code_key" ON "lgas"("state_id", "source_code");

-- CreateIndex
CREATE INDEX "wards_lga_id_idx" ON "wards"("lga_id");

-- CreateIndex
CREATE INDEX "wards_state_id_idx" ON "wards"("state_id");

-- CreateIndex
CREATE UNIQUE INDEX "wards_lga_id_slug_key" ON "wards"("lga_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "wards_lga_id_source_code_key" ON "wards"("lga_id", "source_code");

-- CreateIndex
CREATE INDEX "boundaries_state_id_idx" ON "boundaries"("state_id");

-- CreateIndex
CREATE INDEX "boundaries_lga_id_idx" ON "boundaries"("lga_id");

-- CreateIndex
CREATE INDEX "boundaries_ward_id_idx" ON "boundaries"("ward_id");

-- CreateIndex
CREATE UNIQUE INDEX "institution_types_code_key" ON "institution_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "institution_types_name_key" ON "institution_types"("name");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_slug_key" ON "institutions"("slug");

-- CreateIndex
CREATE INDEX "institutions_type_id_idx" ON "institutions"("type_id");

-- CreateIndex
CREATE INDEX "institutions_tier_state_id_idx" ON "institutions"("tier", "state_id");

-- CreateIndex
CREATE INDEX "institutions_parent_id_idx" ON "institutions"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "officials_slug_key" ON "officials"("slug");

-- CreateIndex
CREATE INDEX "officials_full_name_idx" ON "officials"("full_name");

-- CreateIndex
CREATE UNIQUE INDEX "parties_name_key" ON "parties"("name");

-- CreateIndex
CREATE UNIQUE INDEX "parties_slug_key" ON "parties"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "parties_abbreviation_key" ON "parties"("abbreviation");

-- CreateIndex
CREATE INDEX "political_affiliations_official_id_start_date_idx" ON "political_affiliations"("official_id", "start_date");

-- CreateIndex
CREATE INDEX "political_affiliations_party_id_idx" ON "political_affiliations"("party_id");

-- CreateIndex
CREATE UNIQUE INDEX "offices_slug_key" ON "offices"("slug");

-- CreateIndex
CREATE INDEX "offices_institution_id_idx" ON "offices"("institution_id");

-- CreateIndex
CREATE INDEX "offices_tier_level_idx" ON "offices"("tier", "level");

-- CreateIndex
CREATE INDEX "office_tenures_official_id_idx" ON "office_tenures"("official_id");

-- CreateIndex
CREATE INDEX "office_tenures_office_id_start_date_idx" ON "office_tenures"("office_id", "start_date");

-- CreateIndex
CREATE INDEX "office_tenures_start_date_end_date_idx" ON "office_tenures"("start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "constituencies_slug_key" ON "constituencies"("slug");

-- CreateIndex
CREATE INDEX "constituencies_state_id_idx" ON "constituencies"("state_id");

-- CreateIndex
CREATE UNIQUE INDEX "public_profiles_official_id_key" ON "public_profiles"("official_id");

-- CreateIndex
CREATE INDEX "biographies_official_id_idx" ON "biographies"("official_id");

-- CreateIndex
CREATE INDEX "photographs_official_id_is_current_idx" ON "photographs"("official_id", "is_current");

-- CreateIndex
CREATE INDEX "public_career_history_official_id_idx" ON "public_career_history"("official_id");

-- CreateIndex
CREATE INDEX "public_office_contacts_official_id_contact_type_idx" ON "public_office_contacts"("official_id", "contact_type");

-- CreateIndex
CREATE INDEX "budgets_tier_fiscal_year_idx" ON "budgets"("tier", "fiscal_year");

-- CreateIndex
CREATE UNIQUE INDEX "budgets_institution_id_fiscal_year_key" ON "budgets"("institution_id", "fiscal_year");

-- CreateIndex
CREATE INDEX "budget_lines_budget_id_idx" ON "budget_lines"("budget_id");

-- CreateIndex
CREATE INDEX "budget_lines_institution_id_idx" ON "budget_lines"("institution_id");

-- CreateIndex
CREATE INDEX "budget_lines_state_id_lga_id_idx" ON "budget_lines"("state_id", "lga_id");

-- CreateIndex
CREATE INDEX "budget_lines_budget_code_idx" ON "budget_lines"("budget_code");

-- CreateIndex
CREATE UNIQUE INDEX "budget_lines_budget_id_budget_code_key" ON "budget_lines"("budget_id", "budget_code");

-- CreateIndex
CREATE INDEX "releases_budget_line_id_idx" ON "releases"("budget_line_id");

-- CreateIndex
CREATE INDEX "expenditures_budget_line_id_idx" ON "expenditures"("budget_line_id");

-- CreateIndex
CREATE INDEX "expenditures_kind_idx" ON "expenditures"("kind");

-- CreateIndex
CREATE INDEX "allocations_state_id_period_start_idx" ON "allocations"("state_id", "period_start");

-- CreateIndex
CREATE INDEX "allocations_lga_id_period_start_idx" ON "allocations"("lga_id", "period_start");

-- CreateIndex
CREATE INDEX "allocations_institution_id_period_start_idx" ON "allocations"("institution_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "tenders_ocid_key" ON "tenders"("ocid");

-- CreateIndex
CREATE INDEX "tenders_procuring_entity_id_idx" ON "tenders"("procuring_entity_id");

-- CreateIndex
CREATE INDEX "tenders_state_id_lga_id_idx" ON "tenders"("state_id", "lga_id");

-- CreateIndex
CREATE UNIQUE INDEX "contractors_slug_key" ON "contractors"("slug");

-- CreateIndex
CREATE INDEX "contractors_name_idx" ON "contractors"("name");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_slug_key" ON "contracts"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_ocid_key" ON "contracts"("ocid");

-- CreateIndex
CREATE INDEX "contracts_procuring_entity_id_idx" ON "contracts"("procuring_entity_id");

-- CreateIndex
CREATE INDEX "contracts_contractor_id_idx" ON "contracts"("contractor_id");

-- CreateIndex
CREATE INDEX "contracts_state_id_lga_id_idx" ON "contracts"("state_id", "lga_id");

-- CreateIndex
CREATE INDEX "contracts_award_date_idx" ON "contracts"("award_date");

-- CreateIndex
CREATE INDEX "contracts_status_idx" ON "contracts"("status");

-- CreateIndex
CREATE INDEX "contract_amendments_contract_id_idx" ON "contract_amendments"("contract_id");

-- CreateIndex
CREATE INDEX "payments_contract_id_idx" ON "payments"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_slug_key" ON "projects"("slug");

-- CreateIndex
CREATE INDEX "projects_status_idx" ON "projects"("status");

-- CreateIndex
CREATE INDEX "projects_funding_institution_id_idx" ON "projects"("funding_institution_id");

-- CreateIndex
CREATE INDEX "projects_implementing_institution_id_idx" ON "projects"("implementing_institution_id");

-- CreateIndex
CREATE INDEX "projects_state_id_lga_id_ward_id_idx" ON "projects"("state_id", "lga_id", "ward_id");

-- CreateIndex
CREATE INDEX "projects_constituency_id_idx" ON "projects"("constituency_id");

-- CreateIndex
CREATE INDEX "project_locations_project_id_idx" ON "project_locations"("project_id");

-- CreateIndex
CREATE INDEX "project_locations_state_id_lga_id_idx" ON "project_locations"("state_id", "lga_id");

-- CreateIndex
CREATE INDEX "project_evidence_project_id_captured_at_idx" ON "project_evidence"("project_id", "captured_at");

-- CreateIndex
CREATE INDEX "project_attributions_project_id_role_idx" ON "project_attributions"("project_id", "role");

-- CreateIndex
CREATE INDEX "project_attributions_official_id_idx" ON "project_attributions"("official_id");

-- CreateIndex
CREATE INDEX "project_attributions_institution_id_idx" ON "project_attributions"("institution_id");

-- CreateIndex
CREATE INDEX "official_commitments_official_id_status_idx" ON "official_commitments"("official_id", "status");

-- CreateIndex
CREATE INDEX "official_commitments_project_id_idx" ON "official_commitments"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "data_sources_slug_key" ON "data_sources"("slug");

-- CreateIndex
CREATE INDEX "import_jobs_data_source_id_status_idx" ON "import_jobs"("data_source_id", "status");

-- CreateIndex
CREATE INDEX "source_snapshots_imported_at_idx" ON "source_snapshots"("imported_at");

-- CreateIndex
CREATE UNIQUE INDEX "source_snapshots_data_source_id_content_hash_key" ON "source_snapshots"("data_source_id", "content_hash");

-- CreateIndex
CREATE INDEX "source_records_data_source_id_extracted_at_idx" ON "source_records"("data_source_id", "extracted_at");

-- CreateIndex
CREATE UNIQUE INDEX "source_records_data_source_id_original_source_identifier_co_key" ON "source_records"("data_source_id", "original_source_identifier", "content_hash");

-- CreateIndex
CREATE INDEX "transformation_history_normalised_entity_type_normalised_en_idx" ON "transformation_history"("normalised_entity_type", "normalised_entity_id", "created_at");

-- AddForeignKey
ALTER TABLE "states" ADD CONSTRAINT "states_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lgas" ADD CONSTRAINT "lgas_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wards" ADD CONSTRAINT "wards_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wards" ADD CONSTRAINT "wards_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boundaries" ADD CONSTRAINT "boundaries_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boundaries" ADD CONSTRAINT "boundaries_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boundaries" ADD CONSTRAINT "boundaries_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boundaries" ADD CONSTRAINT "boundaries_source_record_id_fkey" FOREIGN KEY ("source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "institution_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "officials" ADD CONSTRAINT "officials_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "political_affiliations" ADD CONSTRAINT "political_affiliations_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "political_affiliations" ADD CONSTRAINT "political_affiliations_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "political_affiliations" ADD CONSTRAINT "political_affiliations_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_constituency_id_fkey" FOREIGN KEY ("constituency_id") REFERENCES "constituencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offices" ADD CONSTRAINT "offices_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tenures" ADD CONSTRAINT "office_tenures_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tenures" ADD CONSTRAINT "office_tenures_office_id_fkey" FOREIGN KEY ("office_id") REFERENCES "offices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_tenures" ADD CONSTRAINT "office_tenures_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "constituencies" ADD CONSTRAINT "constituencies_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "constituencies" ADD CONSTRAINT "constituencies_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_profiles" ADD CONSTRAINT "public_profiles_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_profiles" ADD CONSTRAINT "public_profiles_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biographies" ADD CONSTRAINT "biographies_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "biographies" ADD CONSTRAINT "biographies_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photographs" ADD CONSTRAINT "photographs_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photographs" ADD CONSTRAINT "photographs_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_career_history" ADD CONSTRAINT "public_career_history_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_career_history" ADD CONSTRAINT "public_career_history_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_career_history" ADD CONSTRAINT "public_career_history_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_office_contacts" ADD CONSTRAINT "public_office_contacts_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_office_contacts" ADD CONSTRAINT "public_office_contacts_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budgets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "budget_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenditures" ADD CONSTRAINT "expenditures_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "budget_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenditures" ADD CONSTRAINT "expenditures_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenders" ADD CONSTRAINT "tenders_procuring_entity_id_fkey" FOREIGN KEY ("procuring_entity_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenders" ADD CONSTRAINT "tenders_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenders" ADD CONSTRAINT "tenders_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenders" ADD CONSTRAINT "tenders_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenders" ADD CONSTRAINT "tenders_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractors" ADD CONSTRAINT "contractors_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_tender_id_fkey" FOREIGN KEY ("tender_id") REFERENCES "tenders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "budget_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_procuring_entity_id_fkey" FOREIGN KEY ("procuring_entity_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_contractor_id_fkey" FOREIGN KEY ("contractor_id") REFERENCES "contractors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_amendments" ADD CONSTRAINT "contract_amendments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_amendments" ADD CONSTRAINT "contract_amendments_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_funding_institution_id_fkey" FOREIGN KEY ("funding_institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_implementing_institution_id_fkey" FOREIGN KEY ("implementing_institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_constituency_id_fkey" FOREIGN KEY ("constituency_id") REFERENCES "constituencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "budget_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_constituency_id_fkey" FOREIGN KEY ("constituency_id") REFERENCES "constituencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_locations" ADD CONSTRAINT "project_locations_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_evidence" ADD CONSTRAINT "project_evidence_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_evidence" ADD CONSTRAINT "project_evidence_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_office_tenure_id_fkey" FOREIGN KEY ("office_tenure_id") REFERENCES "office_tenures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_commitments" ADD CONSTRAINT "official_commitments_official_id_fkey" FOREIGN KEY ("official_id") REFERENCES "officials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_commitments" ADD CONSTRAINT "official_commitments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_commitments" ADD CONSTRAINT "official_commitments_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_commitments" ADD CONSTRAINT "official_commitments_primary_source_record_id_fkey" FOREIGN KEY ("primary_source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_sources" ADD CONSTRAINT "data_sources_publisher_institution_id_fkey" FOREIGN KEY ("publisher_institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_data_source_id_fkey" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_snapshots" ADD CONSTRAINT "source_snapshots_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_snapshots" ADD CONSTRAINT "source_snapshots_data_source_id_fkey" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_snapshots" ADD CONSTRAINT "source_snapshots_publishing_institution_id_fkey" FOREIGN KEY ("publishing_institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_source_snapshot_id_fkey" FOREIGN KEY ("source_snapshot_id") REFERENCES "source_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_data_source_id_fkey" FOREIGN KEY ("data_source_id") REFERENCES "data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_records" ADD CONSTRAINT "source_records_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transformation_history" ADD CONSTRAINT "transformation_history_source_record_id_fkey" FOREIGN KEY ("source_record_id") REFERENCES "source_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transformation_history" ADD CONSTRAINT "transformation_history_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Stage 2 additions Prisma cannot express: extensions, spatial indexes,
-- money and provenance CHECK constraints, tenure exclusion, geography
-- hierarchy triggers, and immutability triggers for originals.
-- ---------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Spatial indexes. Geometry stays nullable until boundary files are loaded.
CREATE INDEX "boundaries_geo_gist_idx" ON "boundaries" USING gist ("geo");
CREATE INDEX "project_locations_geo_gist_idx" ON "project_locations" USING gist ("geo");

-- A boundary belongs to exactly one geography level.
ALTER TABLE "boundaries" ADD CONSTRAINT "boundaries_exactly_one_owner"
  CHECK ((("state_id" IS NOT NULL)::int + ("lga_id" IS NOT NULL)::int + ("ward_id" IS NOT NULL)::int) = 1);

-- An allocation is scoped to exactly one recipient. It never needs a
-- budget line or a project link.
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_exactly_one_recipient"
  CHECK ((("state_id" IS NOT NULL)::int + ("lga_id" IS NOT NULL)::int + ("institution_id" IS NOT NULL)::int) = 1);

-- An attribution names exactly one official or one institution, never both.
ALTER TABLE "project_attributions" ADD CONSTRAINT "project_attributions_exactly_one_actor"
  CHECK ((("official_id" IS NOT NULL)::int + ("institution_id" IS NOT NULL)::int) = 1);

-- An institution cannot be its own parent.
ALTER TABLE "institutions" ADD CONSTRAINT "institutions_parent_not_self"
  CHECK ("parent_id" IS NULL OR "parent_id" <> "id");

-- Effective dating must not run backwards.
ALTER TABLE "office_tenures" ADD CONSTRAINT "office_tenures_end_after_start"
  CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "political_affiliations" ADD CONSTRAINT "political_affiliations_end_after_start"
  CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "public_career_history" ADD CONSTRAINT "public_career_history_end_after_start"
  CHECK ("end_date" IS NULL OR "start_date" IS NULL OR "end_date" >= "start_date");

-- Reporting periods must not run backwards where both ends are present.
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_period_sane"
  CHECK ("period_end" >= "period_start");
ALTER TABLE "releases" ADD CONSTRAINT "releases_period_sane"
  CHECK ("period_start" IS NULL OR "period_end" IS NULL OR "period_end" >= "period_start");
ALTER TABLE "expenditures" ADD CONSTRAINT "expenditures_period_sane"
  CHECK ("period_start" IS NULL OR "period_end" IS NULL OR "period_end" >= "period_start");
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_period_sane"
  CHECK ("reporting_period_start" IS NULL OR "reporting_period_end" IS NULL OR "reporting_period_end" >= "reporting_period_start");
ALTER TABLE "source_snapshots" ADD CONSTRAINT "source_snapshots_period_sane"
  CHECK ("reporting_period_start" IS NULL OR "reporting_period_end" IS NULL OR "reporting_period_end" >= "reporting_period_start");
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_period_sane"
  CHECK ("period_start" IS NULL OR "period_end" IS NULL OR "period_end" >= "period_start");
ALTER TABLE "payments" ADD CONSTRAINT "payments_period_sane"
  CHECK ("period_start" IS NULL OR "period_end" IS NULL OR "period_end" >= "period_start");

-- Money is never negative. Amendment deltas may be negative, so only
-- resulting values are constrained there. NULL means unknown, kept as is.
DO $$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('budgets', 'proposed_amount'), ('budgets', 'approved_amount'), ('budgets', 'revised_amount'),
      ('budget_lines', 'proposed_amount'), ('budget_lines', 'approved_amount'), ('budget_lines', 'revised_amount'),
      ('releases', 'amount'),
      ('expenditures', 'amount'),
      ('allocations', 'amount'),
      ('tenders', 'estimated_value'),
      ('contracts', 'award_value'),
      ('contract_amendments', 'resulting_value'),
      ('payments', 'amount')
    ) AS t(table_name, column_name)
  LOOP
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I IS NULL OR %I >= 0)',
      item.table_name, item.table_name || '_' || item.column_name || '_non_negative',
      item.column_name, item.column_name
    );
  END LOOP;
END $$;

-- Independently verified records must say who verified them and when.
DO $$
DECLARE
  item text;
BEGIN
  FOREACH item IN ARRAY ARRAY[
    'institutions', 'officials', 'parties', 'political_affiliations', 'offices',
    'office_tenures', 'constituencies', 'public_profiles', 'biographies',
    'photographs', 'public_career_history', 'public_office_contacts', 'budgets',
    'budget_lines', 'releases', 'expenditures', 'allocations', 'tenders',
    'contractors', 'contracts', 'contract_amendments', 'payments', 'projects',
    'project_locations', 'project_evidence', 'project_attributions',
    'official_commitments'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (verification_status <> ''INDEPENDENTLY_VERIFIED'' OR (verified_by_id IS NOT NULL AND verified_at IS NOT NULL))',
      item, item || '_verified_actor_required'
    );
  END LOOP;
END $$;

-- Two tenures for the same office may never overlap. The same official may
-- hold the same office in two separate non-overlapping terms. end_date is
-- inclusive, so ranges are closed on both ends.
ALTER TABLE "office_tenures" ADD CONSTRAINT "office_tenures_no_overlap"
  EXCLUDE USING gist (
    "office_id" WITH =,
    tsrange("start_date", COALESCE("end_date", 'infinity'::timestamp), '[]') WITH &&
  );

-- Geography hierarchy: an LGA named alongside a state must belong to it.
CREATE OR REPLACE FUNCTION assert_lga_in_state() RETURNS trigger AS $$
DECLARE
  lga_state text;
BEGIN
  IF NEW.lga_id IS NOT NULL AND NEW.state_id IS NOT NULL THEN
    SELECT state_id INTO lga_state FROM lgas WHERE id = NEW.lga_id;
    IF lga_state IS NULL THEN
      RAISE EXCEPTION 'lga % does not exist', NEW.lga_id;
    END IF;
    IF lga_state <> NEW.state_id THEN
      RAISE EXCEPTION 'lga % is not in state %', NEW.lga_id, NEW.state_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Geography hierarchy: a ward named alongside an LGA must belong to it, and
-- a ward requires its LGA to be named.
CREATE OR REPLACE FUNCTION assert_ward_in_lga() RETURNS trigger AS $$
DECLARE
  ward_lga text;
BEGIN
  IF NEW.ward_id IS NOT NULL THEN
    IF NEW.lga_id IS NULL THEN
      RAISE EXCEPTION 'ward % requires an lga_id', NEW.ward_id;
    END IF;
    SELECT lga_id INTO ward_lga FROM wards WHERE id = NEW.ward_id;
    IF ward_lga IS NULL THEN
      RAISE EXCEPTION 'ward % does not exist', NEW.ward_id;
    END IF;
    IF ward_lga <> NEW.lga_id THEN
      RAISE EXCEPTION 'ward % is not in lga %', NEW.ward_id, NEW.lga_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER wards_state_matches_lga
  BEFORE INSERT OR UPDATE OF lga_id, state_id ON wards
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();

CREATE TRIGGER projects_geo_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON projects
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();
CREATE TRIGGER projects_ward_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON projects
  FOR EACH ROW EXECUTE FUNCTION assert_ward_in_lga();

CREATE TRIGGER project_locations_geo_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON project_locations
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();
CREATE TRIGGER project_locations_ward_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON project_locations
  FOR EACH ROW EXECUTE FUNCTION assert_ward_in_lga();

CREATE TRIGGER budget_lines_geo_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON budget_lines
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();
CREATE TRIGGER budget_lines_ward_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON budget_lines
  FOR EACH ROW EXECUTE FUNCTION assert_ward_in_lga();

CREATE TRIGGER contracts_geo_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON contracts
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();
CREATE TRIGGER contracts_ward_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON contracts
  FOR EACH ROW EXECUTE FUNCTION assert_ward_in_lga();

CREATE TRIGGER tenders_geo_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON tenders
  FOR EACH ROW EXECUTE FUNCTION assert_lga_in_state();
CREATE TRIGGER tenders_ward_hierarchy
  BEFORE INSERT OR UPDATE OF state_id, lga_id, ward_id ON tenders
  FOR EACH ROW EXECUTE FUNCTION assert_ward_in_lga();

-- Originals are immutable through the application role. A superuser can
-- still disable the trigger for break-glass maintenance outside the app.
CREATE OR REPLACE FUNCTION reject_immutable_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is immutable: original source records are never updated or deleted', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER source_snapshots_immutable
  BEFORE UPDATE OR DELETE ON source_snapshots
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_change();
CREATE TRIGGER source_records_immutable
  BEFORE UPDATE OR DELETE ON source_records
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_change();
CREATE TRIGGER transformation_history_immutable
  BEFORE UPDATE OR DELETE ON transformation_history
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_change();
