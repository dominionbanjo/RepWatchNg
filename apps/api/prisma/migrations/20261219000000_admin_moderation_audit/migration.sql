-- Stage 10 admin, moderation and audit trail (blueprint Sections 6.3,
-- 6.4, 8.1, 8.2 and 8.6).
--
-- Data source connector configuration gains the tier, category,
-- collection frequency, connector key and credential reference (only
-- the environment variable NAME, never a secret value). Projects gain
-- two separate manually entered stage figures so the budget amount
-- (budget stage) and the contract amount (award stage) are never
-- entered as one merged figure. Categories, verification requests and
-- published analytical reports become managed tables. The moderation,
-- verification and transformation history tables join audit_logs as
-- append-only: application users have no edit or delete path, and the
-- database rejects UPDATE, DELETE and TRUNCATE even if code tried.

ALTER TABLE "data_sources" ADD COLUMN "government_tier" "GovernmentTier";
ALTER TABLE "data_sources" ADD COLUMN "data_category" TEXT;
ALTER TABLE "data_sources" ADD COLUMN "collection_frequency" TEXT;
ALTER TABLE "data_sources" ADD COLUMN "connector_key" TEXT;
ALTER TABLE "data_sources" ADD COLUMN "credential_env_ref" TEXT;

ALTER TABLE "projects" ADD COLUMN "budget_amount" DECIMAL(20,2);
ALTER TABLE "projects" ADD COLUMN "contract_amount" DECIMAL(20,2);

CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "categories_family_slug_key" ON "categories"("family", "slug");
CREATE INDEX "categories_family_idx" ON "categories"("family");

CREATE TABLE "verification_requests" (
    "id" TEXT NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "subject_label" TEXT,
    "assignee_id" TEXT,
    "requested_by_id" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "due_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "closed_by_id" TEXT,
    "close_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "verification_requests_status_created_at_idx" ON "verification_requests"("status", "created_at");
CREATE INDEX "verification_requests_subject_type_subject_id_idx" ON "verification_requests"("subject_type", "subject_id");
CREATE INDEX "verification_requests_assignee_id_idx" ON "verification_requests"("assignee_id");

CREATE TABLE "published_reports" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "methodology_note" TEXT,
    "coverage_statement" TEXT,
    "related_refs" JSONB,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "author_id" TEXT,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "published_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "published_reports_slug_key" ON "published_reports"("slug");
CREATE INDEX "published_reports_status_published_at_idx" ON "published_reports"("status", "published_at");

ALTER TABLE "verification_requests" ADD CONSTRAINT "verification_requests_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "verification_requests" ADD CONSTRAINT "verification_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "published_reports" ADD CONSTRAINT "published_reports_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only history tables. reject_audit_log_mutation() is the shared
-- guard created in the identity migration; the triggers below apply it
-- to every history table so no application path can rewrite history.
CREATE OR REPLACE FUNCTION reject_history_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% are append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER moderation_actions_append_only
BEFORE UPDATE OR DELETE ON "moderation_actions"
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER moderation_actions_no_truncate
BEFORE TRUNCATE ON "moderation_actions"
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER verifications_append_only
BEFORE UPDATE OR DELETE ON "verifications"
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER verifications_no_truncate
BEFORE TRUNCATE ON "verifications"
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER transformation_history_append_only
BEFORE UPDATE OR DELETE ON "transformation_history"
FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();

CREATE TRIGGER transformation_history_no_truncate
BEFORE TRUNCATE ON "transformation_history"
FOR EACH STATEMENT EXECUTE FUNCTION reject_history_mutation();
