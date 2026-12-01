import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { FinanceBillingNote, FinanceInvoice, Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { financeDate, nextFinanceDocumentNo } from './finance-number';
import { containsText, type FinanceDocumentColumnFilters } from './finance-column-filter';

type Totals = { subtotal: string; vat: string; total: string };
type BillingSnapshot = {
  payer: { companyID: string; companyNameTH: string }; totals: Totals; jobId: number | null;
  sourceType?: string; reference?: string | null;
};

function snapshot(invoice: FinanceInvoice): BillingSnapshot {
  return invoice.snapshot as unknown as BillingSnapshot;
}

@Injectable()
export class FinanceBillingService {
  constructor(private readonly prisma: PrismaService) {}

  async listBillable(invoiceId: string) {
    const invoice = await this.prisma.financeInvoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) throw new NotFoundException('ไม่พบใบแจ้งหนี้');
    const rows = await this.prisma.financeInvoice.findMany({
      where: {
        billingLine: null,
        receiptAllocation: null,
        snapshot: { path: ['payer', 'companyID'], equals: snapshot(invoice).payer.companyID },
      },
      orderBy: { documentNo: 'desc' },
      take: 50,
    });
    return rows.map((row) => ({ id: row.id, documentNo: row.documentNo, total: snapshot(row).totals.total }));
  }

  async listByCompany(companyId: string, page: number, filters: FinanceDocumentColumnFilters = {}) {
    const limit = 25;
    const where = {
      billingLine: null,
      receiptAllocation: null,
      snapshot: { path: ['payer', 'companyID'], equals: companyId },
      documentNo: containsText(filters.documentNo),
      issuedDate: containsText(filters.issued),
    };
    const [invoices, total] = await this.prisma.$transaction([
      this.prisma.financeInvoice.findMany({
        where, orderBy: [{ issuedDate: 'desc' }, { documentNo: 'desc' }], skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.financeInvoice.count({ where }),
    ]);
    return { data: invoices.map((invoice) => this.invoiceLine(invoice)), meta: { page, limit, total } };
  }

  async getById(id: string) {
    const note = await this.prisma.financeBillingNote.findUnique({
      where: { id },
      include: {
        lines: {
          orderBy: { invoice: { documentNo: 'asc' } },
          include: { invoice: { include: {
            receiptAllocation: { include: { receipt: { include: {
              remittanceLine: { include: { remittance: { select: { id: true, documentNo: true } } } },
            } } } },
          } } },
        },
      },
    });
    if (!note) throw new NotFoundException('ไม่พบใบวางบิล');
    const receipts = new Map(note.lines.flatMap(({ invoice }) => {
      const receipt = invoice.receiptAllocation?.receipt;
      return receipt ? [[receipt.id, {
        id: receipt.id, documentNo: receipt.documentNo, issuedDate: receipt.issuedDate, paymentMethod: receipt.paymentMethod,
        remittance: receipt.remittanceLine?.remittance ?? null,
      }] as const] : [];
    }));
    return {
      ...this.view(note),
      payerName: note.lines[0] ? snapshot(note.lines[0].invoice).payer.companyNameTH : null,
      invoices: note.lines.map(({ invoice }) => this.invoiceLine(invoice)),
      receipts: [...receipts.values()],
      canIssueReceipt: note.lines.length > 0 && receipts.size === 0,
    };
  }

  private invoiceLine(invoice: FinanceInvoice) {
    const details = snapshot(invoice);
    return {
      id: invoice.id, documentNo: invoice.documentNo, issuedDate: invoice.issuedDate, jobId: details.jobId,
      sourceType: details.sourceType ?? 'JOB', reference: details.reference ?? null,
      total: details.totals.total,
    };
  }

  async create(invoiceIds: string[], dueDate: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      // A consistent lock order also protects two overlapping selections.
      await tx.$queryRaw`SELECT "id" FROM "FinanceInvoice"
        WHERE "id" IN (${Prisma.join(invoiceIds)}) ORDER BY "id" FOR UPDATE`;
      const invoices = await tx.financeInvoice.findMany({
        where: { id: { in: invoiceIds } },
        include: { billingLine: { include: { billingNote: true } }, receiptAllocation: true },
      });
      if (invoices.length !== invoiceIds.length) throw new NotFoundException('ไม่พบใบแจ้งหนี้บางรายการ');
      if (new Set(invoices.map((invoice) => snapshot(invoice).payer.companyID)).size !== 1) {
        throw new BadRequestException('ใบแจ้งหนี้ต้องเป็นของบริษัทเดียวกัน');
      }
      const existing = invoices[0].billingLine?.billingNote;
      if (existing?.dueDate === dueDate && invoices.every((invoice) => invoice.billingLine?.billingNoteId === existing.id)) {
        const count = await tx.financeBillingLine.count({ where: { billingNoteId: existing.id } });
        if (count === invoices.length) return { data: this.view(existing), created: false };
      }
      if (invoices.some((invoice) => invoice.billingLine || invoice.receiptAllocation)) {
        throw new ConflictException('มีใบแจ้งหนี้ที่วางบิลไปแล้ว');
      }

      const issuedDate = financeDate();
      if (dueDate < issuedDate) throw new BadRequestException('วันครบกำหนดต้องไม่ก่อนวันออกใบวางบิล');
      const totals = {
        subtotal: this.sum(invoices, 'subtotal'),
        vat: this.sum(invoices, 'vat'),
        total: this.sum(invoices, 'total'),
      };
      const documentNo = await nextFinanceDocumentNo(tx, 'BILLING_NOTE', issuedDate);
      const note = await tx.financeBillingNote.create({
        data: {
          documentNo, issuedDate, dueDate, issuedBy: actorId, totals,
          lines: { create: invoiceIds.map((invoiceId) => ({ invoiceId })) },
        },
      });
      return { data: this.view(note), created: true };
    });
    if (result.created) Logger.log({ billingNoteId: result.data.id, actorId }, FinanceBillingService.name);
    return result;
  }

  async confirmPayment(id: string, actorId: string) {
    const { count } = await this.prisma.financeBillingNote.updateMany({
      where: { id, paidAt: null },
      data: { paidAt: new Date(), paidBy: actorId },
    });
    const note = await this.prisma.financeBillingNote.findUnique({ where: { id } });
    if (!note) throw new NotFoundException('ไม่พบใบวางบิล');
    if (count) Logger.log({ billingNoteId: id, actorId, action: 'confirmed-payment' }, FinanceBillingService.name);
    return this.view(note);
  }

  private sum(invoices: FinanceInvoice[], field: keyof Totals): string {
    return invoices.reduce((total, invoice) => total.plus(snapshot(invoice).totals[field]), new Prisma.Decimal(0)).toFixed(2);
  }

  private view(note: FinanceBillingNote) {
    return {
      id: note.id, documentNo: note.documentNo, issuedDate: note.issuedDate, dueDate: note.dueDate,
      paymentStatus: note.paidAt ? 'PAID' : 'UNPAID', paidAt: note.paidAt, totals: note.totals,
    };
  }
}
