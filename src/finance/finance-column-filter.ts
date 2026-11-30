import { IsOptional, IsString, MaxLength } from 'class-validator';

export class FinanceDocumentColumnFilters {
  @IsOptional() @IsString() @MaxLength(120) documentNo?: string;
  @IsOptional() @IsString() @MaxLength(120) issued?: string;
  @IsOptional() @IsString() @MaxLength(120) payer?: string;
}

export function containsText(value?: string) {
  return value ? { contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : undefined;
}
