import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { FinanceInvoice, FinancePaymentMethod, FinanceReceipt, Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { financeDate, nextFinanceDocumentNo } from './finance-number';

interface ReceiptInput {
  invoiceIds?: string[];
  billingNoteId: string;
  amount: string;
  receivedDate: string;
  paymentMethod: FinancePaymentMethod;
}

function snapshot(invoice: FinanceInvoice) {
  return invoice.snapshot as unknown as { payer: { companyID: string }; totals: { total: string } };
}

@Injectable()
export class FinanceReceiptService {
  constructor(private readonly prisma: PrismaService) {}

  async receiptable(invoiceId: string, billingNoteId?: string) {
    const source = await this.prisma.financeInvoice.findUnique({ where: { id: invoiceId }, include: { billingLine: true } });
    if (!source) throw new NotFoundException('ไม่พบใบแจ้งหนี้');
    if (billingNoteId && source.billingLine?.billingNoteId !== billingNoteId) {
      throw new BadRequestException('ใบแจ้งหนี้ไม่ได้อยู่ในใบวางบิลนี้');
    }
    const items = await this.prisma.financeInvoice.findMany({
      where: {
        receiptAllocation: null,
        snapshot: { path: ['payer', 'companyID'], equals: snapshot(source).payer.companyID },
        ...(billingNoteId ? { billingLine: { billingNoteId } } : {}),
      },
      orderBy: { documentNo: 'desc' },
      take: 50,
    });
    return items.map((invoice) => ({
      id: invoice.id, documentNo: invoice.documentNo, total: snapshot(invoice).totals.total,
    }));
  }

  async issue(input: ReceiptInput, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const { billingNoteId, receivedDate, paymentMethod } = input;
      await tx.$queryRaw`SELECT "id" FROM "FinanceBillingNote" WHERE "id" = ${billingNoteId} FOR UPDATE`;
      const note = await tx.financeBillingNote.findUnique({
        where: { id: billingNoteId }, select: { lines: { select: { invoiceId: true } } },
      });
      if (!note) throw new NotFoundException('ไม่พบใบวางบิล');
      const invoiceIds = note.lines.map((line) => line.invoiceId);
      if (invoiceIds.length === 0) throw new ConflictException('ใบวางบิลไม่มีรายการใบแจ้งหนี้');
      if (input.invoiceIds && (input.invoiceIds.length !== invoiceIds.length ||
        input.invoiceIds.some((id) => !invoiceIds.includes(id)))) {
        throw new BadRequestException('ใบเสร็จต้องครอบคลุมใบแจ้งหนี้ทุกใบในใบวางบิล');
      }
      await tx.$queryRaw`SELECT "id" FROM "FinanceInvoice"
        WHERE "id" IN (${Prisma.join(invoiceIds)}) ORDER BY "id" FOR UPDATE`;
      const invoices = await tx.financeInvoice.findMany({
        where: { id: { in: invoiceIds } },
        include: { receiptAllocation: { include: { receipt: true } }, billingLine: true },
      });
      if (invoices.length !== invoiceIds.length) throw new NotFoundException('ไม่พบใบแจ้งหนี้บางรายการ');
      if (new Set(invoices.map((invoice) => snapshot(invoice).payer.companyID)).size !== 1) {
        throw new BadRequestException('ใบแจ้งหนี้ต้องมีผู้ชำระรายเดียวกัน');
      }
      if (invoices.some((invoice) => invoice.billingLine?.billingNoteId !== billingNoteId)) {
        throw new BadRequestException('ใบแจ้งหนี้ทั้งหมดต้องอยู่ในใบวางบิลที่เลือก');
      }
      const total = invoices.reduce((sum, invoice) => sum.plus(snapshot(invoice).totals.total), new Prisma.Decimal(0));
      if (!total.eq(input.amount)) throw new ConflictException('ยอดรับต้องเท่ากับยอดคงเหลือเต็มจำนวน');
      const existing = invoices[0].receiptAllocation?.receipt;
      if (existing && existing.paymentMethod === paymentMethod && existing.receivedDate === receivedDate &&
        existing.billingNoteId === billingNoteId &&
        invoices.every((invoice) => invoice.receiptAllocation?.receiptId === existing.id)) {
        const count = await tx.financeReceiptAllocation.count({ where: { receiptId: existing.id } });
        if (count === invoices.length) return { data: this.view(existing), created: false };
      }
      if (invoices.some((invoice) => invoice.receiptAllocation)) {
        throw new ConflictException('มีใบแจ้งหนี้ที่บันทึกรับเงินแล้ว');
      }
      const issuedDate = financeDate();
      if (receivedDate > issuedDate) throw new BadRequestException('วันที่รับเงินต้องไม่เป็นวันในอนาคต');
      const documentNo = await nextFinanceDocumentNo(tx, 'RECEIPT', issuedDate);
      const receipt = await tx.financeReceipt.create({
        data: {
          documentNo, issuedDate, receivedDate, issuedBy: actorId, paymentMethod, total, billingNoteId,
          allocations: { create: invoices.map((invoice) => ({ invoiceId: invoice.id, amount: snapshot(invoice).totals.total })) },
        },
      });
      await tx.financeBillingNote.updateMany({
        where: { id: billingNoteId, paidAt: null }, data: { paidAt: new Date(), paidBy: actorId },
      });
      return { data: this.view(receipt), created: true };
    });
    if (result.created) Logger.log({ receiptId: result.data.id, actorId }, FinanceReceiptService.name);
    return result;
  }

  async remittable(receiptId: string) {
    const source = await this.prisma.financeReceipt.findUnique({ where: { id: receiptId } });
    if (!source) throw new NotFoundException('ไม่พบใบเสร็จ');
    const rows = await this.prisma.financeReceipt.findMany({
      where: { receivedDate: source.receivedDate, remittanceLine: null },
      orderBy: { documentNo: 'desc' },
      take: 50,
    });
    return rows.map((receipt) => this.view(receipt));
  }

  async remit(receiptIds: string[], actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "FinanceReceipt"
        WHERE "id" IN (${Prisma.join(receiptIds)}) ORDER BY "id" FOR UPDATE`;
      const receipts = await tx.financeReceipt.findMany({
        where: { id: { in: receiptIds } },
        include: { remittanceLine: { include: { remittance: true } } },
      });
      if (receipts.length !== receiptIds.length) throw new NotFoundException('ไม่พบใบเสร็จบางรายการ');
      const existing = receipts[0].remittanceLine?.remittance;
      if (existing && receipts.every((receipt) => receipt.remittanceLine?.remittanceId === existing.id)) {
        const count = await tx.financeRemittanceLine.count({ where: { remittanceId: existing.id } });
        if (count === receipts.length) return { data: existing, created: false };
      }
      if (receipts.some((receipt) => receipt.remittanceLine)) throw new ConflictException('มีใบเสร็จที่นำส่งไปแล้ว');
      if (new Set(receipts.map((receipt) => receipt.receivedDate)).size !== 1) {
        throw new BadRequestException('เลือกใบเสร็จที่มีวันที่รับเงินวันเดียวกัน');
      }
      const methodTotals = { CHECK: new Prisma.Decimal(0), CASH: new Prisma.Decimal(0), TRANSFER: new Prisma.Decimal(0) };
      for (const receipt of receipts) {
        methodTotals[receipt.paymentMethod] = methodTotals[receipt.paymentMethod].plus(receipt.total);
      }
      const issuedDate = financeDate();
      const documentNo = await nextFinanceDocumentNo(tx, 'REMITTANCE', issuedDate);
      const note = await tx.financeRemittance.create({
        data: {
          documentNo, issuedDate, issuedBy: actorId,
          methodTotals: Object.fromEntries(Object.entries(methodTotals).map(([method, amount]) => [method, amount.toFixed(2)])),
          lines: { create: receiptIds.map((receiptId) => ({ receiptId })) },
        },
      });
      return { data: note, created: true };
    });
    if (result.created) Logger.log({ remittanceId: result.data.id, actorId }, FinanceReceiptService.name);
    const { id, documentNo, issuedDate, methodTotals } = result.data;
    return { data: { id, documentNo, issuedDate, methodTotals }, created: result.created };
  }

  private view(receipt: FinanceReceipt) {
    return {
      id: receipt.id, documentNo: receipt.documentNo, issuedDate: receipt.issuedDate,
      receivedDate: receipt.receivedDate, paymentMethod: receipt.paymentMethod, total: receipt.total.toFixed(2),
    };
  }
}
