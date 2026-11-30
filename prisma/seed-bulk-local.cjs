// Bulk mock data for manual testing (run after seed-local.cjs and seed-finance-local.cjs).
//   node --env-file=.env prisma/seed-bulk-local.cjs
// Deterministic ids (f2900000-…) and upserts: re-running resets these rows to the same values.
// Everything is fictional. JOB numbers 91001–91055, certificate numbers 83001+, order bill numbers 92001+,
// certificate register numbers 93001+.
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');

const db = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid');
assert.equal(process.env.NODE_ENV === 'production', false, 'Local seed only');
assert.ok(
  db.protocol === 'postgresql:' && db.hostname === '127.0.0.1' && db.port === '55438' &&
    db.username === 'rice_test' && /^\/rice_(test|refactor\w*)$/.test(db.pathname) && !db.search && !db.hash,
  'Use only the isolated local test databases at 127.0.0.1:55438',
);

const prisma = new PrismaClient();
const id = (kind, n) => `f2900000-4567-4000-b${String(kind).padStart(3, '0')}-${String(n).padStart(12, '0')}`;
const at = (day, time) => new Date(`${day}T${time}:00+07:00`);
const pick = (list, i) => list[i % list.length];
// Daily screens open on today: most rows land on 1 Dec and the 30 Nov fixture day, the rest spread back two weeks.
const dayFor = (i, today, upTo30Nov) => (i < today ? '2026-12-01' : i < upTo30Nov ? '2026-11-30' : pick(DAYS, i));
const DAYS = ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25',
  '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01'];

const COMPANIES = [
  ['บริษัท ข้าวทองสยาม จำกัด', 'Siam Golden Rice Co., Ltd.', 'MEMBER'],
  ['บริษัท รวงข้าวเจริญ จำกัด', 'Ruang Khao Charoen Co., Ltd.', 'MEMBER'],
  ['บริษัท อีสานไรซ์เทรด จำกัด', 'Isan Rice Trade Co., Ltd.', 'NON_MEMBER'],
  ['บริษัท เจ้าพระยาธัญญา จำกัด', 'Chao Phraya Thanya Co., Ltd.', 'MEMBER'],
  ['บริษัท ข้าวหอมทุ่งกุลา จำกัด', 'Thung Kula Hom Rice Co., Ltd.', 'NON_MEMBER'],
  ['บริษัท สุพรรณเมล็ดทอง จำกัด', 'Suphan Golden Grain Co., Ltd.', 'MEMBER'],
  ['บริษัท ไทยพาราไรซ์ จำกัด', 'Thai Para Rice Co., Ltd.', 'MEMBER'],
  ['บริษัท อันดามันอะกรี จำกัด', 'Andaman Agri Co., Ltd.', null], // billing data incomplete on purpose
  ['บริษัท นครสวรรค์ไรซ์มิลล์ จำกัด', 'Nakhon Sawan Rice Mill Co., Ltd.', null],
  ['บริษัท ลุ่มน้ำโขงเกรน จำกัด', 'Mekong Basin Grain Co., Ltd.', 'NON_MEMBER'],
];
const CHECKERS = ['สมชาย ใจดี', 'วิไล ศรีสุข', 'ประเสริฐ ทองคำ', 'อรทัย มั่นคง', 'ธนพล แก้วใส', 'สุนีย์ บุญมา', 'กิตติ พรหมดี', 'มาลี รุ่งเรือง'];
const GROUPS = [['กลุ่มภาคกลาง', '#FDE2B8'], ['กลุ่มอีสาน', '#CDE7F7'], ['กลุ่มท่าเรือ', '#E3D7F5']];
const PLACES = [
  ['โกดังสุพรรณบุรี 1', 'Suphan Buri Warehouse 1', 'เมืองสุพรรณบุรี', 'สุพรรณบุรี', 0],
  ['โรงสีอยุธยาธัญญา', 'Ayutthaya Thanya Rice Mill', 'บางปะอิน', 'พระนครศรีอยุธยา', 0],
  ['โกดังนครสวรรค์', 'Nakhon Sawan Warehouse', 'เมืองนครสวรรค์', 'นครสวรรค์', 0],
  ['โกดังร้อยเอ็ด', 'Roi Et Warehouse', 'สุวรรณภูมิ', 'ร้อยเอ็ด', 1],
  ['โรงสีอุบลเจริญ', 'Ubon Charoen Rice Mill', 'วารินชำราบ', 'อุบลราชธานี', 1],
  ['ท่าเรือแหลมฉบัง B3', 'Laem Chabang Port B3', 'ศรีราชา', 'ชลบุรี', 2],
  ['ท่าเรือกรุงเทพ คลองเตย', 'Bangkok Port Khlong Toei', 'คลองเตย', 'กรุงเทพมหานคร', 2],
];
const RICES = [
  ['ข้าวหอมมะลิไทย', 'Thai Hom Mali Rice', 'T-HM', '01', '11', 'ข้าวหอม'],
  ['ข้าวขาว 5%', 'Thai White Rice 5%', 'T-W5', '02', '21', 'ข้าวขาว'],
  ['ข้าวขาว 25%', 'Thai White Rice 25%', 'T-W25', '02', '24', 'ข้าวขาว'],
  ['ข้าวนึ่ง', 'Thai Parboiled Rice', 'T-PB', '03', '31', 'ข้าวนึ่ง'],
  ['ข้าวเหนียวขาว', 'Thai Glutinous Rice', 'T-GL', '04', '41', 'ข้าวเหนียว'],
  ['ข้าวกล้องหอมมะลิ', 'Thai Brown Hom Mali Rice', 'T-BHM', '01', '15', 'ข้าวหอม'],
];
const PACKINGS = [['PP bag 50 kg', 'BAGS'], ['PP bag 25 kg', 'BAGS'], ['Jumbo bag 1,000 kg', 'BAGS'], ['Carton 10 x 1 kg', 'CARTONS']];
const DEST = ['Singapore', 'Hong Kong', 'Philippines', 'Malaysia', 'China', 'Japan', 'South Africa', 'United States'];
const VESSELS = ['MV SIAM STAR', 'MV GOLDEN GRAIN', 'MV ORIENT PEARL', 'MV CHAO PHRAYA', 'MV ANDAMAN SEA', 'MV MEKONG'];
const JOB_TYPES = ['Checkweight', 'Checkweight', 'Checkweight', 'Checkweight', 'Checkweight', 'งดบรรทุก', 'คุมขนถ่าย', 'Checkweight', 'เก็บตัวอย่าง', 'Checkweight'];

function upsert(model, key, value, fields) {
  return model.upsert({ where: { [key]: value }, create: { [key]: value, ...fields }, update: fields });
}

async function seed(tx) {
  // master data
  for (const [i, [th, en, membership]] of COMPANIES.entries()) {
    await upsert(tx.company, 'companyID', id(1, i), {
      companyNameTH: th, companyNameEN: en, companyDescription: 'บริษัทจำลองสำหรับทดสอบ',
      ...(membership
        ? { customerCode: String(200 + i).padStart(6, '0'), membershipStatus: membership,
            billingAddress: `${10 + i} ถนนจำลอง แขวงทดสอบ เขตบางรัก กรุงเทพมหานคร 10500`,
            billingTaxId: `01055${String(60000000 + i * 1111).slice(0, 8)}`, billingBranch: '00000' }
        : { customerCode: null, membershipStatus: null, billingAddress: null, billingTaxId: null, billingBranch: null }),
    });
  }
  const staff = [];
  for (const [i, name] of CHECKERS.entries()) {
    staff.push(await upsert(tx.staff, 'email', `checker${i + 1}@example.test`, {
      staffNo: 1001 + i, staffName: name, phone: `08100000${String(i).padStart(2, '0')}`, position: 'Checker',
      fundMemberNo: `F${String(500 + i).padStart(5, '0')}`,
    }));
  }
  for (const [i, [name, color]] of GROUPS.entries()) {
    await upsert(tx.goDownGroup, 'goDownGroupID', id(3, i), { goDownGroupName: name, goDownColor: color });
  }
  for (const [i, [th, en, amphoe, changwat, group]] of PLACES.entries()) {
    await upsert(tx.surveyName, 'surveyNameID', id(4, i), {
      surveyNameTH: th, surveyNameEN: en, amphoes: amphoe, changwat, goDownGroupID: id(3, group),
    });
  }
  for (const [i, [th, en, t, c1, c2, type]] of RICES.entries()) {
    await upsert(tx.riceManage, 'riceManageID', id(5, i), {
      riceNameThai: th, riceNameEng: en, riceCodeT: t, riceCode1: c1, riceCode2: c2, riceType: type,
    });
  }
  for (const [i, [name, unit]] of PACKINGS.entries()) {
    await upsert(tx.packing, 'packingID', id(6, i), { packingName: name, unit });
  }

  // licences: 12 permits × 2 items
  const items = [];
  for (let p = 0; p < 12; p++) {
    const licenseNumber = String(5500000000000 + p * 7919);
    const company = COMPANIES[p % COMPANIES.length];
    const issue = pick(DAYS, p);
    const permit = await upsert(tx.dataFromGoverment, 'licenseNumber', licenseNumber, {
      fullLicenseNumber: `03081I${licenseNumber}`, exporter: company[0].replace(/^บริษัท |\s*จำกัด$/g, ''), exporterNoCut: company[0],
      recipient: `${pick(DEST, p)} Buyer Ltd.`, buyer: `${pick(DEST, p)} Buyer Ltd.`, exportAgent: 'สมหญิง', exportAgentNoCut: 'นางสาวสมหญิง ทดสอบ',
      companyTax: `01055${String(60000000 + (p % 10) * 1111).slice(0, 8)}`, telephone: '021234567', product: pick(RICES, p)[0],
      issueDate: at(issue, '09:00'), expiredDate: new Date(at(issue, '09:00').getTime() + 60 * 86_400_000), exportDate: at(issue, '12:00'),
      buyerCountry: pick(DEST, p), destinationCountry: pick(DEST, p), exportBy: 'SEA', vehicle: pick(VESSELS, p),
      portName: p % 3 === 0 ? 'กรุงเทพ' : 'แหลมฉบัง', currency: 'USD', exchangeRate: 33.25 + (p % 5) * 0.15, permitConditions: 'MOCK DATA',
    });
    for (let k = 0; k < 2; k++) {
      const rice = pick(RICES, p + k);
      const kg = 300_000 + ((p * 3 + k) % 6) * 50_000;
      const licenseDetailID = id(10, p * 2 + k);
      await upsert(tx.licenseDetail, 'licenseDetailID', licenseDetailID, {
        permitId: permit.dataID, licenseNumber, tariffType: '1006.30', netWeightW: 50, netWeightTON: kg / 1000, netWeightUnit: 'TON',
        netWeightKGM: kg, netWeightUnitKGM: 'KGM', quantity: kg / 50, quantityUnit: 'BAGS', pricePerUnit: 480 + k * 35 + p,
        currencyPerTON: 'USD', fob: (480 + k * 35 + p) * kg / 1000, price: (480 + k * 35 + p) * kg / 1000, incoterms: 'FOB',
        productDescription: rice[0], productDescriptionNotCut: `${rice[0]} บรรจุกระสอบ 50 กก.`,
      });
      items.push({ licenseDetailID, licenseNumber, kg, rice: rice[0], company, permitIndex: p, used: 0 });
    }
  }

  // 55 inspection requests: 25 today, 20 on 30 Nov, 10 spread over earlier days
  let certNo = 83001;
  for (let r = 0; r < 55; r++) {
    const day = dayFor(r, 25, 45);
    const item = items[(r * 5) % items.length];
    const company = item.company;
    const place = pick(PLACES, r);
    const checker = staff[r % staff.length];
    const type = pick(JOB_TYPES, r);
    const dispatched = r % 10 !== 9; // every 10th request still waits for dispatch
    const startHour = 8 + (r % 7);
    const time = at(day, `${String(startHour).padStart(2, '0')}:${r % 2 ? '30' : '00'}`);
    const stop = at(day, `${String(startHour + 2 + (r % 3)).padStart(2, '0')}:${r % 2 ? '30' : '00'}`);
    const requestID = id(20, r);
    const jobID = dispatched ? 91001 + r : null;
    const vessel = pick(VESSELS, r);
    const tons = 20 + (r % 7) * 15; // 20–110 t, some above the 120 t fee step when two items
    const bags = tons * 20;

    await upsert(tx.request, 'requestID', requestID, {
      companyName: company[0], companyNameEng: company[1], requestBy: pick(['สมหญิง', 'กมล', 'วรรณา', 'ชยพล'], r),
      requestDate: time, shippingDateTime: time, surveyLocateNameThai: place[0], surveyLocateNameEng: place[1],
      surveyPaidBy: company[0], payer: company[0], surveyProvince: place[3], surveySubDistrict: place[2],
      telInspector: '0899999999', telDebtor: '021234567', licenseNumber: item.licenseNumber, portName: 'แหลมฉบัง',
      status: dispatched ? 'completed' : 'incomplete', jobID, jobName: dispatched ? type : null,
      specialJob: dispatched && r % 6 === 0 ? 'a' : null, staffID: dispatched ? checker.staffID : null,
      startTimeOperation: dispatched && r % 4 !== 3 ? time : null, stopTimeOperation: dispatched && r % 4 !== 3 ? stop : null,
    });

    const descCount = r % 4 === 0 ? 2 : 1;
    for (let d = 0; d < descCount; d++) {
      const kg = (tons / descCount) * 1000;
      const descriptionID = id(21, r * 2 + d);
      await upsert(tx.description, 'descriptionID', descriptionID, {
        requestId: requestID, destination: pick(DEST, r + d), riceType: item.rice, vehicleName: vessel,
        marker: `MOCK-${91001 + r}`, licenseNumber: item.licenseNumber, licenseDetailID: item.licenseDetailID, index: d + 1,
        quantity: bags / descCount, quantityUnit: 'BAGS', grossWeight: 50.2, netWeightW: 50, netWeightKGM: kg, netWeightTON: kg / 1000,
      });
      if (!dispatched || type !== 'Checkweight') continue;

      const weighed = r % 5 !== 4; // some Checkweight jobs still wait for weighing
      const nett = weighed ? kg - (r % 3) * 250 : null;
      if (weighed) item.used += nett;
      const checkWeightID = id(22, r * 2 + d);
      await upsert(tx.validate_Check_Weight, 'checkWeightID', checkWeightID, {
        jobID, requestID, descriptionID, status: weighed, supplierName: company[0], staffID: checker.staffID,
        staffName: checker.staffName, time, noOfBags: bags / descCount, grossWeight: 50.2, netWeightW: 50, netWeightTon: kg / 1000,
        totalGrossWeight: weighed ? nett + (bags / descCount) * 0.2 : null, totalNetWeight: nett,
        totalTareWeight: weighed ? (bags / descCount) * 0.2 : null, remainWeight: null, goDown: 'แหลมฉบัง',
        loadingDetails: r % 3 === 0 ? 'Container' : 'Loading', specialJob: r % 6 === 0 ? 'a' : null,
        note: 'ข้อมูลจำลอง', vehicleName: vessel, riceName: item.rice, quantity: bags / descCount,
      });
      if (!weighed) continue;

      const issued = r % 3 !== 2; // about two thirds issued, the rest are drafts
      await upsert(tx.certificatesheet, 'checkWeightID', checkWeightID, {
        jobID, certNo: issued ? certNo : null, paperNoOriginal: issued ? certNo * 2 : null, paperNoCopy: issued ? certNo * 2 + 1 : null,
        licenseNumber: item.licenseNumber, index: d + 1, specialJob: r % 6 === 0 ? 'a' : null, companyName: company[0],
        surveyLocateNameThai: place[0], portName: 'แหลมฉบัง', destination: pick(DEST, r + d), netWeightTON: nett / 1000,
        riceType: item.rice, dateCheckWeight: time, dateCertificate: issued ? time : null, dateOfLoading: time,
        quantity: bags / descCount, unit: 'BAGS', descriptionOfGoodsLine1: pick(RICES, r)[1].toUpperCase(),
        packingLine1: '50 KG NET PER BAG', shipper: company[1], goDown: place[1], shippingPort: 'LAEM CHABANG',
        carryingVessel: vessel, marks: 'xxxxxx', totalGrossWeight: nett + (bags / descCount) * 0.2,
        totalTareWeight: (bags / descCount) * 0.2, totalNettWeight: nett, status: issued, applyGodown: true,
      });
      if (issued) certNo += 1;
    }
  }

  // remaining weight per licence item = item weight − confirmed weighing
  for (const item of items) {
    await upsert(tx.bufferRemain, 'licenseDetailID', item.licenseDetailID, { MaximumWeight: item.kg, remainNetWeightKGM: item.kg - item.used });
  }

  // 30 lab order bills (10 per category) and 30 certificate register entries: 14 today, 14 on 30 Nov, 2 earlier
  for (let b = 0; b < 30; b++) {
    const day = dayFor(b, 14, 28);
    const company = pick(COMPANIES, b)[0];
    const orderBillID = id(30, b);
    const date = at(day, '13:00');
    await upsert(tx.orderBill, 'orderBillID', orderBillID, { status: b % 3 === 0 ? 'incomplete' : 'complete', date });
    const orderNo = String(92001 + b);
    if (b % 3 === 0) {
      await upsert(tx.physicalAnalysis, 'physicalAnalysisID', id(31, b), {
        orderBillID, orderNo, date, companyName: company, physicalAnalysis: true,
        physicalChemical: pick([['อมิโลส'], ['ย้อมสีด้วยไอโอดีน', 'สลายด่าง'], ['ทดสอบความเก่า-ใหม่'], []], b),
        totalPrice: 350 + (b % 4) * 150, note: 'ข้อมูลจำลอง',
      });
    } else if (b % 3 === 1) {
      await upsert(tx.extraInvoice, 'extraInvoiceID', id(32, b), {
        orderBillID, orderNo, date, companyName: company, numberSample: 1 + (b % 4), pricePerUnit: 150,
        totalPrice: (1 + (b % 4)) * 150, note: 'ข้อมูลจำลอง',
      });
    } else {
      const n1 = 1 + (b % 3), n2 = b % 2;
      await upsert(tx.sellingLiquids, 'sellingLiquidsID', id(33, b), {
        orderBillID, orderNo, date, companyName: company, liquidsBoolean: true,
        numberNo1: n1, pricePerUnitNo1: 100, totalPriceNo1: n1 * 100, numberNo2: n2, pricePerUnitNo2: 150, totalPriceNo2: n2 * 150,
      });
    }
  }
  const TYPES = ['PH', 'CY', 'CYO', 'CO', 'CC', 'JS'];
  for (let e = 0; e < 30; e++) {
    await upsert(tx.entireCertificate, 'entireCertificateID', id(40, e), {
      orderbillNo: 93001 + e, certificateType: pick(TYPES, e), shipper: pick(COMPANIES, e)[0], destination: pick(DEST, e),
      invoice: `INV-${2600 + e}`, shipping: pick(VESSELS, e), statusAccounting: e % 3 !== 0,
      note: 'ข้อมูลจำลอง', date: at(dayFor(e, 14, 28), '10:00'),
    });
  }
}

async function main() {
  await prisma.$transaction((tx) => seed(tx), { timeout: 60_000 });
  const counts = await Promise.all([
    prisma.request.count(), prisma.validate_Check_Weight.count(), prisma.certificatesheet.count(),
    prisma.orderBill.count(), prisma.entireCertificate.count(), prisma.dataFromGoverment.count(), prisma.company.count(), prisma.staff.count(),
  ]);
  console.log('Bulk mock data seeded. Totals now — requests %d, checkweight %d, certificates %d, order bills %d, register %d, licences %d, companies %d, staff %d', ...counts);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
