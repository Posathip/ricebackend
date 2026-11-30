import { BadRequestException, Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceExportType } from './finance-export.service';
import { FinanceRegisterService } from './finance-register.service';
import { FinanceDocumentColumnFilters } from './finance-column-filter';

class RegisterQuery extends FinanceDocumentColumnFilters {
  @IsOptional() @Matches(/^[1-9]\d{0,4}$/) page?: string;
  @IsEnum(FinanceExportType) type: FinanceExportType;
  @IsOptional() @IsUUID() companyId?: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsIn(['PAID', 'UNPAID', 'REMITTED', 'PENDING']) status?: string;
}

export type SourceType = 'ANALYSIS' | 'HEALTH_CERTIFICATE';
class QueueQuery {
  @IsOptional() @Matches(/^[1-9]\d{0,4}$/) page?: string;
  @IsIn(['ANALYSIS', 'HEALTH_CERTIFICATE']) sourceType: SourceType;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  @IsOptional() @IsString() @MaxLength(120) certificateType?: string;
}

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceRegisterController {
  constructor(private readonly register: FinanceRegisterService) {}

  @Get('getdocuments')
  @Header('Cache-Control', 'no-store')
  history(@Query() query: RegisterQuery) {
    if (query.from && query.to && query.from > query.to) throw new BadRequestException('ช่วงวันที่ไม่ถูกต้อง');
    const statuses: Record<FinanceExportType, string[]> = {
      INVOICE: ['PAID', 'UNPAID'], BILLING_NOTE: ['PAID', 'UNPAID'], RECEIPT: ['REMITTED', 'PENDING'], REMITTANCE: [],
    };
    if (query.status && !statuses[query.type].includes(query.status)) throw new BadRequestException('สถานะไม่ตรงกับประเภทเอกสาร');
    return this.register.history(query);
  }

  @Get('getbillingsources')
  @Header('Cache-Control', 'no-store')
  queue(@Query() query: QueueQuery) {
    return this.register.queue(query.sourceType, Number(query.page ?? 1), query);
  }
}
