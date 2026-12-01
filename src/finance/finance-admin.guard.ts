import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PrismaService } from 'prisma/prisma.service';

const financeAdminRoles = new Set(['Root-Admin', 'Super-Admin']);

@Injectable()
export class FinanceAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<{ user?: { id?: string } }>();
    if (!user?.id) return false;
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { roleUserLevel: true },
    });
    return account !== null && financeAdminRoles.has(account.roleUserLevel);
  }
}
