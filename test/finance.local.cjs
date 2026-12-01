const assert = require('node:assert/strict');
const test = require('node:test');

const base = process.env.RICE_API_URL ?? 'http://127.0.0.1:4000';
const date = process.env.E2E_JOB_DATE ?? '2026-11-30';
const signIn = async (email = process.env.FINANCE_E2E_EMAIL, password = process.env.FINANCE_E2E_PASSWORD) => {
  const login = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(login.status, 200);
  const { accessToken } = await login.json();
  return { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' };
};

test('issues one invoice from confirmed Checkweight and reuses it for concurrent requests', async () => {
  const headers = await signIn();
  const jobsResult = await fetch(base + '/trade/getrequestbydate?date=' + date, { headers });
  assert.equal(jobsResult.status, 200);
  const jobs = (await jobsResult.json()).data;
  const job = jobs.find((row) => row.jobID === 90005);
  const pending = jobs.find((row) => row.jobID === 90003);
  assert.ok(job && pending, 'Seed completed and pending Checkweight test JOBs first');

  const preview = await fetch(base + '/finance/previewinvoice?requestId=' + job.requestID, {headers});
  assert.equal(preview.status, 200);
  const { data } = await preview.json();
  const amounts = data.kind === 'ISSUED' ? data.invoice.snapshot : data;
  const previewVersion = data.kind === 'ISSUED' ? data.invoice.previewVersion : data.version;
  assert.equal(amounts.weightKg, '25000');
  assert.deepEqual(amounts.totals, {subtotal:'300.00',vat:'21.00',total:'321.00'});
  const withheld = await fetch(base + '/finance/previewinvoice?requestId=' + pending.requestID, {headers});
  assert.equal(withheld.status, 409);
  const issue = () => fetch(base + '/finance/createinvoice', {
    method:'POST',
    headers: {...headers, 'Idempotency-Key': 'invoice:' + job.requestID},
    body: JSON.stringify({requestId:job.requestID, previewVersion}),
  });
  const response = await Promise.all([issue(), issue()]);
  assert.ok(response.every((item) => item.status === 201 || item.status === 200));
  const [first, second] = await Promise.all(response.map(async (item) => (await item.json()).data));
  assert.equal(first.id, second.id);
  assert.match(first.documentNo, /^\d{9}$/);
});

test('only an admin can mark a billing note paid, and linked invoices report paid', async () => {
  const headers = await signIn();
  const lookup = await fetch(base + '/finance/previewinvoice?jobId=90005', {headers});
  assert.equal(lookup.status, 200);
  const { data } = await lookup.json();
  assert.equal(data.kind, 'ISSUED');
  const invoice = data.invoice;
  const created = await fetch(base + '/finance/createbillingnote', {
    method: 'POST', headers,
    body: JSON.stringify({ invoiceIds:[invoice.id], dueDate:'2099-12-31' }),
  });
  assert.ok([200, 201].includes(created.status), `billing note: ${created.status}`);
  const {data: bill} = await created.json();
  assert.match(bill.documentNo, /^\d{6}$/);
  const payment = (headers) => fetch(base + '/finance/updatebillingnotepayment', {
    method:'PUT', headers,
    body:JSON.stringify({billingNoteId:bill.id, paymentStatus:'PAID'}),
  });
  assert.ok(process.env.E2E_EMAIL && process.env.E2E_PASSWORD, 'Set credentials for the non-admin fixture');
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  assert.equal((await payment(normal)).status, 403);
  const paid = await payment(headers);
  assert.equal(paid.status, 200);
  assert.equal((await paid.json()).data.paymentStatus, 'PAID');
  const detail = await fetch(base + '/finance/getinvoice/' + invoice.id, {headers});
  assert.equal(detail.status, 200);
  const {data: updated} = await detail.json();
  assert.equal(updated.billingStatus, 'BILLED');
  assert.equal(updated.paymentStatus, 'PAID');
  assert.equal(updated.billingNote.id, bill.id);
});

test('records one full receipt and confirms remittance using the stored payment method', async () => {
  const headers = await signIn();
  const lookup = await fetch(base + '/finance/previewinvoice?jobId=90005', {headers});
  assert.equal(lookup.status, 200);
  const {data: {invoice}} = await lookup.json();
  const body = {
    invoiceIds: [invoice.id],
    billingNoteId: invoice.billingNote.id,
    amount: '321.00',
    receivedDate: date,
    paymentMethod: 'TRANSFER',
  };
  const receiptRequest = (data) => fetch(base + '/finance/createreceipt', {
    method: 'POST', headers, body: JSON.stringify(data),
  });
  assert.equal((await receiptRequest({...body, paymentMethod: undefined})).status, 400);
  const issued = await Promise.all([receiptRequest(body), receiptRequest(body)]);
  assert.ok(issued.every((response) => [200, 201].includes(response.status)), 'receipt is issued once');
  const [receipt, repeated] = await Promise.all(issued.map(async (response) => (await response.json()).data));
  assert.equal(receipt.id, repeated.id);
  assert.equal(receipt.paymentMethod, 'TRANSFER');
  assert.equal(receipt.total, '321.00');
  assert.equal((await receiptRequest({...body, amount:'320.00'})).status, 409);

  const day = { receiptIssuedDate: receipt.issuedDate };
  const daily = await fetch(base + '/finance/getremittablereceipts?' + new URLSearchParams(day), {headers});
  assert.equal(daily.status, 200);
  const {data: summary} = await daily.json();
  assert.ok(summary.count >= 1);
  const post = () => fetch(base + '/finance/createremittance', {
    method:'POST', headers, body:JSON.stringify(day),
  });
  const submitted = await Promise.all([post(), post()]);
  assert.ok(submitted.every((response) => [200, 201].includes(response.status)));
  const [remittance, same] = await Promise.all(submitted.map(async (response) => (await response.json()).data));
  assert.equal(remittance.remittance.id, same.remittance.id);
  assert.deepEqual(remittance.methodTotals, summary.methodTotals);
  assert.equal(remittance.count, summary.count);
  assert.equal(remittance.pendingCount, 0);
  const detail = await fetch(base + '/finance/getinvoice/' + invoice.id, {headers});
  assert.equal((await detail.json()).data.receipt.remittanceStatus, 'REMITTED');
});

test('exports the issued document snapshots with matching totals and identifiers', async () => {
  const headers = await signIn();
  const preview = await fetch(base + '/finance/previewinvoice?jobId=90005', {headers});
  const {data:{invoice}} = await preview.json();
  const sources = [
    ['INVOICE', invoice.id],
    ['BILLING_NOTE', invoice.billingNote.id],
    ['RECEIPT', invoice.receipt.id],
    ['REMITTANCE', invoice.receipt.remittance.id],
  ];
  const unauthenticated = await fetch(base + '/finance/getdocument?type=INVOICE&id=' + invoice.id);
  assert.equal(unauthenticated.status, 401);
  const unsupported = await fetch(base + '/finance/getdocument?type=UNKNOWN&id=' + invoice.id, {headers});
  assert.equal(unsupported.status, 400);
  for (const [type, id] of sources) {
    const query = new URLSearchParams({type, id});
    const response = await fetch(base + '/finance/getdocument?' + query, {headers});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const {data} = await response.json();
    assert.equal(data.type, type);
    if (type !== 'REMITTANCE') {
      assert.equal(data.totals.total, '321.00');
      assert.equal(data.totals.vat, '21.00');
      assert.equal(data.lines.length, 1);
    }
    // Numbers follow the office forms: invoice/receipt 691100081, billing note 001164, remittance RV-11-0005-69.
    const formats = { INVOICE: /^\d{9}$/, BILLING_NOTE: /^\d{6}$/, RECEIPT: /^\d{9}$/, REMITTANCE: /^RV-\d{2}-\d{4}-\d{2}$/ };
    assert.match(data.documentNo, formats[type]);
    if (type === 'INVOICE') assert.equal(data.jobNo, '90005/' + String(Number(date.slice(0, 4)) + 543).slice(-2));
    if (type === 'REMITTANCE') {
      const line = data.lines.find((item) => item.reference === invoice.receipt.documentNo);
      assert.ok(line);
      assert.equal(line.method, 'TRANSFER');
      assert.equal(line.total, '321.00');
    }
  }
});

test('reports monthly issued receipts with totals from the same rows', async () => {
  const headers = await signIn();
  const preview = await fetch(base + '/finance/previewinvoice?jobId=90005', {headers});
  const {data:{invoice}} = await preview.json();
  const document = await fetch(base + '/finance/getdocument?type=RECEIPT&id=' + invoice.receipt.id, {headers});
  const {data: receipt} = await document.json();
  const month = receipt.issuedDate.slice(0, 7);
  const endpoint = '/finance/getreceiptreport?month=';
  const response = await fetch(base + endpoint + month, {headers});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { data } = await response.json();
  assert.equal(data.month, month);
  const row = data.rows.find((item) => item.documentNo === receipt.documentNo);
  assert.ok(row);
  assert.equal(row.issuedDate, receipt.issuedDate);
  assert.equal(row.customerCode, '000123');
  assert.equal(row.paymentMethod, 'TRANSFER');
  assert.deepEqual(row.totals, receipt.totals);
  assert.ok(data.rows.every((row) => row.issuedDate.startsWith(month + '-')));
  assert.equal(data.totals.total, data.rows.reduce((sum, row) => sum + Number(row.totals.total), 0).toFixed(2));
  const empty = await fetch(base + endpoint + '2000-01', {headers});
  assert.deepEqual((await empty.json()).data.rows, []);
  assert.equal((await fetch(base + endpoint + '2026-13', {headers})).status, 400);
  assert.equal((await fetch(base + endpoint + month)).status, 401);
});

test('only finance admins can read and update payer details and staff fund numbers', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const companiesResponse = await fetch(base + '/company/getdata', {headers});
  const companies = await companiesResponse.json();
  const company = companies.find((row) => row.companyNameTH === 'บริษัท ข้าวทดสอบอ่าวไทย จำกัด');
  assert.ok(company);
  const staffResponse = await fetch(base + '/admin/getallstaff', {headers});
  const staff = (await staffResponse.json()).find((row) => row.email === 'rice-smoke@example.test');
  assert.ok(staff);

  const companyPath = '/finance/getcompanybilling?id=' + company.companyID;
  const staffPath = '/finance/getstafffund?id=' + staff.staffID;
  assert.equal((await fetch(base + companyPath, {headers:normal})).status, 403);
  assert.equal((await fetch(base + staffPath, {headers:normal})).status, 403);
  const legacy = await fetch(base + '/admin/geteachcompany?id=' + company.companyID, {headers:normal});
  const {data:companyDetails} = await legacy.json();
  assert.ok(!Object.hasOwn(companyDetails, 'billingTaxId'));

  const put = (path, body, auth = headers) => fetch(base + path, {
    method:'PUT', headers:auth, body:JSON.stringify(body),
  });
  const updateCompany = '/finance/updatecompanybilling?id=' + company.companyID;
  const updateStaff = '/finance/updatestafffund?id=' + staff.staffID;
  assert.equal((await put(updateCompany, {customerCode:'000902'}, normal)).status, 403);
  assert.equal((await put(updateStaff, {fundMemberNo:'000056'}, normal)).status, 403);
  assert.equal((await put(updateCompany, {membershipStatus:'UNKNOWN'})).status, 400);
  const updated = await put(updateCompany, {
    customerCode:' 000902 ', membershipStatus:'NON_MEMBER', billingAddress:'ที่อยู่ทดสอบ',
    billingTaxId:'0000000000902', billingBranch:'00000',
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).data.customerCode, '000902');
  assert.equal((await put(updateCompany, {billingBranch:'00001'})).status, 200);
  const reread = await fetch(base + companyPath, {headers});
  const {data:billing} = await reread.json();
  assert.equal(billing.customerCode, '000902');
  assert.equal(billing.billingBranch, '00001');
  assert.equal(reread.headers.get('cache-control'), 'no-store');

  assert.equal((await put(updateStaff, {fundMemberNo:'000056'})).status, 200);
  assert.equal((await (await fetch(base + staffPath, {headers})).json()).data.fundMemberNo, '000056');
  assert.equal((await put(updateStaff, {fundMemberNo:null})).status, 200);
  assert.equal((await (await fetch(base + staffPath, {headers})).json()).data.fundMemberNo, null);
});

test('reports Thai wage periods with assigned jobs and keeps unknown payroll amounts blank', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const path = '/finance/getwages?period=2&month=';
  assert.equal((await fetch(base + path + '2026-13', { headers })).status, 400);
  assert.equal((await fetch(base + path + date.slice(0, 7), { headers: normal })).status, 403);
  const response = await fetch(base + path + date.slice(0, 7), { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { data } = await response.json();
  const jobs = data.rows.flatMap((row) => row.jobs);
  assert.equal(data.payDate, null);
  assert.ok(data.pendingJobs >= 2);
  assert.equal(jobs.find((job) => job.jobId === 90001).basePay, '80.00');
  assert.equal(jobs.find((job) => job.jobId === 90002).basePay, '100.00');
  assert.equal(jobs.find((job) => job.jobId === 90005).tonnes, '25');
  assert.equal(jobs.find((job) => job.jobId === 90005).basePay, '80.00');
  assert.equal(jobs.find((job) => job.jobId === 90003).basePay, null);
  assert.equal(jobs.find((job) => job.jobId === 90003).tonnes, null);
  assert.equal(data.pool.knownJobValue, jobs.some((job) => job.jobId === 90006) ? '420.00' : '340.00');
  assert.ok(data.pool.knownWorkCount >= 2);
  assert.equal(data.pool.ratePerWork, null);
  assert.ok(data.rows.every((row) => row.basePay === null && row.netPay === null));
  assert.ok(data.socialSecurity.rows.every((row) => row.due === null && row.cap === '875.00'));
  const february = await (await fetch(base + path + '2028-02', { headers })).json();
  assert.equal(february.data.startDate, '2028-02-16');
  assert.equal(february.data.endDate, '2028-02-29');
  const first = await (await fetch(base + '/finance/getwages?period=1&month=2028-02', { headers })).json();
  assert.equal(first.data.endDate, '2028-02-15');
  assert.equal(first.data.payDate, '2028-02-25');
});

test('records staff advances once per submitted key and validates amounts and dates', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const staff = await (await fetch(base + '/admin/getallstaff', { headers })).json();
  const staffId = staff.find((row) => row.email === 'rice-smoke@example.test').staffID;
  const body = { staffId, date, amount: '123.45' };
  const key = 'finance-test-advance-' + date;
  const create = (values, auth = headers) => fetch(base + '/finance/createadvance', {
    method: 'POST', headers: { ...auth, 'Idempotency-Key': key }, body: JSON.stringify(values),
  });
  assert.equal((await create(body, normal)).status, 403);
  assert.equal((await create({ ...body, date: '2026-02-30' })).status, 400);
  assert.equal((await create({ ...body, amount: '0.00' })).status, 400);
  const attempts = await Promise.all([create(body), create(body)]);
  assert.ok(attempts.every((result) => result.status === 201));
  const [first, second] = await Promise.all(attempts.map((result) => result.json()));
  assert.equal(first.data.advanceId, second.data.advanceId);
  assert.equal(first.data.balance, '123.45');
  assert.equal((await create({ ...body, amount: '123.46' })).status, 409);
  const list = '/finance/getadvances?staffId=' + staffId;
  assert.equal((await fetch(base + list, { headers: normal })).status, 403);
  const { data } = await (await fetch(base + list, { headers })).json();
  assert.equal(data.filter((row) => row.advanceId === first.data.advanceId).length, 1);
});

test('filters saved document history and lists only source rows that reached finance', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const path = '/finance/getdocuments?type=BILLING_NOTE';
  assert.equal((await fetch(base + path, { headers: normal })).status, 403);
  assert.equal((await fetch(base + path + '&from=2026-12-30&to=2026-11-30', { headers })).status, 400);
  assert.equal((await fetch(base + path + '&status=REMITTED', { headers })).status, 400);
  const { data: { invoice } } = await (await fetch(base + '/finance/previewinvoice?jobId=90005', { headers })).json();
  const companyId = invoice.snapshot.payer.companyID;
  const date = invoice.issuedDate;
  const response = await fetch(base + path + '&status=PAID&companyId=' + companyId, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const history = await response.json();
  assert.ok(history.data.some((row) => row.id === invoice.billingNote.id && row.status === 'PAID'));
  assert.equal(history.meta.page, 1);
  assert.equal(history.meta.limit, 25);
  const invoiceHistory = await (await fetch(base + '/finance/getdocuments?type=INVOICE&status=PAID&from=' + date + '&to=' + date, { headers })).json();
  assert.ok(invoiceHistory.data.some((row) => row.id === invoice.id));
  const missing = await (await fetch(base + path + '&companyId=00000000-0000-4000-8000-000000000000', { headers })).json();
  assert.deepEqual(missing.data, []);
  const queue = '/finance/getbillingsources?sourceType=';
  assert.equal((await fetch(base + queue + 'ANALYSIS', { headers: normal })).status, 403);
  const analysis = await (await fetch(base + queue + 'ANALYSIS', { headers })).json();
  assert.ok(analysis.data.some((row) => row.reference === '90102'));
  assert.ok(analysis.data.every((row) => row.reference !== '90101' && row.reference !== '90103'));
  const certificate = await (await fetch(base + queue + 'HEALTH_CERTIFICATE', { headers })).json();
  assert.deepEqual(certificate.data.find((row) => row.reference === '90202').referenceFee,
    { amount: '500.00', throughTonnes: 100, perTonneAbove: '5.00' });
  assert.deepEqual(certificate.data.find((row) => row.reference === '90207').referenceFee,
    { amount: '300.00', throughTonnes: null, perTonneAbove: null });
  assert.ok(certificate.data.every((row) => row.reference !== '90201'));
});

test('counts an explicitly linked continuation and its original job as one shift', async () => {
  const headers = await signIn();
  const officer = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const { data } = await (await fetch(base + '/trade/getrequestbydate?date=' + date, { headers })).json();
  const original = data.find((row) => row.jobID === 90003);
  const continuation = data.find((row) => row.jobID === 90004);
  const otherChecker = data.find((row) => row.jobID === 90002);
  assert.ok(continuation.validate_Check_Weight.some((row) => row.statusContinue === 'ต่อ'), 'Seed the local continuation fixture');
  const update = (continuationOfId) => fetch(base + '/trade/updaterequestjob', {
    method: 'PUT', headers: officer, body: JSON.stringify({ requestID: continuation.requestID, continuationOfId }),
  });
  assert.equal((await update(continuation.requestID)).status, 400);
  assert.equal((await update(otherChecker.requestID)).status, 400);
  try {
    const response = await update(original.requestID);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.continuationOfId, original.requestID);
    const report = await (await fetch(base + '/finance/getwages?period=2&month=' + date.slice(0, 7), { headers })).json();
    const rows = report.data.rows.flatMap((row) => row.jobs);
    assert.equal(rows.find((row) => row.jobId === 90003).workCount, 1);
    assert.equal(rows.find((row) => row.jobId === 90004).workCount, 0);
    assert.equal(rows.find((row) => row.jobId === 90004).continuationOfJobId, 90003);
  } finally {
    assert.equal((await update(null)).status, 200);
  }
});

test('lists finance JOBs over an inclusive Bangkok date range with saved invoice status', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const path = '/finance/getinvoicejobs';
  const day = path + '?' + new URLSearchParams({ from: date, to: date });
  assert.equal((await fetch(base + day, { headers: normal })).status, 403);
  assert.equal((await fetch(base + path + '?from=2026-02-30&to=2026-03-02', { headers })).status, 400);
  assert.equal((await fetch(base + path + '?from=2026-12-31&to=2026-12-01', { headers })).status, 400);
  const response = await fetch(base + day, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const result = await response.json();
  assert.ok(result.data.every((row) => row.jobId && row.date === date));
  const issued = result.data.find((row) => row.jobId === 90005);
  assert.equal(issued.status, 'ISSUED');
  assert.match(issued.documentNo, /^\d{9}$/);
  const waiting = result.data.find((row) => row.jobId === 90003);
  assert.equal(waiting.status, 'PENDING');
  assert.match(waiting.reason, /Checkweight/);
  const ready = result.data.find((row) => row.jobId === 90004);
  assert.ok(['ISSUED', 'READY'].includes(ready.status));
  assert.ok(!result.data.some((row) => row.jobId === 90006));
  const prior = new Date(date + 'T00:00:00Z');
  prior.setUTCDate(prior.getUTCDate() - 7);
  const range = path + '?' + new URLSearchParams({ from: prior.toISOString().slice(0, 10), to: date });
  const expanded = await (await fetch(base + range, { headers })).json();
  assert.ok(expanded.data.some((row) => row.jobId === 90006));
  const second = await (await fetch(base + day + '&page=2', { headers })).json();
  assert.deepEqual(second.data, []);
  assert.equal(second.meta.page, 2);
  assert.equal(second.meta.total, result.meta.total);
});

test('bills eligible invoices by company and issues one receipt for every invoice in the billing note', async () => {
  const headers = await signIn();
  const post = (route, body, extra = {}) => fetch(base + '/finance/' + route, {
    method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body),
  });
  async function ensureInvoice(jobId) {
    const { data } = await (await fetch(base + '/finance/previewinvoice?jobId=' + jobId, { headers })).json();
    if (data.kind === 'ISSUED') return data.invoice;
    const response = await post('createinvoice', { requestId: data.requestId, previewVersion: data.version },
      { 'Idempotency-Key': 'invoice:' + data.requestId });
    assert.ok([200, 201].includes(response.status));
    return (await response.json()).data;
  }
  const [first, second, outsider] = await Promise.all([90007, 90008, 90006].map(ensureInvoice));
  const ids = [first.id, second.id];
  const companyId = first.snapshot.payer.companyID;
  const listing = '/finance/getcompanybillableinvoices?companyId=' + companyId;
  const eligible = await (await fetch(base + listing, { headers })).json();
  assert.ok(eligible.data.every((item) => item.id !== outsider.id));
  if (!first.billingNote) assert.ok(ids.every((id) => eligible.data.some((item) => item.id === id)));
  assert.equal((await post('createbillingnote', { invoiceIds: [first.id, outsider.id], dueDate: '2099-12-31' })).status, 400);
  const billed = await post('createbillingnote', { invoiceIds: ids, dueDate: '2099-12-31' });
  assert.ok([200, 201].includes(billed.status));
  const { data: note } = await billed.json();
  const detail = () => fetch(base + '/finance/getbillingnote?id=' + note.id, { headers });
  const listed = (await (await detail()).json()).data;
  assert.deepEqual(new Set(listed.invoices.map((row) => row.id)), new Set(ids));
  assert.equal(listed.totals.total, '642.00');
  assert.ok((await (await fetch(base + listing, { headers })).json()).data.every((item) => !ids.includes(item.id)));
  const receiptBody = { billingNoteId: note.id, amount: '642.00', paymentMethod: 'CASH', receivedDate: date };
  assert.equal((await post('createreceipt', { ...receiptBody, billingNoteId: undefined, invoiceIds: ids })).status, 400);
  assert.equal((await post('createreceipt', { ...receiptBody, invoiceIds: [first.id] })).status, 400);
  assert.equal((await post('createreceipt', { ...receiptBody, amount: '321.00' })).status, 409);

  const attempts = await Promise.all([post('createreceipt', receiptBody), post('createreceipt', receiptBody)]);
  assert.ok(attempts.every((response) => [200, 201].includes(response.status)));
  const receipts = await Promise.all(attempts.map(async (response) => (await response.json()).data));
  assert.equal(receipts[0].id, receipts[1].id);
  const updated = (await (await detail()).json()).data;
  assert.equal(updated.canIssueReceipt, false);
  assert.equal(updated.paymentStatus, 'PAID');
  assert.deepEqual(updated.receipts.map((receipt) => receipt.id), [receipts[0].id]);
  const exported = await fetch(base + '/finance/getdocument?type=RECEIPT&id=' + receipts[0].id, { headers });
  const { data } = await exported.json();
  assert.equal(data.lines.length, 2);
  assert.equal(data.totals.total, '642.00');
});

test('bills a no-load JOB 60 per shift instead of the membership fee', async () => {
  const headers = await signIn();
  const { data } = await (await fetch(base + '/finance/previewinvoice?jobId=90001', { headers })).json();
  const amounts = data.kind === 'ISSUED' ? data.invoice.snapshot : data;
  assert.equal(amounts.billingUnit, 'WORK');
  assert.equal(amounts.tonnes, null);
  assert.deepEqual(amounts.totals, { subtotal: '60.00', vat: '4.20', total: '64.20' });
});

test('issues one service invoice per certificate or analysis source for the chosen payer', async () => {
  const headers = await signIn();
  const normal = await signIn(process.env.E2E_EMAIL, process.env.E2E_PASSWORD);
  const companyId = 'f1900000-4567-4000-a001-000000000001';
  const fixture = (n) => 'f1900000-4567-4000-a001-' + String(n).padStart(12, '0');
  const preview = (params, auth = headers) =>
    fetch(base + '/finance/previewserviceinvoice?' + new URLSearchParams(params), { headers: auth });
  const amountsOf = async (response) => {
    assert.equal(response.status, 200);
    const { data } = await response.json();
    return data.kind === 'ISSUED' ? { ...data.invoice.snapshot, version: data.invoice.previewVersion } : data;
  };
  const issue = (params, previewVersion) => fetch(base + '/finance/createserviceinvoice', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': `service-invoice:${params.sourceType}:${params.sourceId}` },
    body: JSON.stringify({ ...params, previewVersion }),
  });

  const health = { sourceType: 'HEALTH_CERTIFICATE', sourceId: fixture(86), companyId };
  assert.equal((await preview(health, normal)).status, 403);
  const healthAmounts = await amountsOf(await preview(health));
  assert.deepEqual(healthAmounts.totals, { subtotal: '300.00', vat: '21.00', total: '321.00' });
  const created = await Promise.all([issue(health, healthAmounts.version), issue(health, healthAmounts.version)]);
  assert.ok(created.every((item) => [200, 201].includes(item.status)));
  const [first, second] = await Promise.all(created.map(async (item) => (await item.json()).data));
  assert.equal(first.id, second.id);
  assert.match(first.documentNo, /^\d{9}$/);

  const cropYear = { sourceType: 'HEALTH_CERTIFICATE', sourceId: fixture(81), companyId };
  const withoutJob = await preview(cropYear);
  // Playwright may have issued this Crop Year invoice already; an issued invoice reopens without a JOB.
  if (withoutJob.status === 200) assert.equal((await withoutJob.json()).data.kind, 'ISSUED');
  else assert.equal(withoutJob.status, 409, 'Crop Year needs a weighed JOB');
  const cropAmounts = await amountsOf(await preview({ ...cropYear, jobId: 90005 }));
  assert.equal(cropAmounts.jobId, 90005);
  assert.deepEqual(cropAmounts.totals, { subtotal: '500.00', vat: '35.00', total: '535.00' });
  assert.equal((await preview({ sourceType: 'HEALTH_CERTIFICATE', sourceId: fixture(83), companyId })).status, 409, 'CO has no rate');
  assert.equal((await preview({ sourceType: 'HEALTH_CERTIFICATE', sourceId: fixture(80), companyId })).status, 409, 'not sent to accounting');

  const analysis = { sourceType: 'ANALYSIS', sourceId: fixture(71), companyId };
  assert.equal((await preview({ ...analysis, companyId: '00000000-0000-4000-8000-000000000000' })).status, 404);
  const analysisAmounts = await amountsOf(await preview(analysis));
  assert.deepEqual(analysisAmounts.lines.map((line) => [line.quantity, line.rate, line.subtotal]), [['2', '150.00', '300.00']]);
  assert.deepEqual(analysisAmounts.totals, { subtotal: '300.00', vat: '21.00', total: '321.00' });
  assert.equal((await preview({ ...analysis, sourceId: fixture(70) })).status, 409);

  const queue = await (await fetch(base + '/finance/getbillingsources?sourceType=HEALTH_CERTIFICATE', { headers })).json();
  assert.equal(queue.data.find((row) => row.id === health.sourceId).invoice.id, first.id);
  const billable = await (await fetch(base + '/finance/getcompanybillableinvoices?companyId=' + companyId, { headers })).json();
  const line = billable.data.find((row) => row.id === first.id);
  if (line) assert.deepEqual([line.jobId, line.sourceType, line.reference], [null, 'HEALTH_CERTIFICATE', '90207']);
  const exported = await fetch(base + '/finance/getdocument?type=INVOICE&id=' + first.id, { headers });
  assert.equal(exported.status, 200);
  const { data: document } = await exported.json();
  assert.deepEqual([document.sourceType, document.certificateType, document.reference, document.jobNo],
    ['HEALTH_CERTIFICATE', 'PH', '90207', undefined]);
  assert.equal(document.lines[0].label, 'Health Certificate');
  assert.deepEqual(document.totals, healthAmounts.totals);
});
