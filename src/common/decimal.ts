import { Prisma } from '@prisma/client';

/** Weight / price columns are Decimal(18, 6) since the DB refactor P3 (doc/SPEC-DB-REFACTOR.md). */
export type DecimalValue = Prisma.Decimal;

/** Same as `value || null` was for the old Float columns: 0 and null both become null. */
export function nonZeroOrNull(
  value: Prisma.Decimal | null | undefined,
): Prisma.Decimal | null {
  return value == null || value.isZero() ? null : value;
}

/** Deep-copies a response, turning Prisma Decimals into JSON numbers (Float columns used to serialise as numbers). */
export function decimalsToNumbers<T>(value: T): T {
  if (Prisma.Decimal.isDecimal(value))
    return (value as unknown as Prisma.Decimal).toNumber() as unknown as T;
  if (Array.isArray(value))
    return (value as unknown[]).map((item) =>
      decimalsToNumbers(item),
    ) as unknown as T;
  if (
    value &&
    typeof value === 'object' &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value)
  ) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value))
      out[key] = decimalsToNumbers(item);
    return out as T;
  }
  return value;
}
