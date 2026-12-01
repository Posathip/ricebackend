import {
  BadRequestException,
  ConflictException,
  HttpException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Prisma: a foreign key points at a row that does not exist, or a delete would orphan rows. */
const PRISMA_FOREIGN_KEY_VIOLATION = 'P2003';
/** Prisma: a unique constraint (e.g. certificate register number per type) would be duplicated. */
const PRISMA_UNIQUE_VIOLATION = 'P2002';
export const UNIQUE_MESSAGE = 'ข้อมูลนี้มีอยู่แล้วในระบบ';
export const FOREIGN_KEY_MESSAGE =
  'ข้อมูลอ้างอิงไม่ถูกต้อง หรือข้อมูลนี้ถูกใช้งานอยู่ ลบไม่ได้';
/** PostgreSQL CHECK constraint (allowed status / job type / certificate type values). */
const CHECK_VIOLATION = /violates check constraint|23514/;
export const CHECK_MESSAGE = 'ค่าที่ส่งมาไม่อยู่ในรายการที่ระบบรองรับ';

/**
 * Logs the error with its context and rethrows it as a NestJS HTTP exception.
 * Exceptions that are already HttpExceptions (NotFound, BadRequest, ...) pass through unchanged.
 * Foreign-key violations (e.g. deleting a staff member who still has jobs) become 409,
 * duplicates of a unique value become 409, values outside a CHECK list (unknown status / job type) become 400.
 */
export function rethrowAsHttpException(context: string, error: unknown): never {
  console.error(`[${context}]`, error);
  if (error instanceof HttpException) throw error;
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === PRISMA_FOREIGN_KEY_VIOLATION
  ) {
    throw new ConflictException(FOREIGN_KEY_MESSAGE);
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === PRISMA_UNIQUE_VIOLATION
  ) {
    throw new ConflictException(UNIQUE_MESSAGE);
  }
  if (
    error instanceof Prisma.PrismaClientUnknownRequestError &&
    CHECK_VIOLATION.test(error.message)
  ) {
    throw new BadRequestException(CHECK_MESSAGE);
  }
  const message = error instanceof Error ? error.message : String(error);
  throw new InternalServerErrorException(message);
}
