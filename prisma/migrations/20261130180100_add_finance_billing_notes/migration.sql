CREATE TABLE "FinanceBillingNote" (
    "id" TEXT NOT NULL,
    "documentNo" TEXT NOT NULL,
    "issuedDate" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "paidBy" TEXT,
    "totals" JSONB NOT NULL,
    CONSTRAINT "FinanceBillingNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceBillingNote_documentNo_key" ON "FinanceBillingNote"("documentNo");

CREATE TABLE "FinanceBillingLine" (
    "billingNoteId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    CONSTRAINT "FinanceBillingLine_pkey" PRIMARY KEY ("billingNoteId", "invoiceId")
);

CREATE UNIQUE INDEX "FinanceBillingLine_invoiceId_key" ON "FinanceBillingLine"("invoiceId");

ALTER TABLE "FinanceBillingLine" ADD CONSTRAINT "FinanceBillingLine_billingNoteId_fkey"
    FOREIGN KEY ("billingNoteId") REFERENCES "FinanceBillingNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceBillingLine" ADD CONSTRAINT "FinanceBillingLine_invoiceId_fkey"
    FOREIGN KEY ("invoiceId") REFERENCES "FinanceInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
