import { Prisma } from '@prisma/client';

export function inspectionJobValue(tonnes: Prisma.Decimal) {
  return Prisma.Decimal.max(80, tonnes.mul('0.75'));
}

export function allocateWagePool(total: Prisma.Decimal, workByStaff: ReadonlyMap<string, number>) {
  const totalWork = [...workByStaff.values()].reduce((sum, count) => sum + count, 0);
  if (totalWork === 0) return null;

  const totalCents = total.mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  const shares = [...workByStaff.entries()].map(([staffId, work]) => {
    const exactCents = totalCents.mul(work).div(totalWork);
    const cents = exactCents.floor();
    return { staffId, cents, remainder: exactCents.minus(cents) };
  });
  shares.sort((left, right) => right.remainder.cmp(left.remainder) || left.staffId.localeCompare(right.staffId));
  const centsRemaining = totalCents.minus(shares.reduce((sum, share) => sum.plus(share.cents), new Prisma.Decimal(0))).toNumber();
  return {
    ratePerWork: totalCents.div(100).div(totalWork).toFixed(6),
    byStaff: new Map(shares.map((share, index) => [
      share.staffId, share.cents.plus(index < centsRemaining ? 1 : 0).div(100).toFixed(2),
    ])),
  };
}
