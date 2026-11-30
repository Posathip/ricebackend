import { Body, Controller, Get, Header, ParseUUIDPipe, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { UpdateCompanyBillingDto, UpdateStaffFundDto } from './finance-master-data.dto';
import { FinanceMasterDataService } from './finance-master-data.service';

type SignedRequest = FastifyRequest & { user: { id: string } };

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceMasterDataController {
  constructor(private readonly master: FinanceMasterDataService) {}

  @Get('getcompanybilling')
  @Header('Cache-Control', 'no-store')
  async getCompanyBilling(@Query('id', ParseUUIDPipe) id: string) {
    return { data: await this.master.getCompanyBilling(id) };
  }

  @Put('updatecompanybilling')
  @Header('Cache-Control', 'no-store')
  async updateCompanyBilling(
    @Query('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCompanyBillingDto, @Req() request: SignedRequest,
  ) {
    return { data: await this.master.updateCompanyBilling(id, dto, request.user.id) };
  }

  @Get('getstafffund')
  @Header('Cache-Control', 'no-store')
  async getStaffFund(@Query('id', ParseUUIDPipe) id: string) {
    return { data: await this.master.getStaffFund(id) };
  }

  @Put('updatestafffund')
  @Header('Cache-Control', 'no-store')
  async updateStaffFund(
    @Query('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStaffFundDto, @Req() request: SignedRequest,
  ) {
    return { data: await this.master.updateStaffFund(id, dto, request.user.id) };
  }
}
