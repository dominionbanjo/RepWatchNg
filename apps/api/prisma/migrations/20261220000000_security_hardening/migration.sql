-- Stage 13 security hardening: password-reset token storage.
-- Only the SHA-256 hash of the single-use reset token is stored, with
-- its expiry. The plaintext token travels in the email link only.
ALTER TABLE "users" ADD COLUMN "password_reset_token_hash" TEXT;
ALTER TABLE "users" ADD COLUMN "password_reset_expires_at" TIMESTAMP(3);
