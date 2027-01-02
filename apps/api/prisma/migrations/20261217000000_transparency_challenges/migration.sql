-- Stage 12 Transparency Index challenges. Readers dispute a component
-- score; the challenge is stored OPEN for moderator review and changes
-- no score until a correction is published.

-- CreateTable
CREATE TABLE "transparency_challenges" (
    "id" TEXT NOT NULL,
    "jurisdiction_type" TEXT NOT NULL,
    "jurisdiction_slug" TEXT NOT NULL,
    "component_key" TEXT,
    "message" TEXT NOT NULL,
    "contact_email" TEXT,
    "supporting_url" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transparency_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transparency_challenges_jurisdiction_type_jurisdiction_slug_status_idx" ON "transparency_challenges"("jurisdiction_type", "jurisdiction_slug", "status");
