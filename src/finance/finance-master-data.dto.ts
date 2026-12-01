import { applyDecorators } from '@nestjs/common';
import { FinanceMembership } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

function OptionalText(maxLength: number) {
  return applyDecorators(IsOptional(), IsString(), MaxLength(maxLength));
}

export class UpdateCompanyBillingDto {
  @OptionalText(40)
  customerCode?: string | null;

  @IsOptional()
  @IsEnum(FinanceMembership)
  membershipStatus?: FinanceMembership | null;

  @OptionalText(600)
  billingAddress?: string | null;

  @OptionalText(32)
  billingTaxId?: string | null;

  @OptionalText(80)
  billingBranch?: string | null;
}

export class UpdateStaffFundDto {
  @OptionalText(40)
  fundMemberNo?: string | null;
}
