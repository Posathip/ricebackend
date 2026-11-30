import { BadRequestException, Body, Controller, Get, Header, ParseUUIDPipe, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, Equals, IsArray, IsDateString, IsUUID, Matches } from 'class-validator';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceBillingService } from './finance-billing.service';

class CreateBillingNoteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  invoiceIds!: string[];

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dueDate!: string;
}

class ConfirmBillingPaymentDto {
  @IsUUID()
  billingNoteId!: string;

  @Equals('PAID')
  paymentStatus!: 'PAID';
}

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceBillingController {
  constructor(private readonly billing: FinanceBillingService) {}

  @Get('getbillableinvoices')
  async list(
    @Query('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.billing.listBillable(invoiceId) };
  }

  @Get('getcompanybillableinvoices')
  @Header('Cache-Control', 'no-store')
  listByCompany(
    @Query('companyId', ParseUUIDPipe) companyId: string,
    @Query('page') page: string | undefined,
  ) {
    if (page !== undefined && !/^[1-9]\d{0,4}$/.test(page)) throw new BadRequestException('เลขหน้าไม่ถูกต้อง');
    return this.billing.listByCompany(companyId, Number(page ?? 1));
  }

  @Get('getbillingnote')
  @Header('Cache-Control', 'no-store')
  async detail(@Query('id', ParseUUIDPipe) id: string) {
    return { data: await this.billing.getById(id) };
  }

  @Post('createbillingnote')
  async create(
    @Body() dto: CreateBillingNoteDto,
    @Req() request: FastifyRequest & { user: { id: string } },
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    const { data, created } = await this.billing.create(dto.invoiceIds, dto.dueDate, request.user.id);
    response.code(created ? 201 : 200);
    return { data };
  }

  @Put('updatebillingnotepayment')
  async confirmPayment(
    @Body() dto: ConfirmBillingPaymentDto,
    @Req() request: FastifyRequest & { user: { id: string } },
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.billing.confirmPayment(dto.billingNoteId, request.user.id) };
  }
}
