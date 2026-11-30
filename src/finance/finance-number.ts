import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const bangkokDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', dateStyle: 'short' });

export function financeDate(): string {
  return bangkokDate.format(new Date());
}

export async function nextFinanceDocumentNo(
  tx: Prisma.TransactionClient, type: 'INVOICE' | 'BILLING_NOTE' | 'RECEIPT' | 'REMITTANCE', issuedDate: string,
): Promise<string> {
  const [counter] = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO "FinanceDocumentCounter" ("documentType", "issuedDate", "lastNumber")
    VALUES (${type}, ${issuedDate}, 1)
    ON CONFLICT ("documentType", "issuedDate") DO UPDATE
    SET "lastNumber" = "FinanceDocumentCounter"."lastNumber" + 1
    WHERE "FinanceDocumentCounter"."lastNumber" < 99
    RETURNING "lastNumber"
  `;
  if (!counter) throw new ConflictException('เลขเอกสารประเภทนี้วันนี้ครบ 99 ฉบับแล้ว');
  return issuedDate.replace(/-/g, '').slice(2) + String(counter.lastNumber).padStart(2, '0');
}
