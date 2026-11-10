-- Each sign-up becomes its own row with its own code, so a second sign-up for the same email
-- can no longer replace the password behind a code already sent (account takeover).
-- Pending sign-ups and sign-up codes live at most an hour; they are dropped, not converted.
DELETE FROM "pending_registrations";
DELETE FROM "email_codes" WHERE "purpose" = 'register';

-- AlterEnum: sign-up codes move to pending_registrations.
BEGIN;
CREATE TYPE "email_code_purpose_new" AS ENUM ('password_reset');
ALTER TABLE "email_codes" ALTER COLUMN "purpose" TYPE "email_code_purpose_new" USING ("purpose"::text::"email_code_purpose_new");
ALTER TYPE "email_code_purpose" RENAME TO "email_code_purpose_old";
ALTER TYPE "email_code_purpose_new" RENAME TO "email_code_purpose";
DROP TYPE "public"."email_code_purpose_old";
COMMIT;

-- AlterTable
ALTER TABLE "pending_registrations" DROP CONSTRAINT "pending_registrations_pkey",
ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "code_hash" TEXT NOT NULL,
ADD COLUMN     "code_sent_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMPTZ(6) NOT NULL,
ADD COLUMN     "id" UUID NOT NULL,
ADD COLUMN     "resends" INTEGER NOT NULL DEFAULT 0,
ADD CONSTRAINT "pending_registrations_pkey" PRIMARY KEY ("id");

-- CreateIndex
CREATE INDEX "pending_registrations_email_idx" ON "pending_registrations"("email");

-- Only an HMAC-SHA256 hex digest of the code is stored.
ALTER TABLE "pending_registrations" ADD CONSTRAINT "pending_registrations_code_hash_format_check"
    CHECK ("code_hash" ~ '^[0-9a-f]{64}$');

ALTER TABLE "pending_registrations" ADD CONSTRAINT "pending_registrations_counts_check"
    CHECK ("attempts" >= 0 AND "resends" >= 0);
