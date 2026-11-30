import { Module } from '@nestjs/common';
import { FinanceRegisterController } from './finance-register.controller';
import { FinanceRegisterService } from './finance-register.service';
import { FinanceWageController } from './finance-wage.controller';
import { FinanceWageService } from './finance-wage.service';
import { FinanceMasterDataController } from './finance-master-data.controller';
import { FinanceMasterDataService } from './finance-master-data.service';
import { FinanceExportController } from './finance-export.controller';
import { FinanceExportService } from './finance-export.service';
import { FinanceReceiptController } from './finance-receipt.controller';
import { FinanceReceiptService } from './finance-receipt.service';
import { FinanceBillingController } from './finance-billing.controller';
import { FinanceBillingService } from './finance-billing.service';
import { PrismaModule } from 'prisma/prisma.module';
import { FinanceAdminGuard } from './finance-admin.guard';
import { FinanceInvoiceController } from './finance-invoice.controller';
import { FinanceInvoiceService } from './finance-invoice.service';
import { FinanceServiceInvoiceService } from './finance-service-invoice.service';

@Module({
  imports: [PrismaModule],
  controllers: [FinanceInvoiceController, FinanceBillingController, FinanceReceiptController, FinanceExportController, FinanceMasterDataController, FinanceWageController, FinanceRegisterController],
  providers: [FinanceAdminGuard, FinanceInvoiceService, FinanceServiceInvoiceService, FinanceBillingService, FinanceReceiptService, FinanceExportService, FinanceMasterDataService, FinanceWageService, FinanceRegisterService],
})
export class FinanceModule {}
