import { buddhistYear2, documentNumbering } from './finance-number';

describe('finance document numbers', () => {
  it('formats numbers like the office forms', () => {
    expect(buddhistYear2('2026-11-03')).toBe('69');
    expect(documentNumbering.INVOICE.format(81, '2026-11-03')).toBe('691100081');
    expect(documentNumbering.RECEIPT.format(83, '2026-11-11')).toBe('691100083');
    expect(documentNumbering.BILLING_NOTE.format(1164, '2026-11-11')).toBe('001164');
    expect(documentNumbering.REMITTANCE.format(5, '2024-11-07')).toBe('RV-11-0005-67');
  });
});
