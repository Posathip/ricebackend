ALTER TABLE "Request" ADD COLUMN "continuationOfId" TEXT;
CREATE INDEX "Request_continuationOfId_idx" ON "Request"("continuationOfId");
ALTER TABLE "Request" ADD CONSTRAINT "Request_continuationOfId_fkey"
  FOREIGN KEY ("continuationOfId") REFERENCES "Request"("requestID") ON DELETE SET NULL ON UPDATE CASCADE;
