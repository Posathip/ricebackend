import {
  BadRequestException, Body, Controller, Get, Header, Headers, Param, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsHash, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/guards/jwt.guard';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceInvoiceService } from './finance-invoice.service';
import { FinanceServiceInvoiceService, type ServiceSourceType } from './finance-service-invoice.service';

class ServiceInvoiceQuery {
  @IsIn(['ANALYSIS', 'HEALTH_CERTIFICATE'])
  sourceType!: ServiceSourceType;

  @IsUUID()
  sourceId!: string;

  @IsUUID()
  companyId!: string;

  /** JOB number whose confirmed Checkweight sets Crop Year tonnes. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99999)
  jobId?: number;
}

class CreateServiceInvoiceDto extends ServiceInvoiceQuery {
  @IsHash('sha256')
  previewVersion!: string;
}

class CreateInvoiceDto {
  @IsUUID()
  requestId!: string;

  @IsHash('sha256')
  previewVersion!: string;
}

class InvoiceJobsQuery {
  @IsISO8601({ strict: true })
  @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/)
  from!: string;

  @IsISO8601({ strict: true })
  @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/)
  to!: string;

  @IsOptional()
  @Matches(/^[1-9]\d{0,4}$/)
  page?: string;

  @IsOptional() @IsString() @MaxLength(120) jobId?: string;
  @IsOptional() @IsString() @MaxLength(120) company?: string;
  @IsOptional() @IsString() @MaxLength(120) payer?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsString() @MaxLength(120) jobType?: string;
}

@Controller('finance')
@UseGuards(JwtAuthGuard, FinanceAdminGuard)
export class FinanceInvoiceController {
  constructor(private readonly invoices: FinanceInvoiceService, private readonly services: FinanceServiceInvoiceService) {}

  @Get('getinvoicejobs')
  @Header('Cache-Control', 'no-store')
  listJobs(@Query() query: InvoiceJobsQuery) {
    if (query.from > query.to) throw new BadRequestException('วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด');
    return this.invoices.listJobs(query.from, query.to, Number(query.page ?? 1), query);
  }

  @Get('previewinvoice')
  async preview(
    @Query('requestId') requestId: string | undefined,
    @Query('jobId') jobId: string | undefined,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    if (requestId && !jobId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      return { data: await this.invoices.preview({ requestID: requestId }) };
    }
    if (!requestId && jobId && /^\d{1,5}$/.test(jobId) && Number(jobId) > 0) {
      return { data: await this.invoices.preview({ jobID: Number(jobId) }) };
    }
    throw new BadRequestException('ระบุเลข JOB หรือรหัสรายการอย่างใดอย่างหนึ่ง');
  }

  @Post('createinvoice')
  async create(
    @Body() dto: CreateInvoiceDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: FastifyRequest & { user: { id: string } },
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    if (key !== `invoice:${dto.requestId}`) throw new BadRequestException('Idempotency-Key ต้องตรงกับ JOB');
    const { data, created } = await this.invoices.issue(dto.requestId, dto.previewVersion, key, request.user.id);
    response.code(created ? 201 : 200);
    return { data };
  }

  @Get('previewserviceinvoice')
  @Header('Cache-Control', 'no-store')
  async previewService(@Query() query: ServiceInvoiceQuery) {
    // The global ValidationPipe validates but does not transform, so query numbers arrive as strings.
    return { data: await this.services.preview({ ...query, jobId: query.jobId === undefined ? undefined : Number(query.jobId) }) };
  }

  @Post('createserviceinvoice')
  async createService(
    @Body() { previewVersion, ...input }: CreateServiceInvoiceDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: FastifyRequest & { user: { id: string } },
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    response.header('Cache-Control', 'no-store');
    if (key !== `service-invoice:${input.sourceType}:${input.sourceId}`) {
      throw new BadRequestException('Idempotency-Key ต้องตรงกับรายการต้นทาง');
    }
    const jobId = input.jobId === undefined ? undefined : Number(input.jobId);
    const { data, created } = await this.services.issue({ ...input, jobId }, previewVersion, key, request.user.id);
    response.code(created ? 201 : 200);
    return { data };
  }

  @Get('getinvoice/:id')
  async getById(@Param('id') id: string, @Res({ passthrough: true }) response: FastifyReply) {
    response.header('Cache-Control', 'no-store');
    return { data: await this.invoices.getById(id) };
  }
}
