import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const bangkokDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', dateStyle: 'short' });

export function financeDate(): string {
  return bangkokDate.format(new Date());
}

export type FinanceDocumentType = 'INVOICE' | 'BILLING_NOTE' | 'RECEIPT' | 'REMITTANCE';

/** Two-digit Buddhist-era year of an ISO date, e.g. "2026-11-30" → "69". */
export function buddhistYear2(isoDate: string): string {
  return String(Number(isoDate.slice(0, 4)) + 543).slice(-2);
}

/**
 * Formats follow the office's sample forms (File/รูปแบบ*.pdf):
 * invoice and receipt `691100081` = BE year + month + 5-digit monthly run,
 * billing note `001164` = 6-digit run that never resets,
 * remittance `RV-11-0005-69` = month + 4-digit monthly run + BE year.
 */
export const documentNumbering: Record<FinanceDocumentType, {
  monthly: boolean; max: number; format: (run: number, issuedDate: string) => string;
}> = {
  INVOICE: { monthly: true, max: 99_999, format: (run, date) => buddhistYear2(date) + date.slice(5, 7) + pad(run, 5) },
  RECEIPT: { monthly: true, max: 99_999, format: (run, date) => buddhistYear2(date) + date.slice(5, 7) + pad(run, 5) },
  BILLING_NOTE: { monthly: false, max: 999_999, format: (run) => pad(run, 6) },
  REMITTANCE: { monthly: true, max: 9_999, format: (run, date) => `RV-${date.slice(5, 7)}-${pad(run, 4)}-${buddhistYear2(date)}` },
};

function pad(run: number, digits: number) {
  return String(run).padStart(digits, '0');
}

/** Takes the next number inside the caller's transaction, so a rolled-back document frees its number. */
export async function nextFinanceDocumentNo(
  tx: Prisma.TransactionClient, type: FinanceDocumentType, issuedDate: string,
): Promise<string> {
  const rule = documentNumbering[type];
  const period = rule.monthly ? issuedDate.slice(0, 7) : 'ALL';
  const [counter] = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO "FinanceDocumentCounter" ("documentType", "period", "lastNumber")
    VALUES (${type}, ${period}, 1)
    ON CONFLICT ("documentType", "period") DO UPDATE
    SET "lastNumber" = "FinanceDocumentCounter"."lastNumber" + 1
    WHERE "FinanceDocumentCounter"."lastNumber" < ${rule.max}
    RETURNING "lastNumber"
  `;
  if (!counter) throw new ConflictException(`เลขเอกสารประเภทนี้ครบ ${rule.max.toLocaleString('en-US')} ฉบับแล้ว`);
  return rule.format(counter.lastNumber, issuedDate);
}
