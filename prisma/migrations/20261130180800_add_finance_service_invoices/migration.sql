CREATE TYPE "FinanceInvoiceSource" AS ENUM ('JOB', 'ANALYSIS', 'HEALTH_CERTIFICATE');

ALTER TABLE "FinanceInvoice"
    ALTER COLUMN "requestId" DROP NOT NULL,
    ADD COLUMN "sourceType" "FinanceInvoiceSource" NOT NULL DEFAULT 'JOB',
    ADD COLUMN "sourceId" TEXT;

CREATE UNIQUE INDEX "FinanceInvoice_sourceType_sourceId_key" ON "FinanceInvoice"("sourceType", "sourceId");
