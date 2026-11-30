CREATE TYPE "FinancePaymentMethod" AS ENUM ('CHECK', 'CASH', 'TRANSFER');

CREATE TABLE "FinanceReceipt" (
    "id" TEXT NOT NULL,
    "documentNo" TEXT NOT NULL,
    "issuedDate" TEXT NOT NULL,
    "receivedDate" TEXT NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "paymentMethod" "FinancePaymentMethod" NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "billingNoteId" TEXT,
    CONSTRAINT "FinanceReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FinanceReceipt_documentNo_key" ON "FinanceReceipt"("documentNo");
ALTER TABLE "FinanceReceipt" ADD CONSTRAINT "FinanceReceipt_billingNoteId_fkey"
    FOREIGN KEY ("billingNoteId") REFERENCES "FinanceBillingNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "FinanceReceiptAllocation" (
    "receiptId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    CONSTRAINT "FinanceReceiptAllocation_pkey" PRIMARY KEY ("receiptId", "invoiceId")
);
CREATE UNIQUE INDEX "FinanceReceiptAllocation_invoiceId_key" ON "FinanceReceiptAllocation"("invoiceId");
ALTER TABLE "FinanceReceiptAllocation" ADD CONSTRAINT "FinanceReceiptAllocation_receiptId_fkey"
    FOREIGN KEY ("receiptId") REFERENCES "FinanceReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceReceiptAllocation" ADD CONSTRAINT "FinanceReceiptAllocation_invoiceId_fkey"
    FOREIGN KEY ("invoiceId") REFERENCES "FinanceInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "FinanceRemittance" (
    "id" TEXT NOT NULL,
    "documentNo" TEXT NOT NULL,
    "issuedDate" TEXT NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "methodTotals" JSONB NOT NULL,
    CONSTRAINT "FinanceRemittance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FinanceRemittance_documentNo_key" ON "FinanceRemittance"("documentNo");

CREATE TABLE "FinanceRemittanceLine" (
    "remittanceId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    CONSTRAINT "FinanceRemittanceLine_pkey" PRIMARY KEY ("remittanceId", "receiptId")
);
CREATE UNIQUE INDEX "FinanceRemittanceLine_receiptId_key" ON "FinanceRemittanceLine"("receiptId");
ALTER TABLE "FinanceRemittanceLine" ADD CONSTRAINT "FinanceRemittanceLine_remittanceId_fkey"
    FOREIGN KEY ("remittanceId") REFERENCES "FinanceRemittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FinanceRemittanceLine" ADD CONSTRAINT "FinanceRemittanceLine_receiptId_fkey"
    FOREIGN KEY ("receiptId") REFERENCES "FinanceReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
