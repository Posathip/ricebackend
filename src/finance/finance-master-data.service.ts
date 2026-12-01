import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { UpdateCompanyBillingDto, UpdateStaffFundDto } from './finance-master-data.dto';

const billingSelect = {
  customerCode: true,
  membershipStatus: true,
  billingAddress: true,
  billingTaxId: true,
  billingBranch: true,
} satisfies Prisma.CompanySelect;

export type CompanyBilling = Prisma.CompanyGetPayload<{ select: typeof billingSelect }>;

function optionalText(value?: string | null): string | null | undefined {
  return typeof value === 'string' ? value.trim() || null : value;
}

@Injectable()
export class FinanceMasterDataService {
  constructor(private readonly prisma: PrismaService) {}

  async getCompanyBilling(companyID: string): Promise<CompanyBilling> {
    const data = await this.prisma.company.findUnique({ where: { companyID }, select: billingSelect });
    if (!data) throw new NotFoundException('ไม่พบบริษัท');
    return data;
  }

  async updateCompanyBilling(companyID: string, dto: UpdateCompanyBillingDto, actorId: string): Promise<CompanyBilling> {
    const data = {
      customerCode: optionalText(dto.customerCode),
      membershipStatus: dto.membershipStatus,
      billingAddress: optionalText(dto.billingAddress),
      billingTaxId: optionalText(dto.billingTaxId),
      billingBranch: optionalText(dto.billingBranch),
    };
    if (Object.values(data).every((value) => value === undefined)) {
      throw new BadRequestException('กรุณาระบุข้อมูลที่ต้องการแก้ไข');
    }
    try {
      const updated = await this.prisma.company.update({ where: { companyID }, select: billingSelect, data });
      Logger.log({ action: 'updated-company-billing', companyID, actorId }, FinanceMasterDataService.name);
      return updated;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('ไม่พบบริษัท');
      }
      throw error;
    }
  }

  async getStaffFund(staffID: string): Promise<{ fundMemberNo: string | null }> {
    const data = await this.prisma.staff.findUnique({ where: { staffID }, select: { fundMemberNo: true } });
    if (!data) throw new NotFoundException('ไม่พบพนักงาน');
    return data;
  }

  async updateStaffFund(staffID: string, dto: UpdateStaffFundDto, actorId: string): Promise<{ fundMemberNo: string | null }> {
    if (dto.fundMemberNo === undefined) throw new BadRequestException('กรุณาระบุเลขที่สมาชิกกองทุน');
    try {
      const data = await this.prisma.staff.update({
        where: { staffID }, select: { fundMemberNo: true },
        data: { fundMemberNo: optionalText(dto.fundMemberNo) },
      });
      Logger.log({ action: 'updated-staff-fund', staffID, actorId }, FinanceMasterDataService.name);
      return data;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('ไม่พบพนักงาน');
      }
      throw error;
    }
  }
}
