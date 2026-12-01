import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { FinanceInvoice, FinancePaymentMethod, Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import type { FeeLine } from './finance-fee';
import { buddhistYear2 } from './finance-number';

export enum FinanceExportType {
  INVOICE = 'INVOICE',
  BILLING_NOTE = 'BILLING_NOTE',
  RECEIPT = 'RECEIPT',
  REMITTANCE = 'REMITTANCE',
}

interface Totals {
  subtotal: string;
  vat: string;
  total: string;
}

interface Payer {
  companyNameTH: string;
  customerCode: string;
  billingAddress: string;
  billingTaxId: string;
  billingBranch: string;
}

interface InvoiceSnapshot {
  sourceType?: 'JOB' | 'ANALYSIS' | 'HEALTH_CERTIFICATE';
  certificateType?: string | null;
  certificateNos?: number[];
  vessels?: string[];
  payer: Payer;
  jobId: number | null;
  /** Bangkok appointment date; older snapshots lack it and use the issue date instead. */
  jobDate?: string | null;
  reference?: string | null;
  specialJob?: string | null;
  tonnes: string | null;
  rate: string;
  billingUnit: 'JOB' | 'TONNE' | 'WORK';
  vatRate: string;
  totals: Totals;
  /** Written since phase 7; older JOB invoices only have rate and billingUnit. */
  lines?: FeeLine[];
}

interface ExportLine extends Totals {
  reference: string;
  date: string;
  label?: string;
  quantity?: string;
  unit?: string;
  rate?: string;
  method?: FinancePaymentMethod;
}

export interface FinanceExportDocument {
  type: FinanceExportType;
  documentNo: string;
  issuedDate: string;
  payer?: Payer;
  sourceType?: 'JOB' | 'ANALYSIS' | 'HEALTH_CERTIFICATE';
  /** Certificate type (e.g. CY, PH) of a certificate service invoice. */
  certificateType?: string;
  /** Certificate or analysis number of a service invoice. */
  reference?: string;
  /** Q&W certificate numbers of a JOB invoice, comma separated. */
  certificateNos?: string;
  vessel?: string;
  jobNo?: string;
  tonnes?: string;
  vatRate?: string;
  dueDate?: string;
  receivedDate?: string;
  receiptIssuedDate?: string;
  billingNoteNo?: string;
  paymentMethod?: FinancePaymentMethod;
  methodTotals?: Partial<Record<FinancePaymentMethod, string>>;
  totals: Totals;
  lines: ExportLine[];
}

export interface FinanceReceiptReport {
  month: string;
  rows: {
    id: string;
    documentNo: string;
    issuedDate: string;
    receivedDate: string;
    payerName: string;
    customerCode: string;
    paymentMethod: FinancePaymentMethod;
    remittanceStatus: 'PENDING' | 'REMITTED';
    totals: Totals;
  }[];
  totals: Totals;
}

function snapshot(invoice: FinanceInvoice): InvoiceSnapshot {
  return invoice.snapshot as unknown as InvoiceSnapshot;
}

function sum(lines: Totals[], field: keyof Totals): string {
  return lines.reduce((total, line) => total.plus(line[field]), new Prisma.Decimal(0)).toFixed(2);
}

function totalsFor(lines: Totals[]): Totals {
  return { subtotal: sum(lines, 'subtotal'), vat: sum(lines, 'vat'), total: sum(lines, 'total') };
}

function invoiceLine(invoice: FinanceInvoice): ExportLine {
  return { reference: invoice.documentNo, date: invoice.issuedDate, ...snapshot(invoice).totals };
}

function receiptLines(allocations: { invoice: FinanceInvoice; amount: Prisma.Decimal }[]): ExportLine[] {
  return allocations.map(({ invoice, amount }) => ({ ...invoiceLine(invoice), total: amount.toFixed(2) }));
}

@Injectable()
export class FinanceExportService {
  constructor(private readonly prisma: PrismaService) {}

  async getDocument(type: FinanceExportType, id: string): Promise<FinanceExportDocument> {
    switch (type) {
      case FinanceExportType.INVOICE: return this.invoice(id);
      case FinanceExportType.BILLING_NOTE: return this.billingNote(id);
      case FinanceExportType.RECEIPT: return this.receipt(id);
      case FinanceExportType.REMITTANCE: return this.remittance(id);
    }
  }

  async getReceiptReport(month: string): Promise<FinanceReceiptReport> {
    // An issued receipt gets its date in Bangkok at creation. The daily counter bounds a month to 31 × 99 receipts.
    const receipts = await this.prisma.financeReceipt.findMany({
      where: { issuedDate: { gte: `${month}-01`, lte: `${month}-31` } },
      orderBy: [{ issuedDate: 'desc' }, { documentNo: 'desc' }],
      include: {
        allocations: { include: { invoice: true }, orderBy: { invoice: { documentNo: 'asc' } } },
        remittanceLine: { select: { remittanceId: true } },
      },
    });
    const rows: FinanceReceiptReport['rows'] = receipts.map((receipt) => {
      const first = receipt.allocations[0];
      if (!first) throw new ConflictException('พบใบเสร็จที่ขาดรายการรับชำระ จึงยังออกรายงานไม่ได้');
      const payer = snapshot(first.invoice).payer;
      return {
        id: receipt.id,
        documentNo: receipt.documentNo,
        issuedDate: receipt.issuedDate,
        receivedDate: receipt.receivedDate,
        payerName: payer.companyNameTH,
        customerCode: payer.customerCode,
        paymentMethod: receipt.paymentMethod,
        remittanceStatus: receipt.remittanceLine ? 'REMITTED' : 'PENDING',
        totals: { ...totalsFor(receiptLines(receipt.allocations)), total: receipt.total.toFixed(2) },
      };
    });
    return { month, rows, totals: totalsFor(rows.map((row) => row.totals)) };
  }

  private async invoice(id: string): Promise<FinanceExportDocument> {
    const invoice = await this.prisma.financeInvoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException('ไม่พบใบแจ้งหนี้');
    const data = snapshot(invoice);
    return {
      type: FinanceExportType.INVOICE, documentNo: invoice.documentNo, issuedDate: invoice.issuedDate,
      payer: data.payer, tonnes: data.tonnes ?? undefined, vatRate: data.vatRate,
      sourceType: data.sourceType ?? 'JOB', certificateType: data.certificateType ?? undefined,
      reference: data.reference ?? undefined,
      certificateNos: data.certificateNos?.length ? data.certificateNos.join(', ') : undefined,
      vessel: data.vessels?.length ? data.vessels.join(', ') : undefined,
      // Form style "08481/69": 5-digit JOB and BE year; Special Job is not printed.
      jobNo: data.jobId == null ? undefined : `${String(data.jobId).padStart(5, '0')}/${buddhistYear2(data.jobDate ?? invoice.issuedDate)}`,
      totals: data.totals,
      lines: data.lines?.map(({ subtotal, vat, total, ...line }) => ({
        reference: invoice.documentNo, date: invoice.issuedDate, subtotal, vat, total, ...line,
      })) ?? [{
        ...invoiceLine(invoice),
        label: 'ค่าบำรุงการตรวจข้าว', quantity: data.billingUnit === 'TONNE' ? data.tonnes ?? undefined : '1',
        unit: data.billingUnit === 'TONNE' ? 'ตัน' : 'งาน', rate: data.rate,
      }],
    };
  }

  private async billingNote(id: string): Promise<FinanceExportDocument> {
    const note = await this.prisma.financeBillingNote.findUnique({
      where: { id },
      include: { lines: { include: { invoice: true }, orderBy: { invoice: { documentNo: 'asc' } } } },
    });
    if (!note?.lines.length) throw new NotFoundException('ไม่พบใบวางบิล');
    return {
      type: FinanceExportType.BILLING_NOTE, documentNo: note.documentNo, issuedDate: note.issuedDate,
      dueDate: note.dueDate, payer: snapshot(note.lines[0].invoice).payer,
      totals: note.totals as unknown as Totals, lines: note.lines.map((line) => invoiceLine(line.invoice)),
    };
  }

  private async receipt(id: string): Promise<FinanceExportDocument> {
    const receipt = await this.prisma.financeReceipt.findUnique({
      where: { id },
      include: {
        billingNote: { select: { documentNo: true } },
        allocations: { include: { invoice: true }, orderBy: { invoice: { documentNo: 'asc' } } },
      },
    });
    if (!receipt?.allocations.length) throw new NotFoundException('ไม่พบใบเสร็จ');
    const lines = receiptLines(receipt.allocations);
    return {
      type: FinanceExportType.RECEIPT, documentNo: receipt.documentNo, issuedDate: receipt.issuedDate,
      receivedDate: receipt.receivedDate, paymentMethod: receipt.paymentMethod,
      billingNoteNo: receipt.billingNote?.documentNo, payer: snapshot(receipt.allocations[0].invoice).payer,
      totals: { ...totalsFor(lines), total: receipt.total.toFixed(2) }, lines,
    };
  }

  private async remittance(id: string): Promise<FinanceExportDocument> {
    return this.prisma.$transaction(async (tx) => {
      const remit = await tx.financeRemittance.findUnique({
        where: { id },
        include: {
          lines: {
            include: { receipt: { include: { allocations: { include: { invoice: true } } } } },
            orderBy: { receipt: { documentNo: 'asc' } },
          },
        },
      });
      if (!remit?.lines.length) throw new NotFoundException('ไม่พบใบนำส่ง');
      if (remit.receiptIssuedDate && await tx.financeReceipt.count({
        where: { issuedDate: remit.receiptIssuedDate, remittanceLine: null },
      })) {
        throw new ConflictException('มีใบเสร็จเพิ่ม กรุณาออกใบนำส่งซ้ำที่แท็บใบนำส่งรายวันก่อนส่งออก');
      }
      const lines = remit.lines.map(({ receipt }) => {
        const totals = totalsFor(receipt.allocations.map(({ invoice }) => snapshot(invoice).totals));
        return {
          ...totals, reference: receipt.documentNo, date: remit.receiptIssuedDate ?? receipt.receivedDate,
          method: receipt.paymentMethod, total: receipt.total.toFixed(2),
        };
      });
      return {
        type: FinanceExportType.REMITTANCE, documentNo: remit.documentNo, issuedDate: remit.issuedDate,
        receiptIssuedDate: remit.receiptIssuedDate ?? undefined,
        methodTotals: remit.methodTotals as Partial<Record<FinancePaymentMethod, string>>,
        totals: totalsFor(lines), lines,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
