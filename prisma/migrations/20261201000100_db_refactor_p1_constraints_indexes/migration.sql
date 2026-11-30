-- DB refactor P1 (doc/SPEC-DB-REFACTOR.md): constraints and indexes, no business-logic change.

-- User: real primary key, drop the stored plain password (login uses hashpassword only).
DROP INDEX "User_password_key";
ALTER TABLE "User" DROP COLUMN "password", ADD CONSTRAINT "User_pkey" PRIMARY KEY ("id");
DROP INDEX "User_id_key";

-- One receipt per billing note; a receipt always comes from a billing note.
ALTER TABLE "FinanceReceipt" ALTER COLUMN "billingNoteId" SET NOT NULL;
CREATE UNIQUE INDEX "FinanceReceipt_billingNoteId_key" ON "FinanceReceipt"("billingNoteId");

-- Unused table.
DROP TABLE "cerfificateDetail";

-- Indexes for the per-day screens and join columns.
CREATE INDEX "Description_requestId_idx" ON "Description"("requestId");
CREATE INDEX "Description_licenseDetailID_idx" ON "Description"("licenseDetailID");
CREATE INDEX "FinanceInvoice_issuedDate_idx" ON "FinanceInvoice"("issuedDate");
CREATE INDEX "LicenseDetail_permitId_idx" ON "LicenseDetail"("permitId");
CREATE INDEX "Request_requestDate_idx" ON "Request"("requestDate");
CREATE INDEX "certificatesheet_dateCheckWeight_idx" ON "certificatesheet"("dateCheckWeight");
CREATE INDEX "validate_Check_Weight_requestID_idx" ON "validate_Check_Weight"("requestID");
CREATE INDEX "validate_Check_Weight_descriptionID_idx" ON "validate_Check_Weight"("descriptionID");
