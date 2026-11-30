const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const db = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
assert.equal(process.env.NODE_ENV === 'production', false, 'Local seed only');
assert.ok(
  db.protocol === 'postgresql:' && db.hostname === '127.0.0.1' && db.port === '55438' &&
    db.username === 'rice_test' && /^\/rice_(test|refactor\w*)$/.test(db.pathname) && !db.search && !db.hash,
  'Use only the isolated rice_test database at 127.0.0.1:55438',
);

const prisma = new PrismaClient();
const date = process.env.RICE_FIXTURE_DATE ?? new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Bangkok', dateStyle: 'short',
}).format(new Date());
const at = (time, day = date) => new Date(`${day}T${time}:00+07:00`);
assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(at('12:00').toISOString().slice(0, 10), date);
const prior = new Date(at('12:00').getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
const id = (n) => `f1900000-4567-4000-a001-${String(n).padStart(12, '0')}`;
const email = 'rice-smoke@example.test';
const company = 'Rice Smoke Company';
const otherCompany = 'บริษัท ข้าวทดสอบอ่าวไทย จำกัด';
const warehouse = 'โกดังทดสอบ บางรัก';
const rice = 'ข้าวหอมมะลิไทย';
const port = 'แหลมฉบัง';
const vessel = 'MV RICE TEST';
const firstLicense = '1234567890123';
const secondLicense = '9900000000002';

function upsert(model, key, value, fields) {
  return model.upsert({
    where: { [key]: value },
    create: { [key]: value, ...fields },
    update: fields,
  });
}

async function seed(tx, hash) {
  await upsert(tx.user, 'email', email, {
    hashpassword: hash, password: hash, roleUserLevel: 'User',
  });
  const checker = await tx.staff.upsert({
    where: { email },
    create: { email, staffNo: 1, staffName: 'Smoke Checker', phone: '0800000001', position: 'Checker' },
    update: { staffName: 'Smoke Checker', phone: '0800000001', position: 'Checker' },
  });
  const secondChecker = await upsert(tx.staff, 'email', 'checker-two@example.test', {
    staffNo: 902, staffName: 'พนักงานทดสอบ สอง', phone: '0800000002', position: 'Checker',
  });
  await upsert(tx.company, 'companyID', id(1), {
    companyNameTH: company, companyNameEN: company, companyDescription: 'บริษัทจำลองสำหรับทดสอบในเครื่อง',
  });
  await upsert(tx.company, 'companyID', id(2), {
    companyNameTH: otherCompany, companyNameEN: 'Gulf Rice Test Co., Ltd.', companyDescription: 'ลูกค้าจำลองบริษัทที่สอง',
  });
  await upsert(tx.goDownGroup, 'goDownGroupID', id(3), {
    goDownGroupName: 'กลุ่มโกดังทดสอบ', goDownColor: '#D9F0DC',
  });
  await upsert(tx.surveyName, 'surveyNameID', id(4), {
    surveyNameTH: warehouse, surveyNameEN: 'Bang Rak Test Warehouse',
    amphoes: 'บางรัก', changwat: 'กรุงเทพมหานคร', goDownGroupID: id(3),
  });
  await upsert(tx.packing, 'packingID', id(5), { packingName: 'Polypropylene bag', unit: 'BAGS' });
  await upsert(tx.packing, 'packingID', id(6), { packingName: 'Jumbo bag', unit: 'BAGS' });
  await upsert(tx.riceManage, 'riceManageID', id(7), {
    riceNameThai: rice, riceNameEng: 'Thai Hom Mali Rice', riceCodeT: 'TEST-01', riceCode1: '01', riceCode2: '01', riceType: 'ข้าวหอม',
  });
  await upsert(tx.riceManage, 'riceManageID', id(8), {
    riceNameThai: 'ข้าวขาว 5%', riceNameEng: 'Thai White Rice 5%', riceCodeT: 'TEST-02', riceCode1: '02', riceCode2: '02', riceType: 'ข้าวขาว',
  });
  await upsert(tx.cerfificateDetail, 'certificateDetailID', id(9), {
    DescriptionOfGoods: 'THAI HOM MALI RICE', Packing: '50 KG NET PER BAG',
  });

  for (const [index, licenseNumber, exporter, maxKg] of [
    [0, firstLicense, company, 150_000],
    [1, secondLicense, otherCompany, 100_000],
  ]) {
    const permit = await upsert(tx.dataFromGoverment, 'licenseNumber', licenseNumber, {
      fullLicenseNumber: `A-${licenseNumber}`, exporter, exporterNoCut: exporter,
      recipient: 'Example Buyer', buyer: 'Example Buyer', exportAgent: 'Example Agent',
      companyTax: '0000000000000', telephone: '0800000000', product: rice,
      issueDate: at('08:00', prior), expiredDate: new Date(at('12:00').getTime() + 60 * 86_400_000),
      exportDate: at('12:00'), buyerCountry: 'Singapore', destinationCountry: 'Singapore',
      exportBy: 'SEA', vehicle: vessel, portName: port, currency: 'USD', exchangeRate: 34.5,
      permitConditions: 'LOCAL FIXTURE',
    });
    const licenseDetailID = id(20 + index);
    await upsert(tx.licenseDetail, 'licenseDetailID', licenseDetailID, {
      permitId: permit.dataID, licenseNumber, tariffType: '1006.30', netWeightW: 50,
      netWeightTON: maxKg / 1_000, netWeightUnit: 'TON', netWeightKGM: maxKg,
      netWeightUnitKGM: 'KGM', quantity: maxKg / 50, quantityUnit: 'BAGS',
      pricePerUnit: 520, currencyPerTON: 'USD', fob: 520 * maxKg / 1_000,
      price: 520 * maxKg / 1_000, incoterms: 'FOB', productDescription: rice,
    });
    await upsert(tx.bufferRemain, 'licenseDetailID', licenseDetailID, {
      MaximumWeight: maxKg,
      remainNetWeightKGM: maxKg - (index === 0 ? 41_000 : 15_000),
    });
  }

  const jobs = [
    { n: 0, job: 90001, type: 'งดบรรทุก', time: '08:30', close: '10:00', sp: 'a' },
    { n: 1, time: '09:00', second: true },
    { n: 2, job: 90002, type: 'คุมขนถ่าย', time: '17:30', close: '19:00', second: true },
    { n: 3, job: 90003, type: 'Checkweight', time: '10:00', close: '11:00', kg: 10_000 },
    { n: 4, job: 90004, type: 'Checkweight', time: '11:00', close: '14:00', kg: 16_000, checked: true },
    { n: 5, job: 90005, type: 'Checkweight', time: '15:00', close: '18:30', kg: 25_000, checked: true, cert: 81005, sp: 'b' },
    { n: 6, job: 90006, type: 'Checkweight', time: '09:30', close: '12:00', kg: 15_000, checked: true, cert: 81004, second: true, day: prior },
    { n: 7, job: 90007, type: 'Checkweight', time: '08:00', close: '09:00', kg: 12_000, checked: true, day: '2025-12-15' },
    { n: 8, job: 90008, type: 'Checkweight', time: '09:00', close: '10:00', kg: 13_000, checked: true, day: '2025-12-15' },
    { n: 9, job: 90009, type: 'Checkweight', time: '10:00', close: '11:00', kg: 14_000, checked: true, day: '2025-12-15' },
    { n: 10, job: 90010, type: 'Checkweight', time: '11:00', close: '12:00', kg: 15_000, checked: true, day: '2025-12-15' },
  ];
  for (const job of jobs) {
    const requestID = job.n === 0 ? 'd1234567-a123-4000-a123-123456789101' : id(30 + job.n);
    const descriptionID = job.n === 0 ? 'd1234567-a123-4000-a123-123456789102' : id(40 + job.n);
    const day = job.day ?? date;
    const account = job.second ? otherCompany : company;
    const person = job.second ? secondChecker : checker;
    const licenseNumber = job.second ? secondLicense : firstLicense;
    const time = at(job.time, day);
    const kg = job.kg ?? 5_000;

    await upsert(tx.request, 'requestID', requestID, {
      companyName: account, companyNameEng: job.second ? 'Gulf Rice Test Co., Ltd.' : company, requestBy: 'ผู้ขอตรวจทดสอบ',
      requestDate: time, shippingDateTime: time,
      surveyLocateNameThai: warehouse, surveyLocateNameEng: 'Bang Rak Test Warehouse',
      surveyPaidBy: account, payer: account, surveyProvince: 'กรุงเทพมหานคร', surveySubDistrict: 'บางรัก',
      telInspector: '0800000001', telDebtor: '0800000002', licenseNumber, portName: port,
      status: job.job ? 'completed' : 'incomplete', jobID: job.job ?? null, jobName: job.type ?? null,
      staffID: job.job ? person.staffID : null, specialJob: job.sp ?? null,
      startTimeOperation: job.close ? time : null, stopTimeOperation: job.close ? at(job.close, day) : null,
    });
    await upsert(tx.description, 'descriptionID', descriptionID, {
      requestId: requestID, destination: 'Singapore', riceType: rice, vehicleName: vessel,
      marker: 'LOCAL TEST', licenseNumber, licenseDetailID: id(job.second ? 21 : 20), index: 1,
      quantity: kg / 50, quantityUnit: 'BAGS', grossWeight: 50.2, netWeightW: 50,
      netWeightKGM: kg, netWeightTON: kg / 1_000,
    });
    if (job.type !== 'Checkweight') continue;

    const checkWeightID = id(50 + job.n);
    const gross = kg + (kg / 50) * 0.2;
    await upsert(tx.validate_Check_Weight, 'checkWeightID', checkWeightID, {
      jobID: job.job, requestID, descriptionID, status: Boolean(job.checked), supplierName: account,
      staffID: person.staffID, staffName: person.staffName, time, noOfBags: kg / 50,
      grossWeight: 50.2, netWeightTon: kg / 1_000, netWeightW: 50,
      totalGrossWeight: job.checked ? gross : null, totalNetWeight: job.checked ? kg : null,
      totalTareWeight: job.checked ? gross - kg : null, remainWeight: job.second ? 85_000 : 109_000,
      statusContinue: job.job === 90004 ? 'ต่อ' : null,
      goDown: warehouse, loadingDetails: 'Loading', specialJob: job.sp ?? null,
      note: 'รายการจำลอง', vehicleName: vessel, riceName: rice, quantity: kg / 50,
    });
    if (!job.checked) continue;

    await upsert(tx.certificatesheet, 'checkWeightID', checkWeightID, {
      jobID: job.job, certNo: job.cert ?? null,
      paperNoOriginal: job.cert ? job.cert * 2 : null, paperNoCopy: job.cert ? job.cert * 2 + 1 : null,
      licenseNumber, specialJob: job.sp ?? null, companyName: account, surveyLocateNameThai: warehouse,
      portName: port, destination: 'Singapore', netWeightTON: kg / 1_000, riceType: rice,
      dateCheckWeight: time, dateCertificate: job.cert ? time : null, dateOfLoading: time,
      quantity: kg / 50, unit: 'BAGS', descriptionOfGoodsLine1: 'THAI HOM MALI RICE',
      packingLine1: '50 KG NET PER BAG', shipper: account, goDown: warehouse, shippingPort: port,
      carryingVessel: vessel, totalGrossWeight: gross, totalTareWeight: gross - kg, totalNettWeight: kg,
      status: Boolean(job.cert),
    });
  }

  const billDate = at('13:00');
  for (const [index, status] of [[0, 'incomplete'], [1, 'complete'], [2, 'incomplete']]) {
    await upsert(tx.orderBill, 'orderBillID', id(70 + index), { status, date: billDate });
  }
  await upsert(tx.physicalAnalysis, 'physicalAnalysisID', id(73), {
    orderBillID: id(70), orderNo: '90101', date: billDate, companyName: company,
    physicalAnalysis: true, physicalChemical: ['Moisture'], totalPrice: 350, note: 'วิเคราะห์ตัวอย่างจำลอง',
  });
  await upsert(tx.extraInvoice, 'extraInvoiceID', id(74), {
    orderBillID: id(71), orderNo: '90102', date: billDate, companyName: otherCompany,
    numberSample: 2, pricePerUnit: 150, totalPrice: 300, note: 'ส่งการเงินแล้ว',
  });
  await upsert(tx.sellingLiquids, 'sellingLiquidsID', id(75), {
    orderBillID: id(72), orderNo: '90103', date: billDate, companyName: company,
    liquidsBoolean: true, numberNo1: 2, pricePerUnitNo1: 100, totalPriceNo1: 200,
    numberNo2: 1, pricePerUnitNo2: 150, totalPriceNo2: 150,
  });

  for (const [index, certificateType] of ['PH', 'CY', 'CYO', 'CO', 'CC', 'JS', 'PH'].entries()) {
    await upsert(tx.entireCertificate, 'entireCertificateID', id(80 + index), {
      orderbillNo: 90201 + index, certificateType, shipper: index % 2 ? otherCompany : company,
      destination: 'Singapore', invoice: `TEST-${index + 1}`, shipping: vessel,
      statusAccounting: index % 2 === 1 || index === 6, note: 'ทะเบียนใบรับรองจำลอง', date: billDate,
    });
  }

  assert.equal(await tx.request.count({ where: { jobID: { in: jobs.flatMap((job) => job.job ?? []) } } }), 10);
  assert.equal(await tx.validate_Check_Weight.count({ where: { descriptionID: 'd1234567-a123-4000-a123-123456789102' } }), 0);
}

async function main() {
  const hash = await bcrypt.hash('RiceT2026', 10);
  await prisma.$transaction((tx) => seed(tx, hash), { timeout: 15_000 });
  console.log(`Seeded local test data for ${date} and ${prior}. Licenses: ${firstLicense}, ${secondLicense}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
