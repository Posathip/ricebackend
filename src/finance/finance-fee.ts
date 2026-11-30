import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);

// A type alias (not an interface) so it stays assignable to Prisma JSON input.
export type FeeLine = {
  label: string;
  quantity: string;
  unit: string;
  rate: string;
  subtotal: string;
  vat: string;
  total: string;
};

export const vatRate = '7.00';
const vatFactor = D('0.07');

/** Builds a priced line. Blocks issuing when an amount needs rounding, because the rounding rule is not agreed yet. */
export function feeLine(label: string, quantity: Prisma.Decimal.Value, unit: string, rate: Prisma.Decimal.Value, subtotal: Prisma.Decimal.Value): FeeLine {
  const base = D(subtotal);
  const vat = base.mul(vatFactor);
  if (base.isNegative() || base.decimalPlaces() > 2 || vat.decimalPlaces() > 2) {
    throw new ConflictException('ยอดมีเศษเกินสองตำแหน่ง กรุณายืนยันกติกาปัดเศษก่อนออกใบแจ้งหนี้');
  }
  return {
    label, quantity: D(quantity).toString(), unit, rate: D(rate).toFixed(2),
    subtotal: base.toFixed(2), vat: vat.toFixed(2), total: base.plus(vat).toFixed(2),
  };
}

export function totalsOf(lines: FeeLine[]) {
  const sum = (field: 'subtotal' | 'vat' | 'total') =>
    lines.reduce((total, line) => total.plus(line[field]), D(0)).toFixed(2);
  return { subtotal: sum('subtotal'), vat: sum('vat'), total: sum('total') };
}

/** Inspection fee by membership: up to 120 t flat 300/600, above that 2.50/5 per tonne. */
export function inspectionFee(tonnes: Prisma.Decimal, member: boolean) {
  const flat = tonnes.lte(120);
  const rate = D(flat ? member ? 300 : 600 : member ? '2.50' : 5);
  return flat
    ? feeLine('ค่าธรรมเนียมตรวจข้าว', 1, 'งาน', rate, rate)
    : feeLine('ค่าธรรมเนียมตรวจข้าว', tonnes, 'ตัน', rate, rate.mul(tonnes));
}

/** A no-load JOB pays the checker 80 per shift but bills the customer 60 per shift instead of the membership fee. */
export const noLoadingRatePerWork = '60.00';
export function noLoadingFee(workCount = 1) {
  return feeLine('ค่าบริการงดบรรทุก', workCount, 'แรง', noLoadingRatePerWork, D(noLoadingRatePerWork).mul(workCount));
}

/** Reference rates by entireCertificate.certificateType. Types without a rate cannot be invoiced yet. */
export function certificateRate(type: string | null) {
  if (type === 'CY') return { amount: '500.00', throughTonnes: 100, perTonneAbove: '5.00' };
  if (type === 'PH') return { amount: '300.00', throughTonnes: null, perTonneAbove: null };
  return null;
}

export function cropYearFee(tonnes: Prisma.Decimal) {
  return tonnes.lte(100)
    ? feeLine('Certificate of Crop Year', 1, 'ชุด', 500, 500)
    : feeLine('Certificate of Crop Year', tonnes, 'ตัน', 5, tonnes.mul(5));
}

export function healthCertificateFee(sets = 1) {
  return feeLine('Health Certificate', sets, 'ชุด', 300, D(300).mul(sets));
}
