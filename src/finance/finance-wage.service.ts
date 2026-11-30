import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { allocateWagePool, inspectionJobValue } from './finance-wage-pool';

const dayFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dateOf = (date: Date) => date.toISOString().slice(0, 10);
const localStart = (day: string) => new Date(day + 'T00:00:00+07:00');
const wageSelect = {
  requestID: true, jobID: true, jobName: true, staffID: true, companyName: true, surveyLocateNameThai: true,
  continuationOfId: true, status: true,
  specialJob: true, startTimeOperation: true, stopTimeOperation: true, shippingDateTime: true,
  descriptions: { select: { descriptionID: true } },
  validate_Check_Weight: { select: { descriptionID: true, status: true, totalNetWeight: true, staffID: true, statusContinue: true } },
} satisfies Prisma.RequestSelect;
type WageJob = Prisma.RequestGetPayload<{ select: typeof wageSelect }>;
const wageJobTypes = new Set(['Checkweight', 'งดบรรทุก', 'คุมขนถ่าย']);

function weightOf(job: WageJob) {
  const weights = job.validate_Check_Weight;
  const descriptionIds = new Set(weights.map((row) => row.descriptionID));
  if (!weights.length || weights.length !== job.descriptions.length ||
      job.descriptions.some((row) => !descriptionIds.has(row.descriptionID)) ||
      weights.some((row) => !row.status || row.staffID !== job.staffID || row.totalNetWeight == null ||
        !Number.isFinite(row.totalNetWeight) || row.totalNetWeight <= 0)) return null;
  return weights.reduce((sum, row) => sum.plus(row.totalNetWeight!), new Prisma.Decimal(0)).div(1000).toString();
}

function toJobRow(job: WageJob, parent?: WageJob) {
  const date = dayFormatter.format(job.startTimeOperation ?? job.shippingDateTime);
  const completeTime = job.startTimeOperation && job.stopTimeOperation &&
    dayFormatter.format(job.stopTimeOperation) === date && job.stopTimeOperation >= job.startTimeOperation;
  const continuation = job.validate_Check_Weight.some((row) => row.statusContinue === 'ต่อ');
  const linked = continuation && parent && !parent.continuationOfId && parent.status === 'completed' &&
    wageJobTypes.has(parent.jobName ?? '') &&
    !parent.validate_Check_Weight.some((row) => row.statusContinue === 'ต่อ' || row.statusContinue === 'ยกเลิก') &&
    parent.staffID === job.staffID && parent.companyName === job.companyName && parent.surveyLocateNameThai === job.surveyLocateNameThai &&
    parent.startTimeOperation && parent.stopTimeOperation &&
    dayFormatter.format(parent.startTimeOperation) === date && dayFormatter.format(parent.stopTimeOperation) === date &&
    parent.stopTimeOperation >= parent.startTimeOperation;
  const noLoading = job.jobName === 'งดบรรทุก';
  const unloading = job.jobName === 'คุมขนถ่าย';
  const checkweight = job.jobName === 'Checkweight';
  const supported = wageJobTypes.has(job.jobName ?? '');
  const cancelled = job.validate_Check_Weight.some((row) => row.statusContinue === 'ยกเลิก');
  const tonnes = checkweight ? weightOf(job) : null;
  let basePay: string | null = null;
  let workCount: number | null = null;
  if (completeTime && job.status === 'completed' && supported && !cancelled) {
    if (checkweight && tonnes !== null) {
      const value = inspectionJobValue(new Prisma.Decimal(tonnes));
      basePay = value.toFixed(Math.max(2, value.decimalPlaces()));
    } else if (noLoading || unloading) {
      basePay = noLoading ? '80.00' : '100.00';
    }
    workCount = continuation ? (linked ? 0 : null) : 1;
  }
  return {
    requestId: job.requestID, jobId: job.jobID!, staffId: job.staffID!, date,
    company: job.companyName, location: job.surveyLocateNameThai, jobType: job.jobName,
    specialJob: job.specialJob, start: job.startTimeOperation, stop: job.stopTimeOperation,
    tonnes, weightSource: tonnes === null ? null : 'Checkweight',
    continuationOfJobId: linked ? parent.jobID : null,
    workCount,
    basePay,
    weightOvertime: null, unloadingOvertime: null, grossPay: null,
    pendingReasons: [
      ...(!completeTime ? ['เวลาปฏิบัติงานจริงยังไม่ครบหรืออยู่ต่างวัน'] : []),
      ...(!supported ? ['รอยืนยันมูลค่าและหน่วยแรงของงานประเภทนี้'] : []),
      ...(cancelled ? ['รอตรวจสอบการนับค่าแรงสำหรับงานยกเลิก'] : []),
      ...(checkweight && tonnes === null ? ['น้ำหนัก Checkweight ยืนยันแล้วยังไม่ครบ'] : []),
      ...(continuation && !linked ? ['รอเลือก JOB ต้นทางที่มีวัน Checker บริษัท และสถานที่ตรงกัน'] : []),
      'รอยืนยันเกณฑ์ OT',
    ],
  };
}

@Injectable()
export class FinanceWageService {
  private readonly logger = new Logger(FinanceWageService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getReport(month: string, period: 1 | 2) {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = dateOf(new Date(Date.UTC(year, monthNumber, 0)));
    const middle = month + '-16';
    const monthStart = localStart(month + '-01');
    const range = { gte: monthStart, lt: new Date(Date.UTC(year, monthNumber, 1, -7)) };
    const jobs = await this.prisma.request.findMany({
      where: {
        jobID: { not: null }, staffID: { not: null },
        OR: [{ startTimeOperation: range }, { startTimeOperation: null, shippingDateTime: range }],
      },
      select: wageSelect,
      orderBy: { jobID: 'asc' },
    });
    const staff = await this.prisma.staff.findMany({
      where: { staffID: { in: [...new Set(jobs.map((job) => job.staffID!))] } },
      select: { staffID: true, staffNo: true, staffName: true },
    });
    const staffById = new Map(staff.map((person) => [person.staffID, person]));
    const byId = new Map(jobs.map((job) => [job.requestID, job]));
    const allRows = jobs.map((job) => toJobRow(job, byId.get(job.continuationOfId ?? '')));
    const selected = allRows.filter((job) => period === 1 ? job.date < middle : job.date >= middle);
    const jobsByStaff = new Map<string, typeof selected>();
    for (const job of selected) {
      const list = jobsByStaff.get(job.staffId);
      if (list) list.push(job);
      else jobsByStaff.set(job.staffId, [job]);
    }
    const knownValues = selected.filter((row) => row.basePay !== null);
    const knownUnits = selected.filter((row) => row.workCount !== null);
    const knownJobValue = knownValues.reduce((total, row) => total.plus(row.basePay!), new Prisma.Decimal(0));
    const knownWorkCount = knownUnits.reduce((total, row) => total + row.workCount!, 0);
    const workByStaff = new Map([...jobsByStaff].map(([staffId, work]) => [
      staffId, work.reduce((total, row) => total + (row.workCount ?? 0), 0),
    ]));
    const completePool = knownValues.length === selected.length && knownUnits.length === selected.length;
    const allocation = completePool ? allocateWagePool(knownJobValue, workByStaff) : null;
    const checkerDetails = (staffId: string) => ({
      staffId, staffCode: staffById.get(staffId)?.staffNo.toString() ?? null,
      staffName: staffById.get(staffId)?.staffName ?? 'ไม่พบชื่อพนักงาน',
    });
    return {
      month, period, startDate: period === 1 ? month + '-01' : middle,
      endDate: period === 1 ? month + '-15' : lastDay, payDate: period === 1 ? month + '-25' : null,
      status: 'PENDING', pendingJobs: selected.length,
      pool: {
        knownJobValue: knownValues.length ? knownJobValue.toFixed(2) : null,
        knownWorkCount: knownUnits.length ? knownWorkCount : null,
        ratePerWork: allocation?.ratePerWork ?? null,
      },
      rows: [...jobsByStaff].map(([staffId, work]) => {
        const knownWorkCount = work.filter((job) => job.workCount !== null);
        return {
          ...checkerDetails(staffId),
          workCount: knownWorkCount.length ? knownWorkCount.reduce((total, job) => total + job.workCount!, 0) : null,
          basePay: allocation?.byStaff.get(staffId) ?? null,
          weightOvertime: null, unloadingOvertime: null, grossPay: null,
          socialSecurity: null, fund: null, advanceDeduction: null, netPay: null,
          pendingReasons: [
            ...(!allocation ? ['รอมูลค่างานและจำนวนแรงของงวดให้ครบเพื่อหารค่าแรงต่อแรง'] : []),
            'รอ OT รายบุคคล ฐานและงวดที่หักเงิน',
          ],
          jobs: work,
        };
      }),
      socialSecurity: {
        endDate: lastDay,

        rows: [...new Set(jobs.map((job) => job.staffID!))].map((staffId) => ({
          ...checkerDetails(staffId), eligibility: 'รอตรวจสิทธิ์', firstBase: null, secondBase: null, totalBase: null,
          rate: 5, cap: '875.00', due: null, deductedFirst: null, deductedSecond: null, balance: null,
          pendingReasons: ['รอยืนยันฐานรายได้ สิทธิ์ และยอดหักจริงของทั้งสองงวด'],
        })),
      },
    };
  }

  async getAdvances(staffId: string) {
    const rows = await this.prisma.financeAdvance.findMany({
      where: { staffId }, orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.advanceRow(row));
  }

  async createAdvance(input: { staffId: string; date: string; amount: string }, idempotencyKey: string, actorId: string) {
    const date = new Date(input.date + 'T00:00:00Z');
    const amount = new Prisma.Decimal(input.amount);
    if (!Number.isFinite(date.getTime()) || dateOf(date) !== input.date || amount.lte(0)) {
      throw new BadRequestException('วันที่หรือยอดเงินทดรองไม่ถูกต้อง');
    }
    const staff = await this.prisma.staff.findUnique({ where: { staffID: input.staffId }, select: { staffID: true } });
    if (!staff) throw new NotFoundException('ไม่พบพนักงาน');
    try {
      const row = await this.prisma.financeAdvance.create({ data: { staffId: input.staffId, date, amount, idempotencyKey, actorId } });
      this.logger.log({ action: 'create-advance', advanceId: row.id, actorId });
      return this.advanceRow(row);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      const row = await this.prisma.financeAdvance.findUnique({ where: { actorId_idempotencyKey: { actorId, idempotencyKey } } });
      if (!row || row.staffId !== input.staffId || dateOf(row.date) !== input.date || !row.amount.eq(amount)) {
        throw new ConflictException('รหัสการบันทึกนี้ใช้กับรายการอื่นแล้ว');
      }
      return this.advanceRow(row);
    }
  }

  private advanceRow(row: { id: string; staffId: string; date: Date; amount: Prisma.Decimal }) {
    return {
      advanceId: row.id, staffId: row.staffId, date: dateOf(row.date), amount: row.amount.toFixed(2),
      deducted: '0.00', balance: row.amount.toFixed(2), applications: [],
    };
  }
}
