import { BadRequestException, Controller, Get, ParseEnumPipe, ParseUUIDPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceExportService, FinanceExportType } from './finance-export.service';

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceExportController {
  constructor(private readonly documents: FinanceExportService) {}

  @Get('getreceiptreport')
  async getReceiptReport(
    @Query('month') month: string | undefined,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    if (!month || !/^[1-9]\d{3}-(?:0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('ระบุเดือนในรูปแบบ YYYY-MM');
    }
    return { data: await this.documents.getReceiptReport(month) };
  }

  @Get('getdocument')
  async getDocument(
    @Query('id', ParseUUIDPipe) id: string,
    @Query('type', new ParseEnumPipe(FinanceExportType)) type: FinanceExportType,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.documents.getDocument(type, id) };
  }
}
