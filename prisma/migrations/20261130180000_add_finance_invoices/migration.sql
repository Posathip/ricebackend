CREATE TYPE "FinanceMembership" AS ENUM ('MEMBER', 'NON_MEMBER');

ALTER TABLE "Company"
    ADD COLUMN "customerCode" TEXT,
    ADD COLUMN "membershipStatus" "FinanceMembership",
    ADD COLUMN "billingAddress" TEXT,
    ADD COLUMN "billingTaxId" TEXT,
    ADD COLUMN "billingBranch" TEXT;

CREATE TABLE "FinanceInvoice" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "previewVersion" TEXT NOT NULL,
    "documentNo" TEXT NOT NULL,
    "issuedDate" TEXT NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinanceInvoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceInvoice_requestId_key" ON "FinanceInvoice"("requestId");
CREATE UNIQUE INDEX "FinanceInvoice_idempotencyKey_key" ON "FinanceInvoice"("idempotencyKey");
CREATE UNIQUE INDEX "FinanceInvoice_documentNo_key" ON "FinanceInvoice"("documentNo");

ALTER TABLE "FinanceInvoice" ADD CONSTRAINT "FinanceInvoice_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "Request"("requestID") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "FinanceDocumentCounter" (
    "documentType" TEXT NOT NULL,
    "issuedDate" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL,
    CONSTRAINT "FinanceDocumentCounter_pkey" PRIMARY KEY ("documentType", "issuedDate")
);
