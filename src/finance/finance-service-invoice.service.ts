import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { FinanceInvoiceSource, Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { certificateRate, cropYearFee, FeeLine, feeLine, healthCertificateFee, totalsOf, vatRate } from './finance-fee';
import {
  confirmedWeightKg, FinanceInvoiceService, hasCompletePayer, invoiceRelations, payerBlockReason, payerFields, weightFields,
} from './finance-invoice.service';
import { financeDate, nextFinanceDocumentNo } from './finance-number';

export type ServiceSourceType = 'ANALYSIS' | 'HEALTH_CERTIFICATE';
export interface ServiceInvoiceInput {
  sourceType: ServiceSourceType;
  sourceId: string;
  companyId: string;
  /** JOB number whose confirmed Checkweight sets the tonnes of a Crop Year certificate. */
  jobId?: number;
}

const analysisFields = {
  orderBillID: true, status: true,
  physicalAnalyses: { orderBy: { physicalAnalysisID: 'asc' }, select: { orderNo: true, totalPrice: true } },
  extraInvoices: { orderBy: { extraInvoiceID: 'asc' }, select: { orderNo: true, numberSample: true, pricePerUnit: true, totalPrice: true } },
  sellingLiquids: {
    orderBy: { sellingLiquidsID: 'asc' },
    select: {
      orderNo: true, numberNo1: true, pricePerUnitNo1: true, totalPriceNo1: true,
      numberNo2: true, pricePerUnitNo2: true, totalPriceNo2: true,
    },
  },
} satisfies Prisma.orderBillSelect;
type AnalysisBill = Prisma.orderBillGetPayload<{ select: typeof analysisFields }>;

const bangkokDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', dateStyle: 'short' });
const missingPrice = 'รายการงานวิเคราะห์ยังไม่มีราคาครบ';

/** The invoice column that points at a service source row. */
export function serviceSourceKey(sourceType: string, sourceId: string): { orderBillId: string } | { certificateRegisterId: string } {
  return sourceType === 'ANALYSIS' ? { orderBillId: sourceId } : { certificateRegisterId: sourceId };
}

function money(decimal: Prisma.Decimal | null): string {
  const value = decimal == null ? null : decimal.toNumber();
  if (value == null || !Number.isFinite(value) || value < 0) throw new ConflictException(missingPrice);
  return String(value);
}

function analysisLines(bill: AnalysisBill): FeeLine[] {
  const lines = [
    ...bill.physicalAnalyses.map((row) => feeLine('วิเคราะห์ทางกายภาพ/เคมี', 1, 'รายการ', money(row.totalPrice), money(row.totalPrice))),
    ...bill.extraInvoices.map((row) =>
      feeLine('ตรวจตัวอย่างข้าว', money(row.numberSample), 'ตัวอย่าง', money(row.pricePerUnit), money(row.totalPrice))),
    ...bill.sellingLiquids.flatMap((row) => [
      [row.numberNo1, row.pricePerUnitNo1, row.totalPriceNo1],
      [row.numberNo2, row.pricePerUnitNo2, row.totalPriceNo2],
    ].filter(([count]) => count != null && count.gt(0))
      .map(([count, rate, total]) => feeLine('จำหน่ายน้ำยา', money(count), 'หน่วย', money(rate), money(total)))),
  ];
  if (!lines.length) throw new ConflictException(missingPrice);
  return lines;
}

@Injectable()
export class FinanceServiceInvoiceService {
  constructor(private readonly prisma: PrismaService, private readonly invoices: FinanceInvoiceService) {}

  async preview(input: ServiceInvoiceInput) {
    const issued = await this.findIssued(this.prisma, input);
    if (issued) return { kind: 'ISSUED' as const, invoice: this.invoices.view(issued) };
    return { kind: 'PREVIEW' as const, ...await this.price(this.prisma, input) };
  }

  async issue(input: ServiceInvoiceInput, previewVersion: string, idempotencyKey: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      // Serialize issuers of the same source row; the unique orderBillId / certificateRegisterId is the final guard.
      if (input.sourceType === 'ANALYSIS') {
        await tx.$queryRaw`SELECT "orderBillID" FROM "orderBill" WHERE "orderBillID" = ${input.sourceId} FOR UPDATE`;
      } else {
        await tx.$queryRaw`SELECT "entireCertificateID" FROM "entireCertificate" WHERE "entireCertificateID" = ${input.sourceId} FOR UPDATE`;
      }
      const issued = await this.findIssued(tx, input);
      if (issued) {
        if (issued.previewVersion !== previewVersion) {
          throw new ConflictException({ message: 'รายการนี้ออกใบแจ้งหนี้แล้ว', invoiceId: issued.id });
        }
        return { data: this.invoices.view(issued), created: false };
      }
      if (input.jobId) {
        await tx.$queryRaw`SELECT "checkWeightID" FROM "validate_Check_Weight" WHERE "jobID" = ${input.jobId} FOR SHARE`;
      }
      const { version, ...snapshot } = await this.price(tx, input);
      if (version !== previewVersion) throw new ConflictException('ข้อมูลเปลี่ยนแล้ว กรุณาตรวจยอดอีกครั้ง');

      const issuedDate = financeDate();
      const documentNo = await nextFinanceDocumentNo(tx, 'INVOICE', issuedDate);
      const invoice = await tx.financeInvoice.create({
        data: {
          sourceType: input.sourceType as FinanceInvoiceSource, ...serviceSourceKey(input.sourceType, input.sourceId),
          previewVersion, idempotencyKey, documentNo, issuedDate, issuedBy: actorId, snapshot,
        },
      });
      return { data: this.invoices.view(invoice), created: true };
    });
    if (result.created) {
      Logger.log({ invoiceId: result.data.id, sourceType: input.sourceType, sourceId: input.sourceId, actorId }, FinanceServiceInvoiceService.name);
    }
    return result;
  }

  private findIssued(db: Prisma.TransactionClient, input: ServiceInvoiceInput) {
    return db.financeInvoice.findUnique({
      where: serviceSourceKey(input.sourceType, input.sourceId),
      include: invoiceRelations,
    });
  }

  private async price(db: Prisma.TransactionClient, input: ServiceInvoiceInput) {
    const [payer, source] = await Promise.all([
      db.company.findUnique({ where: { companyID: input.companyId }, select: payerFields }),
      input.sourceType === 'ANALYSIS' ? this.analysisSource(db, input.sourceId) : this.certificateSource(db, input),
    ]);
    if (!payer) throw new NotFoundException('ไม่พบบริษัทผู้ชำระ');
    if (!hasCompletePayer([payer])) throw new ConflictException(payerBlockReason);

    const snapshot = {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      ...source,
      specialJob: null,
      payer,
      vatRate,
      totals: totalsOf(source.lines),
    };
    return { ...snapshot, version: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') };
  }

  private async analysisSource(db: Prisma.TransactionClient, id: string) {
    const bill = await db.orderBill.findUnique({ where: { orderBillID: id }, select: analysisFields });
    if (!bill) throw new NotFoundException('ไม่พบรายการงานวิเคราะห์');
    if (bill.status !== 'complete') throw new ConflictException('รายการงานวิเคราะห์ยังไม่ส่งฝ่ายการเงิน');
    const reference = bill.physicalAnalyses[0]?.orderNo ?? bill.extraInvoices[0]?.orderNo ?? bill.sellingLiquids[0]?.orderNo ?? null;
    return { reference, certificateType: null, requestId: null, jobId: null, jobDate: null, weightKg: null, tonnes: null, lines: analysisLines(bill) };
  }

  private async certificateSource(db: Prisma.TransactionClient, input: ServiceInvoiceInput) {
    const certificate = await db.entireCertificate.findUnique({
      where: { entireCertificateID: input.sourceId },
      select: { orderbillNo: true, certificateType: true, statusAccounting: true },
    });
    if (!certificate) throw new NotFoundException('ไม่พบรายการใบรับรอง');
    if (!certificate.statusAccounting) throw new ConflictException('ใบรับรองยังไม่ส่งฝ่ายการเงิน');
    if (!certificateRate(certificate.certificateType)) throw new ConflictException('ยังไม่มีอัตราสำหรับใบรับรองประเภทนี้');
    const base = { reference: certificate.orderbillNo?.toString() ?? null, certificateType: certificate.certificateType };
    if (certificate.certificateType !== 'CY') {
      return { ...base, requestId: null, jobId: null, jobDate: null, weightKg: null, tonnes: null, lines: [healthCertificateFee()] };
    }

    if (!input.jobId) throw new ConflictException('Crop Year ต้องเลือก JOB ที่ยืนยันน้ำหนัก Checkweight แล้ว');
    const job = await db.request.findUnique({
      where: { jobID: input.jobId }, select: { requestID: true, jobID: true, shippingDateTime: true, ...weightFields },
    });
    if (!job?.jobID) throw new NotFoundException('ไม่พบ JOB');
    const weightKg = confirmedWeightKg(job);
    if (!weightKg) throw new ConflictException('ข้อมูล Checkweight จริงของ JOB ยังไม่ครบ');
    const tonnes = weightKg.div(1000);
    return {
      ...base, requestId: job.requestID, jobId: job.jobID, jobDate: bangkokDay.format(job.shippingDateTime), weightKg: weightKg.toString(), tonnes: tonnes.toString(),
      lines: [cropYearFee(tonnes)],
    };
  }
}
