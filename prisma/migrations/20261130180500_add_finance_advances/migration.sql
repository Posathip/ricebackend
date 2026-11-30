CREATE TABLE "FinanceAdvance" (
  "id" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "amount" DECIMAL(11,2) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceAdvance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinanceAdvance_positive_amount" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "FinanceAdvance_actorId_idempotencyKey_key" ON "FinanceAdvance"("actorId", "idempotencyKey");
CREATE INDEX "FinanceAdvance_staffId_date_idx" ON "FinanceAdvance"("staffId", "date");
ALTER TABLE "FinanceAdvance" ADD CONSTRAINT "FinanceAdvance_staffId_fkey"
  FOREIGN KEY ("staffId") REFERENCES "staff"("staffID") ON DELETE RESTRICT ON UPDATE CASCADE;
