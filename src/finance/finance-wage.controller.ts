import { BadRequestException, Body, Controller, Get, Header, Headers, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsString, IsUUID, Matches } from 'class-validator';
import type { FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceWageService } from './finance-wage.service';

class CreateAdvanceDto {
  @IsUUID() staffId: string;
  @IsString() @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/) date: string;
  @IsString() @Matches(/^\d{1,9}(?:\.\d{1,2})?$/) amount: string;
}

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceWageController {
  constructor(private readonly wages: FinanceWageService) {}

  @Get('getwages')
  @Header('Cache-Control', 'no-store')
  async getWages(@Query('month') month: string, @Query('period') period: string) {
    if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) || (period !== '1' && period !== '2')) {
      throw new BadRequestException('ระบุเดือน YYYY-MM และงวด 1 หรือ 2');
    }
    return { data: await this.wages.getReport(month, period === '1' ? 1 : 2) };
  }

  @Get('getadvances')
  @Header('Cache-Control', 'no-store')
  async getAdvances(@Query('staffId', ParseUUIDPipe) staffId: string) {
    return { data: await this.wages.getAdvances(staffId) };
  }

  @Post('createadvance')
  @Header('Cache-Control', 'no-store')
  async createAdvance(
    @Body() dto: CreateAdvanceDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: FastifyRequest & { user: { id: string } },
  ) {
    if (!key || !/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw new BadRequestException('Idempotency-Key ไม่ถูกต้อง');
    return { data: await this.wages.createAdvance(dto, key, request.user.id) };
  }
}
