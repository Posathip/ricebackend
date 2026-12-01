-- DB refactor P2 (doc/SPEC-DB-REFACTOR.md): foreign keys where the code already joins by id.
-- Company / survey place stay matched by name at read time (binding them now would change results
-- when a company is renamed or added later). Run the P2 audit queries first: a dangling id fails here.

-- '' and NULL both mean "no staff / no licence item" in every lookup; FKs only accept NULL.
UPDATE "Request" SET "staffID" = NULL WHERE "staffID" = '';
UPDATE "validate_Check_Weight" SET "staffID" = NULL WHERE "staffID" = '';
UPDATE "Description" SET "licenseDetailID" = NULL WHERE "licenseDetailID" = '';

-- CreateIndex
CREATE INDEX "Request_staffID_idx" ON "Request"("staffID");

-- CreateIndex
CREATE INDEX "validate_Check_Weight_staffID_idx" ON "validate_Check_Weight"("staffID");

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_staffID_fkey" FOREIGN KEY ("staffID") REFERENCES "staff"("staffID") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BufferRemain" ADD CONSTRAINT "BufferRemain_licenseDetailID_fkey" FOREIGN KEY ("licenseDetailID") REFERENCES "LicenseDetail"("licenseDetailID") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Description" ADD CONSTRAINT "Description_licenseDetailID_fkey" FOREIGN KEY ("licenseDetailID") REFERENCES "LicenseDetail"("licenseDetailID") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "validate_Check_Weight" ADD CONSTRAINT "validate_Check_Weight_staffID_fkey" FOREIGN KEY ("staffID") REFERENCES "staff"("staffID") ON DELETE RESTRICT ON UPDATE CASCADE;

