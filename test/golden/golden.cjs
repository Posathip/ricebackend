/**
 * Golden-master for the database refactor (doc/SPEC-DB-REFACTOR.md).
 *
 *   node test/golden/golden.cjs capture <out.json>          # run the scenario on a freshly seeded DB
 *   node test/golden/golden.cjs compare <base.json> <cur.json> [phase]
 *
 * The scenario reads every screen the web uses, then walks one new job through the whole
 * business flow (request → dispatch → time → weight → certificate → lab / register → invoice →
 * billing note → receipt → remittance) and reads everything again. Ids, timestamps and today's
 * date are normalised so two runs on the same seed compare equal. `compare` applies only the
 * per-phase allowances in ./allow.cjs; any other difference means business logic changed.
 */
const fs = require('node:fs');
const path = require('node:path');

const base = process.env.RICE_API_URL ?? 'http://127.0.0.1:4100';
const day = process.env.E2E_JOB_DATE ?? '2026-11-30';
const prior = '2026-11-23';
const billDay = '2025-12-15';
const LICENSE = '1234567890123';
const LICENSE_ITEM = 'f1900000-4567-4000-a001-000000000020';
const NEW_JOB = 90020;

async function call(method, url, headers, body) {
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

async function login(email, password) {
  const r = await call('POST', '/auth/login', { 'Content-Type': 'application/json' }, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return { Authorization: 'Bearer ' + r.body.accessToken, 'Content-Type': 'application/json' };
}

function reads(tag) {
  return [
    ['GET', `/trade/getrequestbydate?date=${day}`],
    ['GET', `/trade/getrequestbydate?date=${prior}`],
    ['GET', `/trade/getrequestbydate?date=${billDay}`],
    ['GET', `/trade/licensequery?licenseNo=${LICENSE}`],
    ['GET', `/trade/licensequery?licenseNo=9900000000002`],
    ['GET', '/trade/inspectplace'],
    ['GET', `/recordnotification/licensehistory?licensenumber=${LICENSE}`],
    ['GET', `/recordnotification/licensehistory?licensenumber=9900000000002`],
    ['GET', `/recordnotification/getcheckweightdatafilterbydate?date=${day}`],
    ['GET', `/recordnotification/getcheckweightdatafilterbydate?date=${prior}`],
    ['GET', `/certificate/getcertificatebydate?date=${day}`],
    ['GET', `/certificate/getcertificatebydate?date=${prior}`],
    ['GET', `/certificate/certificatehistory?licensenumber=${LICENSE}`],
    ['GET', `/certificate/certificatehistorybydate?startdate=${prior}&enddate=${day}`],
    ['GET', '/certificate/certificatehistorybymonth?month=11&year=2026'],
    ['GET', `/statistic/filterstatisticdata?startdate=2026-11-01&enddate=${day}`],
    ['GET', '/entirecertificate/getdata'],
    ['GET', '/entirecertificate/latestnumber?type=PH'],
    ['GET', '/entirecertificate/latestnumber?type=CY'],
    ['GET', `/entirecertificate/filterbyday?type=All&startDate=${day}T00:00:00%2B07:00&endDate=${day}T23:59:59.999%2B07:00`],
    ['GET', `/orderbill/getorderbilldatabydate?date=${day}`],
    ['GET', '/admin/getallstaff'],
    ['GET', '/admin/getcompanydata'],
    ['GET', '/admin/getallsurveyname?page=1&limit=100'],
    ['GET', '/admin/getallgodowngroup'],
    ['GET', '/admin/getallpacking'],
    ['GET', '/admin/getallrice'],
    ['GET', `/finance/getinvoicejobs?from=${day}&to=${day}&page=1`],
    ['GET', `/finance/getinvoicejobs?from=${billDay}&to=${billDay}&page=1`],
    ['GET', '/finance/getbillingsources?sourceType=ANALYSIS&page=1'],
    ['GET', '/finance/getbillingsources?sourceType=HEALTH_CERTIFICATE&page=1'],
    ['GET', '/finance/getwages?month=2026-11&period=2'],
    ['GET', '/finance/getwages?month=2025-12&period=1'],
    ['GET', `/finance/getreceiptreport?month=${day.slice(0, 7)}`],
    ['GET', '/finance/getdocuments?type=INVOICE&page=1'],
    ['GET', '/finance/getdocuments?type=BILLING_NOTE&page=1'],
    ['GET', '/finance/getdocuments?type=RECEIPT&page=1'],
  ].map(([m, u]) => ({ tag, m, u }));
}

async function capture() {
  const user = await login(process.env.E2E_EMAIL ?? 'rice-smoke@example.test', process.env.E2E_PASSWORD ?? 'RiceT2026');
  const admin = await login(process.env.FINANCE_E2E_EMAIL ?? 'rice-finance@example.test', process.env.FINANCE_E2E_PASSWORD ?? 'RiceF2026');
  const out = [];
  const rec = async (name, method, url, body, headers = admin) => {
    const r = await call(method, url, headers, body);
    out.push({ name, method, url, req: body, status: r.status, body: r.body });
    return r;
  };
  const runReads = async (tag) => { for (const r of reads(tag)) await rec(`${r.tag} ${r.u}`, r.m, r.u); };

  await runReads('before');
  await rec('user can read requests', 'GET', `/trade/getrequestbydate?date=${day}`, undefined, user);

  // 1) inspection request on the first license
  await rec('createrequest', 'POST', '/trade/createrequest', {
    companyName: 'Rice Smoke Company', payer: 'Rice Smoke Company', requestBy: 'ผู้ขอตรวจ golden',
    requestDate: `${day}T13:00:00.000+07:00`, shippingDateTime: `${day}T13:00:00.000+07:00`,
    surveyLocateNameThai: 'โกดังทดสอบ บางรัก', surveyLocateNameEng: 'Bang Rak Test Warehouse', surveyPaidBy: 'Rice Smoke Company',
    surveyProvince: 'กรุงเทพมหานคร', surveySubDistrict: 'บางรัก', telInspector: '0800000009', telDebtor: '0800000008',
    licenseNumber: LICENSE,
    description: [
      { licenseDetailID: LICENSE_ITEM, index: 1, destination: 'Singapore', riceType: 'ข้าวหอมมะลิไทย', vehicleName: 'MV GOLDEN',
        marker: 'GOLDEN', licenseNumber: LICENSE, quantity: 400, quantityUnit: 'BAGS', grossWeight: 50.2, netWeightW: 50,
        netWeightTON: 20, netWeightKGM: 20000 },
      { licenseDetailID: LICENSE_ITEM, index: 2, destination: 'Singapore', riceType: 'ข้าวหอมมะลิไทย', vehicleName: 'MV GOLDEN',
        marker: 'GOLDEN 2', licenseNumber: LICENSE, quantity: 100, quantityUnit: 'BAGS', grossWeight: 50.2, netWeightW: 50,
        netWeightTON: 5, netWeightKGM: 5000 },
    ],
  });
  const list = (await call('GET', `/trade/getrequestbydate?date=${day}`, admin)).body.data;
  const created = list.find((r) => r.shippingDateTime === `${day}T06:00:00.000Z` && r.descriptions?.some((d) => d.marker === 'GOLDEN' || d.vehicleName === 'MV GOLDEN')) ?? list.find((r) => r.shippingDateTime === `${day}T06:00:00.000Z`);
  if (!created) throw new Error('created request not found');
  const detail = await rec('getrequest', 'GET', `/trade/getrequest?id=${created.requestID}`);
  const descs = [...(created.descriptions ?? [])].sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
  const checker = (await call('GET', '/admin/getallstaff', admin)).body;
  const staffList = Array.isArray(checker) ? checker : checker.data;
  const staffID = staffList.find((s) => s.email === 'rice-smoke@example.test').staffID;

  // 2) dispatch as Checkweight
  await rec('postdata dispatch', 'POST', '/recordnotification/postdata', descs.map((d) => ({
    descriptionID: d.descriptionID, requestID: created.requestID, staffID, jobID: NEW_JOB, jobName: 'Checkweight',
    specialJob: 'c', status: false,
  })));
  // 3) operation time
  await rec('updaterequestjob', 'PUT', '/trade/updaterequestjob', {
    requestID: created.requestID, startTimeOperation: `${day}T13:00:00+07:00`, stopTimeOperation: `${day}T15:30:00+07:00`,
  });
  // 4) weigh both items (second weigh of item 1 checks the difference rule)
  const cws = (await call('GET', `/recordnotification/getcheckweightdatafilterbydate?date=${day}`, admin)).body;
  const cwRows = (Array.isArray(cws) ? cws : cws.data).filter((c) => c.jobID === NEW_JOB);
  const weigh = (cw, bags, nett) => rec(`updatecheckweightdata ${bags}`, 'PUT', `/recordnotification/updatecheckweightdata?checkweightid=${cw.checkWeightID}`, {
    status: true, quantity: bags, grossWeight: 50.2, netWeightW: nett, totalGrossWeight: bags * 50.2,
    totalNetWeight: bags * nett, totalTareWeight: bags * (50.2 - nett), loadingDetails: 'golden', note: 'golden',
  });
  cwRows.sort((a, b) => (b.noOfBags ?? b.netWeightTon ?? 0) - (a.noOfBags ?? a.netWeightTon ?? 0));
  for (const cw of cwRows) await rec('getcheckweightdata', 'GET', `/recordnotification/getcheckweightdata?checkWeightID=${cw.checkWeightID}`);
  if (cwRows[0]) { await weigh(cwRows[0], 400, 50); await weigh(cwRows[0], 390, 50); }
  if (cwRows[1]) await weigh(cwRows[1], 100, 50);
  await rec('overdraw is rejected', 'PUT', `/recordnotification/updatecheckweightdata?checkweightid=${cwRows[1]?.checkWeightID}`, {
    status: true, quantity: 99999, grossWeight: 50.2, netWeightW: 50, totalGrossWeight: 99999 * 50.2, totalNetWeight: 99999 * 50, totalTareWeight: 0,
  });
  await rec('licensehistory after weigh', 'GET', `/recordnotification/licensehistory?licensenumber=${LICENSE}`);

  // 5) issue the certificate drafts
  const certsBefore = new Set(out.find((s) => s.url === `/certificate/getcertificatebydate?date=${day}`).body.data.map((c) => c.certificateSheetID));
  const certs = (await call('GET', `/certificate/getcertificatebydate?date=${day}`, admin)).body;
  const certRows = certs.data.filter((c) => !certsBefore.has(c.certificateSheetID));
  certRows.sort((a, b) => (a.totalNettWeight ?? 0) - (b.totalNettWeight ?? 0));
  let certNo = 82001;
  for (const c of certRows) {
    const id = c.certificateSheetID;
    await rec('getcertificatebyid', 'GET', `/certificate/getcertificatebyid?id=${id}`);
    await rec('updatecertificate', 'PUT', `/certificate/updatecertificate?id=${id}`, {
      certNo, paperNoOriginal: certNo * 2, paperNoCopy: certNo * 2 + 1, status: true, marks: 'GOLDEN',
      descriptionOfGoodsLine1: 'THAI HOM MALI RICE', packingLine1: '50 KG NET PER BAG', dateCertificate: `${day}T00:00:00.000+07:00`,
    });
    certNo += 1;
  }

  // 6) lab order bill + certificate register, both sent to finance
  await rec('postdataanalysis', 'POST', '/orderbill/postdataanalysis', {
    status: 'incomplete', orderNo: '90199', date: `${day}T10:00:00+07:00`, companyName: 'Rice Smoke Company',
    physicalAnalysis: true, physicalChemical: ['อมิโลส'], totalPrice: 480, note: 'golden',
  });
  await rec('postdatasellingliquids', 'POST', '/orderbill/postdatasellingliquids', {
    status: 'incomplete', orderNo: '90198', date: `${day}T10:00:00+07:00`, companyName: 'Rice Smoke Company',
    liquidsBoolean: true, numberNo1: 3, pricePerUnitNo1: 100, totalPriceNo1: 300, numberNo2: 2, pricePerUnitNo2: 150, totalPriceNo2: 300,
  });
  const bills = (await call('GET', `/orderbill/getorderbilldatabydate?date=${day}`, admin)).body;
  const billRows = Array.isArray(bills) ? bills : bills.data ?? [];
  const goldenBills = billRows.filter((b) => !b.orderBillID.startsWith('f1900000-'));
  goldenBills.sort((x, y) => String(x.orderBillID).localeCompare(String(y.orderBillID)));
  for (const b of billRows) await rec('getorderbilldetail', 'GET', `/orderbill/getorderbilldetail?orderbillid=${b.orderBillID}`);
  await rec('updatestatus', 'PUT', '/orderbill/updatestatus', {
    status: 'complete', order: goldenBills.map((b) => ({ orderbillID: b.orderBillID })),
  });
  await rec('entirecertificate postdata', 'POST', '/entirecertificate/postdata', {
    orderbillNo: 90299, certificateType: 'PH', shipper: 'Rice Smoke Company', destination: 'Singapore',
    invoice: 'GOLDEN-1', note: 'golden', shipping: 'MV GOLDEN', statusAccounting: true, date: `${day}T10:00:00+07:00`,
  });

  // 7) finance: job invoice, service invoices, billing note, receipt, remittance
  const pv = await rec('previewinvoice new job', 'GET', `/finance/previewinvoice?requestId=${created.requestID}`);
  const company = (await call('GET', '/admin/getcompanydata', admin)).body;
  const companies = Array.isArray(company) ? company : company.data;
  const payer = companies.find((c) => c.companyNameTH === 'Rice Smoke Company').companyID;
  const invoiceIds = [];
  if (pv.status === 200 && pv.body.data?.version) {
    const inv = await rec('createinvoice', 'POST', '/finance/createinvoice', { requestId: created.requestID, previewVersion: pv.body.data.version },
      { ...admin, 'Idempotency-Key': 'invoice:' + created.requestID });
    if (inv.body.data?.id) invoiceIds.push(inv.body.data.id);
  }
  const sources = [];
  for (const sourceType of ['ANALYSIS', 'HEALTH_CERTIFICATE']) {
    const q = (await call('GET', `/finance/getbillingsources?sourceType=${sourceType}&page=1`, admin)).body;
    for (const row of q.data ?? []) if (JSON.stringify(row).match(/9019|90299|GOLDEN/)) sources.push({ sourceType, row });
  }
  sources.sort((x, y) => `${x.sourceType}:${x.row.reference}`.localeCompare(`${y.sourceType}:${y.row.reference}`));
  for (const { sourceType, row } of sources) {
    const sourceId = row.id ?? row.sourceId ?? row.orderBillID ?? row.entireCertificateID;
    const q = `sourceType=${sourceType}&sourceId=${sourceId}&companyId=${payer}`;
    const p = await rec('previewserviceinvoice', 'GET', `/finance/previewserviceinvoice?${q}`);
    if (p.status !== 200 || !p.body.data?.version) continue;
    const s = await rec('createserviceinvoice', 'POST', '/finance/createserviceinvoice',
      { sourceType, sourceId, companyId: payer, previewVersion: p.body.data.version },
      { ...admin, 'Idempotency-Key': `service-invoice:${sourceType}:${sourceId}` });
    if (s.body.data?.id) invoiceIds.push(s.body.data.id);
  }
  await rec('getcompanybillableinvoices', 'GET', `/finance/getcompanybillableinvoices?companyId=${payer}&page=1`);
  const bn = await rec('createbillingnote', 'POST', '/finance/createbillingnote', { invoiceIds, dueDate: '2099-12-31' });
  const billingNoteId = bn.body.data?.id;
  if (billingNoteId) {
    await rec('getbillingnote', 'GET', `/finance/getbillingnote?id=${billingNoteId}`);
    const total = bn.body.data?.totals?.total ?? bn.body.data?.total;
    const rc = await rec('createreceipt', 'POST', '/finance/createreceipt', {
      billingNoteId, amount: total, receivedDate: day, paymentMethod: 'TRANSFER',
    });
    const receiptIssuedDate = rc.body.data?.issuedDate;
    if (receiptIssuedDate) {
      await rec('getremittablereceipts', 'GET', `/finance/getremittablereceipts?receiptIssuedDate=${receiptIssuedDate}`);
      await rec('createremittance', 'POST', '/finance/createremittance', { receiptIssuedDate });
    }
  }
  for (const id of invoiceIds) await rec('getinvoice', 'GET', `/finance/getinvoice/${id}`);

  await runReads('after');
  return out;
}

// ---------- normalisation ----------
const DROP = new Set(['createdAt', 'updatedAt', 'accessToken', 'refreshToken', 'accessTokentime', 'refreshTokentime',
  'idempotencyKey', 'previewVersion', 'version', 'issuedBy', 'paidBy', 'actorId']);
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());

// Generated uuids become "<id>" and arrays are sorted canonically: row order between equal
// rows and the random ids are not business logic; every row's content still has to match.
const ANY_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const SEED_UUID = /^f1900000-4567-4000-a001-\d{12}$|^d1234567-a123-4000-a123-\d{12}$/;
function normalise(doc) {
  const walk = (v, key) => {
    if (Array.isArray(v)) {
      const items = v.map((x) => walk(x, key));
      return key === undefined ? items : items.sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
    }
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) if (!DROP.has(k)) o[k] = walk(v[k], k);
      return o;
    }
    if (typeof v === 'string') {
      return v.replace(ANY_UUID, (m) => (SEED_UUID.test(m) ? m : '<id>')).split(today).join('<TODAY>');
    }
    return v;
  };
  return walk(doc);
}

function diff(a, b, p = '$', out = []) {
  if (out.length > 200) return out;
  if (Object.is(a, b)) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push(`${p}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
    return out;
  }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${p}: array/object mismatch`); return out; }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (!(k in a)) out.push(`${p}.${k}: (missing) → ${JSON.stringify(b[k]).slice(0, 120)}`);
    else if (!(k in b)) out.push(`${p}.${k}: ${JSON.stringify(a[k]).slice(0, 120)} → (missing)`);
    else diff(a[k], b[k], `${p}.${k}`, out);
  }
  return out;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'capture-reads') {
    // Only the final read-out: used after migrating a DB that already holds a full old-code run.
    await login(process.env.FINANCE_E2E_EMAIL ?? 'rice-finance@example.test', process.env.FINANCE_E2E_PASSWORD ?? 'RiceF2026');
    const admin = await login(process.env.FINANCE_E2E_EMAIL ?? 'rice-finance@example.test', process.env.FINANCE_E2E_PASSWORD ?? 'RiceF2026');
    const out = [];
    for (const r of reads('after')) {
      const res = await call(r.m, r.u, admin);
      out.push({ name: `${r.tag} ${r.u}`, method: r.m, url: r.u, req: undefined, status: res.status, body: res.body });
    }
    fs.writeFileSync(args[0], JSON.stringify(normalise(out), null, 1));
    console.log(`captured ${out.length} reads → ${args[0]}`);
  } else if (cmd === 'after-reads') {
    // Extract the 'after' reads of a full capture, for comparison with capture-reads.
    const doc = JSON.parse(fs.readFileSync(args[0], 'utf8')).filter((s) => s.name.startsWith('after '))
      .map((s) => ({ ...s, req: undefined }));
    fs.writeFileSync(args[1], JSON.stringify(doc, null, 1));
  } else if (cmd === 'capture') {
    const doc = normalise(await capture());
    fs.mkdirSync(path.dirname(path.resolve(args[0])), { recursive: true });
    fs.writeFileSync(args[0], JSON.stringify(doc, null, 1));
    const bad = doc.filter((s) => s.status >= 500);
    console.log(`captured ${doc.length} steps → ${args[0]}${bad.length ? `; ${bad.length} with 5xx: ` + bad.map((s) => s.name).join(', ') : ''}`);
  } else if (cmd === 'compare') {
    const allow = require('./allow.cjs');
    const phase = args[2] ?? 'P0';
    const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
    const [a, b] = [allow.apply(load(args[0]), phase), allow.apply(load(args[1]), phase)];
    const problems = diff(a, b);
    if (problems.length) {
      console.error(`golden: ${problems.length} unexpected difference(s) for ${phase}`);
      for (const line of problems.slice(0, 80)) console.error('  ' + line);
      process.exitCode = 1;
    } else console.log(`golden: identical under ${phase} allowances (${a.length} steps)`);
  } else {
    console.error('usage: golden.cjs capture <out> | compare <base> <cur> [phase]');
    process.exitCode = 2;
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
