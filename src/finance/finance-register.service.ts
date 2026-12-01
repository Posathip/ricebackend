import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { FinanceExportType } from './finance-export.service';
import { certificateRate } from './finance-fee';
import { containsText, type FinanceDocumentColumnFilters } from './finance-column-filter';

const pageSize = 25;
const issuedInvoice = { select: { id: true, documentNo: true } } as const;
const documentFields = { id: true, documentNo: true, issuedDate: true } as const;
const documentOrder = [{ issuedDate: 'desc' }, { documentNo: 'desc' }] as const;
const snapshotFields = { snapshot: true } as const;
const paidInvoice: Prisma.FinanceInvoiceWhereInput = {
  OR: [{ billingLine: { is: { billingNote: { paidAt: { not: null } } } } }, { receiptAllocation: { isNot: null } }],
};

function payerName(snapshot: Prisma.JsonValue) {
  const data = snapshot as { payer?: { companyNameTH?: string } } | null;
  return data?.payer?.companyNameTH ?? null;
}

function registerPage<T>(data: T[], page: number, total: number) {
  return { data, meta: { page, limit: pageSize, total } };
}

@Injectable()
export class FinanceRegisterService {
  constructor(private readonly prisma: PrismaService) {}

  async history(query: {
    type: FinanceExportType; page?: string; companyId?: string; from?: string; to?: string; status?: string;
  } & FinanceDocumentColumnFilters) {
    const page = Number(query.page ?? 1);
    const window = { take: pageSize, skip: (page - 1) * pageSize, orderBy: [...documentOrder] };
    const issuedDate = { gte: query.from, lte: query.to, ...containsText(query.issued) };
    const documentNo = containsText(query.documentNo);
    const company = query.companyId ? { snapshot: { path: ['payer', 'companyID'], equals: query.companyId } } : undefined;
    const payerText = containsText(query.payer);
    const payer: Prisma.FinanceInvoiceWhereInput | undefined = payerText
      ? { snapshot: { path: ['payer', 'companyNameTH'], string_contains: payerText.contains, mode: payerText.mode } }
      : undefined;
    switch (query.type) {
      case FinanceExportType.INVOICE: {
        const where = {
          ...company, issuedDate, documentNo, AND: payer,
          ...(query.status === 'PAID' ? paidInvoice : query.status === 'UNPAID' ? { NOT: paidInvoice } : {}),
        };
        const [results, total] = await this.prisma.$transaction([
          this.prisma.financeInvoice.findMany({
            ...window, where,
            select: {
              ...documentFields, ...snapshotFields, billingLine: { select: { billingNote: { select: { paidAt: true } } } },
              receiptAllocation: { select: { receiptId: true } },
            },
          }),
          this.prisma.financeInvoice.count({ where }),
        ]);
        return registerPage(results.map(({ snapshot, billingLine, receiptAllocation, ...row }) => ({
          ...row, payer: payerName(snapshot), status: billingLine?.billingNote.paidAt || receiptAllocation ? 'PAID' : 'UNPAID',
        })), page, total);
      }
      case FinanceExportType.BILLING_NOTE: {
        const where = {
          issuedDate, documentNo,
          lines: company || payer ? { some: { invoice: { ...company, AND: payer } } } : undefined,
          paidAt: query.status === 'PAID' ? { not: null } : query.status === 'UNPAID' ? null : undefined,
        };
        const [results, total] = await this.prisma.$transaction([
          this.prisma.financeBillingNote.findMany({
            ...window, where,
            select: {
              ...documentFields, paidAt: true, totals: true, dueDate: true,
              receipt: { select: { id: true, documentNo: true } },
              lines: { take: 1, select: { invoice: { select: snapshotFields } } },
            },
          }),
          this.prisma.financeBillingNote.count({ where }),
        ]);
        return registerPage(results.map(({ lines, paidAt, receipt, ...row }) => ({
          ...row, payer: payerName(lines[0]?.invoice.snapshot ?? null), status: paidAt ? 'PAID' : 'UNPAID',
          receiptNos: receipt ? [receipt.documentNo] : [],
          receipts: receipt ? [receipt] : [],
        })), page, total);
      }
      case FinanceExportType.RECEIPT: {
        const where = {
          issuedDate, documentNo,
          allocations: company || payer ? { some: { invoice: { ...company, AND: payer } } } : undefined,
          remittanceLine: query.status === 'REMITTED' ? { isNot: null } : query.status === 'PENDING' ? { is: null } : undefined,
        };
        const [results, total] = await this.prisma.$transaction([
          this.prisma.financeReceipt.findMany({
            ...window, where,
            select: {
              ...documentFields, remittanceLine: { select: { remittanceId: true } },
              allocations: { take: 1, select: { invoice: { select: snapshotFields } } },
            },
          }),
          this.prisma.financeReceipt.count({ where }),
        ]);
        return registerPage(results.map(({ allocations, remittanceLine, ...row }) => ({
          ...row, payer: payerName(allocations[0]?.invoice.snapshot ?? null), status: remittanceLine ? 'REMITTED' : 'PENDING',
        })), page, total);
      }
      case FinanceExportType.REMITTANCE: {
        const where = { issuedDate, documentNo, lines: company ? { some: { receipt: { allocations: { some: { invoice: company } } } } } : undefined };
        const [results, total] = await this.prisma.$transaction([
          this.prisma.financeRemittance.findMany({ ...window, where, select: documentFields }),
          this.prisma.financeRemittance.count({ where }),
        ]);
        return registerPage(results.map((row) => ({ ...row, payer: null, status: 'ISSUED' })), page, total);
      }
    }
  }

  async queue(sourceType: 'ANALYSIS' | 'HEALTH_CERTIFICATE', page: number, filters: {
    reference?: string; company?: string; certificateType?: string;
  } = {}) {
    const window = { skip: (page - 1) * pageSize, take: pageSize };
    const invoicesOf = async (ids: string[]) => new Map((await this.prisma.financeInvoice.findMany({
      where: sourceType === 'ANALYSIS' ? { orderBillId: { in: ids } } : { certificateRegisterId: { in: ids } },
      select: { ...issuedInvoice.select, orderBillId: true, certificateRegisterId: true },
    })).map(({ orderBillId, certificateRegisterId, ...invoice }) => [orderBillId ?? certificateRegisterId, invoice]));
    if (sourceType === 'ANALYSIS') {
      const match = { orderNo: containsText(filters.reference), companyName: containsText(filters.company) };
      const where: Prisma.orderBillWhereInput = {
        status: 'complete',
        OR: filters.reference || filters.company ? [
          { physicalAnalyses: { some: match } },
          { physicalAnalyses: { none: {} }, extraInvoices: { some: match } },
          { physicalAnalyses: { none: {} }, extraInvoices: { none: {} }, sellingLiquids: { some: match } },
        ] : undefined,
      };
      const [results, total] = await this.prisma.$transaction([
        this.prisma.orderBill.findMany({
          ...window, where, orderBy: [{ date: 'desc' }, { orderBillID: 'desc' }],
          select: {
            orderBillID: true, date: true,
            physicalAnalyses: { take: 1, orderBy: { physicalAnalysisID: 'asc' }, select: { orderNo: true, companyName: true } },
            extraInvoices: { take: 1, orderBy: { extraInvoiceID: 'asc' }, select: { orderNo: true, companyName: true } },
            sellingLiquids: { take: 1, orderBy: { sellingLiquidsID: 'asc' }, select: { orderNo: true, companyName: true } },
          },
        }),
        this.prisma.orderBill.count({ where }),
      ]);
      const invoices = await invoicesOf(results.map((row) => row.orderBillID));
      return registerPage(results.map((row) => {
        const source = row.physicalAnalyses[0] ?? row.extraInvoices[0] ?? row.sellingLiquids[0];
        return {
          id: row.orderBillID, date: row.date, reference: source?.orderNo ?? null, company: source?.companyName ?? null,
          invoice: invoices.get(row.orderBillID) ?? null,
        };
      }), page, total);
    }
    const reference = Number(filters.reference);
    const where = {
      statusAccounting: true, shipper: containsText(filters.company),
      certificateType: filters.certificateType ? { equals: filters.certificateType, mode: 'insensitive' as const } : undefined,
      orderbillNo: filters.reference ? (/^\d{1,10}$/.test(filters.reference) && reference <= 2147483647 ? reference : -1) : undefined,
    };
    const [results, total] = await this.prisma.$transaction([
      this.prisma.entireCertificate.findMany({
        ...window, where, orderBy: [{ date: 'desc' }, { entireCertificateID: 'desc' }],
        select: { entireCertificateID: true, date: true, orderbillNo: true, shipper: true, certificateType: true },
      }),
      this.prisma.entireCertificate.count({ where }),
    ]);
    const invoices = await invoicesOf(results.map((row) => row.entireCertificateID));
    return registerPage(results.map((row) => ({
      id: row.entireCertificateID, date: row.date, company: row.shipper,
      reference: row.orderbillNo?.toString() ?? null, certificateType: row.certificateType,
      referenceFee: certificateRate(row.certificateType),
      invoice: invoices.get(row.entireCertificateID) ?? null,
    })), page, total);
  }
}
