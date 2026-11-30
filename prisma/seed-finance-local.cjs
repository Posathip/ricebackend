const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
assert.equal(process.env.NODE_ENV === 'production', false, 'Local finance seed only');
assert.ok(
  url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' && url.port === '55438' &&
    url.username === 'rice_test' && /^\/rice_(test|refactor\w*)$/.test(url.pathname) && !url.search && !url.hash,
  'Use only the isolated rice_test database at 127.0.0.1:55438',
);
const password = process.env.FINANCE_E2E_PASSWORD;
assert.match(password ?? '', /^.{6,10}$/, 'Set FINANCE_E2E_PASSWORD for the local finance test account');

const db = new PrismaClient();
async function seed() {
  const company = await db.company.findFirstOrThrow({ where: { companyNameTH: 'Rice Smoke Company' } });
  const hash = await bcrypt.hash(password, 10);
  await db.$transaction([
    db.user.upsert({
      where: { email: 'rice-finance@example.test' },
      update: { hashpassword: hash, password: hash, roleUserLevel: 'Root-Admin' },
      create: { email: 'rice-finance@example.test', hashpassword: hash, password: hash, roleUserLevel: 'Root-Admin' },
    }),
    db.company.update({
      where: { companyID: company.companyID },
      data: {
        customerCode: '000123', membershipStatus: 'MEMBER',
        billingAddress: 'ที่อยู่ทดสอบ กรุงเทพมหานคร', billingTaxId: '0000000000000', billingBranch: '00000',
      },
    }),
  ]);
  console.log('Seeded local finance user and payer');
}
seed().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
