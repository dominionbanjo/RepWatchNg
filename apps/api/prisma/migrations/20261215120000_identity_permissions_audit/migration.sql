-- Stage 3 identity and permissions: users, nine roles, permission grants,
-- geographic scopes, sessions and the append-only audit log.
-- Generated table and enum DDL from apps/api/prisma/schema.prisma (via
-- prisma migrate diff against the Stage 2 schema), plus hand-written
-- scope field-pairing CHECK constraints, geography hierarchy triggers
-- and append-only audit triggers appended below the generated DDL.

-- CreateEnum
CREATE TYPE "RoleKey" AS ENUM ('SUPER_ADMINISTRATOR', 'PLATFORM_ADMINISTRATOR', 'DATA_ADMINISTRATOR', 'VERIFICATION_MODERATOR', 'REGIONAL_MODERATOR', 'RESEARCH_ANALYST', 'CONTENT_EDITOR', 'PUBLIC_CONTRIBUTOR', 'PUBLIC_VISITOR');

-- CreateEnum
CREATE TYPE "GeographicScopeType" AS ENUM ('NATIONWIDE', 'FEDERAL', 'STATE', 'LGA', 'WARD', 'DATASET', 'MODULE');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret_encrypted" TEXT,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "key" "RoleKey" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,
    "requires_scope" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "assigned_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "geographic_scopes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT,
    "type" "GeographicScopeType" NOT NULL,
    "state_id" TEXT,
    "lga_id" TEXT,
    "ward_id" TEXT,
    "dataset" TEXT,
    "module" TEXT,
    "assigned_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "geographic_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "mfa_verified_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "previous_value" JSONB,
    "new_value" JSONB,
    "reason" TEXT,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE INDEX "user_roles_assigned_by_id_idx" ON "user_roles"("assigned_by_id");

-- CreateIndex
CREATE INDEX "geographic_scopes_user_id_idx" ON "geographic_scopes"("user_id");

-- CreateIndex
CREATE INDEX "geographic_scopes_role_id_idx" ON "geographic_scopes"("role_id");

-- CreateIndex
CREATE INDEX "geographic_scopes_state_id_idx" ON "geographic_scopes"("state_id");

-- CreateIndex
CREATE INDEX "geographic_scopes_lga_id_idx" ON "geographic_scopes"("lga_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_resource_type_resource_id_idx" ON "audit_logs"("resource_type", "resource_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_state_id_fkey" FOREIGN KEY ("state_id") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_lga_id_fkey" FOREIGN KEY ("lga_id") REFERENCES "lgas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_ward_id_fkey" FOREIGN KEY ("ward_id") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geographic_scopes" ADD CONSTRAINT "geographic_scopes_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written additions
-- ---------------------------------------------------------------------------

-- A GeographicScope row carries exactly the fields its type needs
-- (Section 6.2): STATE needs a state, LGA needs its state and the LGA,
-- WARD needs state, LGA and ward, DATASET and MODULE need their name,
-- NATIONWIDE and FEDERAL carry no further fields.
ALTER TABLE "geographic_scopes"
ADD CONSTRAINT "geographic_scopes_type_fields" CHECK (
    ("type" = 'NATIONWIDE' AND "state_id" IS NULL AND "lga_id" IS NULL AND "ward_id" IS NULL AND "dataset" IS NULL AND "module" IS NULL)
    OR ("type" = 'FEDERAL' AND "state_id" IS NULL AND "lga_id" IS NULL AND "ward_id" IS NULL AND "dataset" IS NULL AND "module" IS NULL)
    OR ("type" = 'STATE' AND "state_id" IS NOT NULL AND "lga_id" IS NULL AND "ward_id" IS NULL AND "dataset" IS NULL AND "module" IS NULL)
    OR ("type" = 'LGA' AND "state_id" IS NOT NULL AND "lga_id" IS NOT NULL AND "ward_id" IS NULL AND "dataset" IS NULL AND "module" IS NULL)
    OR ("type" = 'WARD' AND "state_id" IS NOT NULL AND "lga_id" IS NOT NULL AND "ward_id" IS NOT NULL AND "dataset" IS NULL AND "module" IS NULL)
    OR ("type" = 'DATASET' AND "dataset" IS NOT NULL AND "state_id" IS NULL AND "lga_id" IS NULL AND "ward_id" IS NULL AND "module" IS NULL)
    OR ("type" = 'MODULE' AND "module" IS NOT NULL AND "state_id" IS NULL AND "lga_id" IS NULL AND "ward_id" IS NULL AND "dataset" IS NULL)
);

-- An LGA scope must name an LGA inside its stated state, and a WARD
-- scope must name a ward inside its stated LGA.
CREATE OR REPLACE FUNCTION assert_scope_lga_in_state() RETURNS trigger AS $$
DECLARE
    actual_state_id TEXT;
BEGIN
    IF NEW."type" IN ('LGA', 'WARD') THEN
        SELECT "state_id" INTO actual_state_id FROM "lgas" WHERE "id" = NEW."lga_id";
        IF actual_state_id IS NULL OR actual_state_id <> NEW."state_id" THEN
            RAISE EXCEPTION 'geographic scope LGA % is not in state %', NEW."lga_id", NEW."state_id";
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER geographic_scopes_lga_in_state
BEFORE INSERT OR UPDATE ON "geographic_scopes"
FOR EACH ROW EXECUTE FUNCTION assert_scope_lga_in_state();

CREATE OR REPLACE FUNCTION assert_scope_ward_in_lga() RETURNS trigger AS $$
DECLARE
    actual_lga_id TEXT;
BEGIN
    IF NEW."type" = 'WARD' THEN
        SELECT "lga_id" INTO actual_lga_id FROM "wards" WHERE "id" = NEW."ward_id";
        IF actual_lga_id IS NULL OR actual_lga_id <> NEW."lga_id" THEN
            RAISE EXCEPTION 'geographic scope ward % is not in LGA %', NEW."ward_id", NEW."lga_id";
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER geographic_scopes_ward_in_lga
BEFORE INSERT OR UPDATE ON "geographic_scopes"
FOR EACH ROW EXECUTE FUNCTION assert_scope_ward_in_lga();

-- The audit log is append-only at the database level (Section 6.4):
-- rows can be inserted and read, never edited or removed by the app.
CREATE OR REPLACE FUNCTION reject_audit_log_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs are append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();

CREATE TRIGGER audit_logs_no_truncate
BEFORE TRUNCATE ON "audit_logs"
FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_log_mutation();
