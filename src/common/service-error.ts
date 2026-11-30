import { ConflictException, HttpException, InternalServerErrorException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Prisma: a foreign key points at a row that does not exist, or a delete would orphan rows. */
const PRISMA_FOREIGN_KEY_VIOLATION = 'P2003';
export const FOREIGN_KEY_MESSAGE = 'ข้อมูลอ้างอิงไม่ถูกต้อง หรือข้อมูลนี้ถูกใช้งานอยู่ ลบไม่ได้';

/**
 * Logs the error with its context and rethrows it as a NestJS HTTP exception.
 * Exceptions that are already HttpExceptions (NotFound, BadRequest, ...) pass through unchanged.
 * Foreign-key violations (e.g. deleting a staff member who still has jobs) become 409.
 */
export function rethrowAsHttpException(context: string, error: unknown): never {
  console.error(`[${context}]`, error);
  if (error instanceof HttpException) throw error;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === PRISMA_FOREIGN_KEY_VIOLATION) {
    throw new ConflictException(FOREIGN_KEY_MESSAGE);
  }
  const message = error instanceof Error ? error.message : String(error);
  throw new InternalServerErrorException(message);
}
