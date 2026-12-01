import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FinanceInvoice, Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { inspectionFee, noLoadingFee, totalsOf, vatRate } from './finance-fee';
import { financeDate, nextFinanceDocumentNo } from './finance-number';
import { containsText } from './finance-column-filter';

export const invoiceRelations = {
  billingLine: { include: { billingNote: true } },
  receiptAllocation: { include: { receipt: { include: { remittanceLine: { include: { remittance: true } } } } } },
} as const;
export const weightFields = {
  descriptions: { select: { descriptionID: true } },
  validate_Check_Weight: { select: { descriptionID: true, status: true, totalNetWeight: true } },
} satisfies Prisma.RequestSelect;
const jobPricingFields = {
  jobID: true, jobName: true, payer: true, status: true, shippingDateTime: true,
  descriptions: weightFields.descriptions,
  validate_Check_Weight: {
    select: { ...weightFields.validate_Check_Weight.select, vehicleName: true, certificate: { select: { certNo: true } } },
  },
} satisfies Prisma.RequestSelect;
const uniqueSorted = <T extends string | number>(values: (T | null | undefined)[]) =>
  [...new Set(values.filter((value): value is T => value != null && value !== ''))].sort();
export const payerFields = {
  companyID: true, companyNameTH: true, customerCode: true, membershipStatus: true,
  billingAddress: true, billingTaxId: true, billingBranch: true,
} satisfies Prisma.CompanySelect;
type PriceableJob = Prisma.RequestGetPayload<{ select: typeof jobPricingFields }>;
type WeighedJob = Prisma.RequestGetPayload<{ select: typeof weightFields }>;
export type InvoicePayer = Prisma.CompanyGetPayload<{ select: typeof payerFields }>;
const jobDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', dateStyle: 'short' });

const noLoadingJob = 'งดบรรทุก';

/** Confirmed net weight in kg when every description has one confirmed Checkweight, else null. */
export function confirmedWeightKg(job: WeighedJob): Prisma.Decimal | null {
  const { descriptions, validate_Check_Weight: weights } = job;
  const ids = new Set(weights.map((weight) => weight.descriptionID));
  if (!descriptions.length || weights.length !== descriptions.length ||
    descriptions.some((item) => !ids.has(item.descriptionID)) ||
    weights.some((item) => !item.status || item.totalNetWeight == null || !item.totalNetWeight.isFinite() || item.totalNetWeight.lte(0))) {
    return null;
  }
  return weights.reduce((sum, item) => sum.plus(item.totalNetWeight!), new Prisma.Decimal(0));
}

function jobBlockReason(job: PriceableJob): string | null {
  if (job.status !== 'completed' || !job.jobID || (job.jobName !== 'Checkweight' && job.jobName !== noLoadingJob)) {
    return 'รอบนี้รองรับเฉพาะ JOB ตรวจข้าวและงดบรรทุกที่จ่ายงานแล้ว';
  }
  if (job.jobName === 'Checkweight' && !confirmedWeightKg(job)) return 'ข้อมูล Checkweight จริงของ JOB ยังไม่ครบ';
  return job.payer?.trim() ? null : 'ยังไม่ระบุบริษัทผู้ชำระของ JOB';
}

export function hasCompletePayer(payers: InvoicePayer[]): boolean {
  const payer = payers[0];
  return payers.length === 1 && Boolean(payer.membershipStatus && payer.customerCode &&
    payer.billingAddress && payer.billingTaxId && payer.billingBranch);
}

export const payerBlockReason = 'ข้อมูลบริษัทผู้ชำระหรือสถานะสมาชิกยังไม่ครบ';
export type InvoiceWithBilling = FinanceInvoice & Partial<Prisma.FinanceInvoiceGetPayload<{ include: typeof invoiceRelations }>>;

@Injectable()
export class FinanceInvoiceService {
  constructor(private readonly prisma: PrismaService) {}

  async listJobs(from: string, to: string, page: number, filters: {
    jobId?: string; company?: string; payer?: string; location?: string; jobType?: string;
  } = {}) {
    const limit = 25;
    const start = new Date(from + 'T00:00:00+07:00');
    const end = new Date(to + 'T00:00:00+07:00');
    end.setUTCDate(end.getUTCDate() + 1);
    const where = {
      jobID: filters.jobId ? (/^\d{1,5}$/.test(filters.jobId) ? Number(filters.jobId) : -1) : { not: null },
      shippingDateTime: { gte: start, lt: end },
      companyName: containsText(filters.company),
      payer: containsText(filters.payer),
      surveyLocateNameThai: containsText(filters.location),
      jobName: filters.jobType ? { equals: filters.jobType, mode: 'insensitive' as const } : undefined,
    };
    const [jobs, total] = await this.prisma.$transaction([
      this.prisma.request.findMany({
        where, skip: (page - 1) * limit, take: limit, orderBy: [{ shippingDateTime: 'desc' }, { jobID: 'desc' }],
        select: {
          ...jobPricingFields, requestID: true, shippingDateTime: true, companyName: true, surveyLocateNameThai: true,
          financeInvoice: { select: { id: true, documentNo: true } },
        },
      }),
      this.prisma.request.count({ where }),
    ]);
    const checks = jobs.map((job) => job.financeInvoice ? null : jobBlockReason(job));
    const names = [...new Set(jobs.flatMap((job, index) => !job.financeInvoice && !checks[index] ? [job.payer!.trim()] : []))];
    const payers = names.length ? await this.prisma.company.findMany({ where: { companyNameTH: { in: names } }, select: payerFields }) : [];
    const payersByName = new Map<string, InvoicePayer[]>();
    for (const payer of payers) {
      const group = payersByName.get(payer.companyNameTH) ?? [];
      group.push(payer);
      payersByName.set(payer.companyNameTH, group);
    }
    const data = jobs.map((job, index) => {
      const documentNo = job.financeInvoice?.documentNo ?? null;
      const reason = documentNo ? null : checks[index] ??
        (hasCompletePayer(payersByName.get(job.payer?.trim() ?? '') ?? []) ? null : payerBlockReason);
      return {
        requestId: job.requestID, jobId: job.jobID!, date: jobDay.format(job.shippingDateTime),
        company: job.companyName, payer: job.payer, location: job.surveyLocateNameThai, jobType: job.jobName,
        invoiceId: job.financeInvoice?.id ?? null,
        documentNo, status: documentNo ? 'ISSUED' : reason ? 'PENDING' : 'READY', reason,
      };
    });
    return { data, meta: { page, limit, total } };
  }

  async preview(where: Prisma.RequestWhereUniqueInput) {
    const request = await this.loadJob(this.prisma, where);
    if (request.financeInvoice) return { kind: 'ISSUED' as const, invoice: this.view(request.financeInvoice) };
    return { kind: 'PREVIEW' as const, ...await this.price(this.prisma, request) };
  }

  async getById(id: string) {
    const invoice = await this.prisma.financeInvoice.findUnique({ where: { id }, include: invoiceRelations });
    if (!invoice) throw new NotFoundException('ไม่พบใบแจ้งหนี้');
    return this.view(invoice);
  }

  async issue(requestId: string, previewVersion: string, idempotencyKey: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      // Lock the shared JOB before checking whether another operator already issued it.
      await tx.$queryRaw`SELECT "requestID" FROM "Request" WHERE "requestID" = ${requestId} FOR UPDATE`;
      const request = await this.loadJob(tx, { requestID: requestId });
      if (request.financeInvoice) {
        if (request.financeInvoice.previewVersion !== previewVersion) {
          throw new ConflictException({
            message: 'JOB นี้ออกใบแจ้งหนี้แล้ว',
            invoiceId: request.financeInvoice.id,
          });
        }
        return { data: this.view(request.financeInvoice), created: false };
      }

      // Prevent a weight edit between pricing and persisting an issued document.
      await tx.$queryRaw`SELECT "checkWeightID" FROM "validate_Check_Weight"
        WHERE "requestID" = ${requestId} FOR SHARE`;
      const locked = await this.loadJob(tx, { requestID: requestId });
      const { version, ...snapshot } = await this.price(tx, locked);
      if (version !== previewVersion) throw new ConflictException('ข้อมูลเปลี่ยนแล้ว กรุณาตรวจยอดอีกครั้ง');

      const issuedDate = financeDate();
      const documentNo = await nextFinanceDocumentNo(tx, 'INVOICE', issuedDate);
      const invoice = await tx.financeInvoice.create({
        data: { requestId, previewVersion, idempotencyKey, documentNo, issuedDate, issuedBy: actorId, snapshot },
      });
      return { data: this.view(invoice), created: true };
    });
    if (result.created) Logger.log({ invoiceId: result.data.id, requestId, actorId }, FinanceInvoiceService.name);
    return result;
  }

  private async loadJob(db: Prisma.TransactionClient, where: Prisma.RequestWhereUniqueInput) {
    const request = await db.request.findUnique({
      where,
      select: {
        ...jobPricingFields, requestID: true, specialJob: true,
        financeInvoice: { include: invoiceRelations },
      },
    });
    if (!request) throw new NotFoundException('ไม่พบ JOB');
    return request;
  }

  private async price(db: Prisma.TransactionClient, request: Awaited<ReturnType<FinanceInvoiceService['loadJob']>>) {
    const reason = jobBlockReason(request);
    if (reason) throw new ConflictException(reason);
    const companies = await db.company.findMany({
      where: { companyNameTH: request.payer!.trim() },
      take: 2, select: payerFields,
    });
    if (!hasCompletePayer(companies)) throw new ConflictException(payerBlockReason);
    const payer = companies[0];

    // A no-load JOB counts as one shift; continuation shifts are not billed separately here.
    const weightKg = request.jobName === noLoadingJob ? null : confirmedWeightKg(request)!;
    const tonnes = weightKg?.div(1000) ?? null;
    const line = tonnes ? inspectionFee(tonnes, payer.membershipStatus === 'MEMBER') : noLoadingFee();
    const snapshot = {
      sourceType: 'JOB',
      requestId: request.requestID,
      jobId: request.jobID,
      // Bangkok date of the inspection appointment; its BE year is printed after the JOB number.
      jobDate: jobDay.format(request.shippingDateTime),
      specialJob: request.specialJob,
      payer,
      // Printed on the debit note: Q&W certificate numbers and vessels of the weighed lots.
      certificateNos: uniqueSorted(request.validate_Check_Weight.map((row) => row.certificate?.certNo)),
      vessels: uniqueSorted(request.validate_Check_Weight.map((row) => row.vehicleName?.trim())),
      weightKg: weightKg?.toString() ?? null,
      tonnes: tonnes?.toString() ?? null,
      billingUnit: tonnes ? line.unit === 'ตัน' ? 'TONNE' : 'JOB' : 'WORK',
      rate: line.rate,
      vatRate,
      lines: [line],
      totals: totalsOf([line]),
    };
    return { ...snapshot, version: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') };
  }

  view(invoice: InvoiceWithBilling) {
    const note = invoice.billingLine?.billingNote;
    const receipt = invoice.receiptAllocation?.receipt;
    const remittance = receipt?.remittanceLine?.remittance;
    return {
      id: invoice.id,
      billingStatus: note ? 'BILLED' as const : 'NOT_BILLED' as const,
      paymentStatus: note?.paidAt || receipt ? 'PAID' as const : 'UNPAID' as const,
      receipt: receipt ? {
        id: receipt.id, documentNo: receipt.documentNo, paymentMethod: receipt.paymentMethod,
        remittanceStatus: remittance ? 'REMITTED' as const : 'PENDING' as const,
        remittance: remittance ? { id: remittance.id, documentNo: remittance.documentNo } : null,
      } : null,
      billingNote: note ? { id: note.id, documentNo: note.documentNo, dueDate: note.dueDate } : null,
      documentNo: invoice.documentNo,
      previewVersion: invoice.previewVersion,
      issuedDate: invoice.issuedDate,
      snapshot: invoice.snapshot,
    };
  }
}
