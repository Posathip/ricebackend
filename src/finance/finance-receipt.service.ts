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
      await this.lockReceiptDay(tx, issuedDate);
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

  async remittable(receiptIssuedDate: string) {
    this.validateReceiptDay(receiptIssuedDate);
    const { pendingIds, ...summary } = await this.readReceiptDay(this.prisma, receiptIssuedDate);
    return { ...summary, pendingCount: pendingIds.length };
  }

  async remit(receiptIssuedDate: string, actorId: string) {
    const issuedDate = this.validateReceiptDay(receiptIssuedDate);
    const result = await this.prisma.$transaction(async (tx) => {
      await this.lockReceiptDay(tx, receiptIssuedDate);
      const { pendingIds, ...summary } = await this.readReceiptDay(tx, receiptIssuedDate);
      if (!summary.count) throw new BadRequestException('ไม่พบใบเสร็จที่ออกในวันที่เลือก');
      const data = { ...summary, pendingCount: 0 };
      const lines = { createMany: { data: pendingIds.map((receiptId) => ({ receiptId })) } };
      if (summary.remittance) {
        if (pendingIds.length) {
          await tx.financeRemittance.update({
            where: { id: summary.remittance.id },
            data: { receiptIssuedDate, methodTotals: summary.methodTotals, lines },
          });
        }
        return { data, created: false };
      }
      const documentNo = await nextFinanceDocumentNo(tx, 'REMITTANCE', issuedDate);
      const remittance = await tx.financeRemittance.create({
        data: {
          documentNo, issuedDate, receiptIssuedDate, issuedBy: actorId, methodTotals: summary.methodTotals,
          lines,
        },
        select: { id: true, documentNo: true },
      });
      return { data: { ...data, remittance }, created: true };
    });
    if (result.created) Logger.log({ remittanceId: result.data.remittance?.id, actorId }, FinanceReceiptService.name);
    return result;
  }

  private validateReceiptDay(receiptIssuedDate: string) {
    const today = financeDate();
    if (receiptIssuedDate > today) throw new BadRequestException('วันที่ออกใบเสร็จต้องไม่เป็นวันในอนาคต');
    return today;
  }

  private async lockReceiptDay(tx: Prisma.TransactionClient, date: string) {
    // Serialize receipt creation with remittance creation or refresh for the same Bangkok date.
    const dayKey = Number(date.replaceAll('-', ''));
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(41001, ${dayKey}::integer)`;
  }

  private async readReceiptDay(db: Prisma.TransactionClient, receiptIssuedDate: string) {
    const receipts = await db.financeReceipt.findMany({
      where: { issuedDate: receiptIssuedDate },
      select: {
        id: true, paymentMethod: true, total: true,
        remittanceLine: { select: { remittance: { select: { id: true, documentNo: true, receiptIssuedDate: true } } } },
      },
    });
    const existing = receipts.find((receipt) => receipt.remittanceLine)?.remittanceLine?.remittance;
    if (existing) {
      const exactDay = existing.receiptIssuedDate === receiptIssuedDate || (existing.receiptIssuedDate === null &&
        await db.financeRemittanceLine.count({
          where: { remittanceId: existing.id, receipt: { issuedDate: { not: receiptIssuedDate } } },
        }) === 0);
      if (!exactDay || receipts.some((receipt) => receipt.remittanceLine && receipt.remittanceLine.remittance.id !== existing.id)) {
        throw new ConflictException('ใบเสร็จของวันที่เลือกอยู่ในใบนำส่งเดิมหลายฉบับหรือรวมกับวันอื่น กรุณาตรวจประวัติเอกสารการเงิน');
      }
    }
    const totals = { CHECK: new Prisma.Decimal(0), CASH: new Prisma.Decimal(0), TRANSFER: new Prisma.Decimal(0) };
    for (const receipt of receipts) totals[receipt.paymentMethod] = totals[receipt.paymentMethod].plus(receipt.total);
    return {
      receiptIssuedDate,
      count: receipts.length,
      pendingIds: receipts.filter((receipt) => !receipt.remittanceLine).map((receipt) => receipt.id),
      remittance: existing ? { id: existing.id, documentNo: existing.documentNo } : null,
      methodTotals: { CHECK: totals.CHECK.toFixed(2), CASH: totals.CASH.toFixed(2), TRANSFER: totals.TRANSFER.toFixed(2) },
      total: totals.CHECK.plus(totals.CASH).plus(totals.TRANSFER).toFixed(2),
    };
  }

  private view(receipt: FinanceReceipt) {
    return {
      id: receipt.id, documentNo: receipt.documentNo, issuedDate: receipt.issuedDate,
      receivedDate: receipt.receivedDate, paymentMethod: receipt.paymentMethod, total: receipt.total.toFixed(2),
    };
  }
}
