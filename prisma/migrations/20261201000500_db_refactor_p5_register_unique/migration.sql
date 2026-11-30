-- DB refactor P5 (doc/SPEC-DB-REFACTOR.md): declared behaviour change. One register number per
-- certificate type; run the P5 audit query first (existing duplicates make this fail).
-- CreateIndex
CREATE UNIQUE INDEX "entireCertificate_certificateType_orderbillNo_key" ON "entireCertificate"("certificateType", "orderbillNo");
