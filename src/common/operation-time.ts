import { BadRequestException } from '@nestjs/common';

const bangkokDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const bangkokDateKey = (date: Date) => bangkokDay.format(date);
const halfHourMs = 30 * 60 * 1000;
const explicitOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export function parseOperationTime(value: string): Date {
  const time = new Date(value);
  // Bangkok is UTC+07:00, so half-hour boundaries align with UTC.
  if (!explicitOffset.test(value) || time.getTime() % halfHourMs !== 0) {
    throw new BadRequestException('Operation time must include an offset and fall on the hour or half hour');
  }
  return time;
}

export function assertOperationTimeRange(start?: Date | null, stop?: Date | null): void {
  if (!start || !stop) return;
  if (stop < start) {
    throw new BadRequestException('stopTimeOperation must not be earlier than startTimeOperation');
  }
  if (bangkokDateKey(start) !== bangkokDateKey(stop)) {
    throw new BadRequestException('Operation times must be on the same day in Asia/Bangkok');
  }
}
