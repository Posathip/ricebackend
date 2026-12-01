import { Prisma } from '@prisma/client';
import { cropYearFee, healthCertificateFee, inspectionFee, noLoadingFee, totalsOf } from './finance-fee';

const t = (value: string) => new Prisma.Decimal(value);

describe('finance fees', () => {
  it('charges the membership fee flat through 120 t and per tonne above', () => {
    expect(inspectionFee(t('120'), true).subtotal).toBe('300.00');
    expect(inspectionFee(t('122'), true).subtotal).toBe('305.00');
    // 302.50 × 7% = 21.175: blocked until the VAT rounding rule is agreed.
    expect(() => inspectionFee(t('121'), true)).toThrow();
    expect(inspectionFee(t('120'), false).subtotal).toBe('600.00');
    expect(inspectionFee(t('121'), false).subtotal).toBe('605.00');
  });

  it('bills a no-load JOB 60 per shift with VAT', () => {
    expect(noLoadingFee()).toMatchObject({ subtotal: '60.00', vat: '4.20', total: '64.20', unit: 'แรง' });
  });

  it('charges Crop Year flat through 100 t and 5 per tonne above', () => {
    expect(cropYearFee(t('100')).subtotal).toBe('500.00');
    expect(cropYearFee(t('101')).subtotal).toBe('505.00');
  });

  it('charges Health Certificate per set and sums lines', () => {
    expect(healthCertificateFee(2).subtotal).toBe('600.00');
    expect(totalsOf([healthCertificateFee(), cropYearFee(t('25'))])).toEqual({ subtotal: '800.00', vat: '56.00', total: '856.00' });
  });

  it('refuses amounts that need an unagreed rounding rule', () => {
    expect(() => inspectionFee(t('121.001'), true)).toThrow();
  });
});
