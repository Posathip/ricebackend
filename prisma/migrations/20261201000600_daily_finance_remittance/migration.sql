ALTER TABLE "FinanceRemittance" ADD COLUMN "receiptIssuedDate" TEXT;

CREATE UNIQUE INDEX "FinanceRemittance_receiptIssuedDate_key"
ON "FinanceRemittance"("receiptIssuedDate");
