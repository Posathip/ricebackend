import { Body, Controller, Get, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsEnum, IsOptional, IsUUID, Matches,
} from 'class-validator';
import { FinancePaymentMethod } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceReceiptService } from './finance-receipt.service';

class CreateReceiptDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  invoiceIds?: string[];

  @IsUUID()
  billingNoteId!: string;

  @Matches(/^\d{1,12}(?:\.\d{1,2})?$/)
  amount!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  receivedDate!: string;

  @IsEnum(FinancePaymentMethod)
  paymentMethod!: FinancePaymentMethod;
}

class RemitReceiptsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  receiptIds!: string[];
}

type SignedRequest = FastifyRequest & { user: { id: string } };

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceReceiptController {
  constructor(private readonly receipts: FinanceReceiptService) {}

  @Get('getreceiptableinvoices')
  async receiptable(
    @Query('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Query('billingNoteId', new ParseUUIDPipe({ optional: true })) billingNoteId: string | undefined,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.receipts.receiptable(invoiceId, billingNoteId) };
  }

  @Post('createreceipt')
  async issue(
    @Body() dto: CreateReceiptDto, @Req() request: SignedRequest,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    const { data, created } = await this.receipts.issue(dto, request.user.id);
    response.code(created ? 201 : 200);
    return { data };
  }

  @Get('getremittablereceipts')
  async remittable(
    @Query('receiptId', ParseUUIDPipe) receiptId: string,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.receipts.remittable(receiptId) };
  }

  @Post('createremittance')
  async remit(
    @Body() dto: RemitReceiptsDto, @Req() request: SignedRequest,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    const { data, created } = await this.receipts.remit(dto.receiptIds, request.user.id);
    response.code(created ? 201 : 200);
    return { data };
  }
}
