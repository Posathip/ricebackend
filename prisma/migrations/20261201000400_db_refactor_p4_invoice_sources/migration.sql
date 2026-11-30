-- DB refactor P4 (doc/SPEC-DB-REFACTOR.md): service invoices point at their source with real foreign keys
-- instead of the untyped (sourceType, sourceId) pair. Run the P4 audit query first: a sourceId whose row
-- was deleted fails the FK below.

ALTER TABLE "FinanceInvoice" ADD COLUMN "orderBillId" TEXT, ADD COLUMN "certificateRegisterId" TEXT;
UPDATE "FinanceInvoice" SET "orderBillId" = "sourceId" WHERE "sourceType" = 'ANALYSIS';
UPDATE "FinanceInvoice" SET "certificateRegisterId" = "sourceId" WHERE "sourceType" = 'HEALTH_CERTIFICATE';

DROP INDEX "FinanceInvoice_sourceType_sourceId_key";
ALTER TABLE "FinanceInvoice" DROP COLUMN "sourceId";

CREATE UNIQUE INDEX "FinanceInvoice_orderBillId_key" ON "FinanceInvoice"("orderBillId");
CREATE UNIQUE INDEX "FinanceInvoice_certificateRegisterId_key" ON "FinanceInvoice"("certificateRegisterId");
ALTER TABLE "FinanceInvoice" ADD CONSTRAINT "FinanceInvoice_orderBillId_fkey" FOREIGN KEY ("orderBillId") REFERENCES "orderBill"("orderBillID") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceInvoice" ADD CONSTRAINT "FinanceInvoice_certificateRegisterId_fkey" FOREIGN KEY ("certificateRegisterId") REFERENCES "entireCertificate"("entireCertificateID") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one source, and it matches sourceType.
ALTER TABLE "FinanceInvoice" ADD CONSTRAINT "FinanceInvoice_one_source_check" CHECK (
  ("sourceType" = 'JOB' AND "requestId" IS NOT NULL AND "orderBillId" IS NULL AND "certificateRegisterId" IS NULL) OR
  ("sourceType" = 'ANALYSIS' AND "orderBillId" IS NOT NULL AND "requestId" IS NULL AND "certificateRegisterId" IS NULL) OR
  ("sourceType" = 'HEALTH_CERTIFICATE' AND "certificateRegisterId" IS NOT NULL AND "requestId" IS NULL AND "orderBillId" IS NULL)
);
