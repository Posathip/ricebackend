// Declared behaviour changes of the DB refactor (doc/SPEC-DB-REFACTOR.md §3). Run on a freshly seeded local DB:
//   RICE_API_URL=http://127.0.0.1:4100 node --test test/db-refactor.local.cjs
const assert = require('node:assert/strict');
const test = require('node:test');

const base = process.env.RICE_API_URL ?? 'http://127.0.0.1:4100';
const signIn = async () => {
  const login = await fetch(base + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.FINANCE_E2E_EMAIL ?? 'rice-finance@example.test', password: process.env.FINANCE_E2E_PASSWORD ?? 'RiceF2026' }),
  });
  assert.equal(login.status, 200);
  return { Authorization: 'Bearer ' + (await login.json()).accessToken, 'Content-Type': 'application/json' };
};

test('P2: a staff member who still has jobs cannot be deleted (409) and stays listed', async () => {
  const headers = await signIn();
  const staff = await (await fetch(base + '/admin/getallstaff', { headers })).json();
  const checker = (Array.isArray(staff) ? staff : staff.data).find((s) => s.email === 'rice-smoke@example.test');
  const res = await fetch(base + '/admin/deletestaff?id=' + checker.staffID, { method: 'DELETE', headers: { Authorization: headers.Authorization } });
  assert.equal(res.status, 409);
  const after = await (await fetch(base + '/admin/getallstaff', { headers })).json();
  assert.ok((Array.isArray(after) ? after : after.data).some((s) => s.staffID === checker.staffID));
});

test('P3: createdAt is the real instant (was Bangkok wall-clock read as UTC, +7 h)', async () => {
  const headers = await signIn();
  const before = Date.now();
  const res = await fetch(base + '/entirecertificate/postdata', {
    method: 'POST', headers,
    body: JSON.stringify({ orderbillNo: 99901, certificateType: 'CO', shipping: 'MV CLOCK', statusAccounting: false }),
  });
  assert.equal(res.status, 201);
  const created = new Date((await res.json()).data.createdAt).getTime();
  assert.ok(Math.abs(created - before) < 120_000, `createdAt off by ${(created - before) / 3_600_000} h`);
});

test('P3: values outside the allowed lists are rejected with 400', async () => {
  const headers = await signIn();
  const res = await fetch(base + '/entirecertificate/postdata', {
    method: 'POST', headers,
    body: JSON.stringify({ orderbillNo: 99902, certificateType: 'XX', shipping: 'MV CHECK', statusAccounting: false }),
  });
  assert.equal(res.status, 400);
});

test('P5: renumbering a JOB after weighing updates its Checkweight rows and draft certificate', async () => {
  const headers = await signIn();
  const day = process.env.E2E_JOB_DATE ?? '2026-11-30';
  const jobs = (await (await fetch(base + '/trade/getrequestbydate?date=' + day, { headers })).json()).data;
  const job = jobs.find((row) => row.jobID === 90004); // weighed, certificate still a draft
  const put = (jobID) => fetch(base + '/trade/updaterequestjob', {
    method: 'PUT', headers, body: JSON.stringify({ requestID: job.requestID, jobID, specialJob: 'z' }),
  });
  try {
    assert.equal((await put(90444)).status, 200);
    const cws = await (await fetch(base + '/recordnotification/getcheckweightdatafilterbydate?date=' + day, { headers })).json();
    const rows = (Array.isArray(cws) ? cws : cws.data).filter((row) => row.requestID === job.requestID);
    assert.ok(rows.length > 0 && rows.every((row) => row.jobID === 90444 && row.specialJob === 'z'));
    const detail = await (await fetch(base + '/recordnotification/getcheckweightdata?checkWeightID=' + rows[0].checkWeightID, { headers })).json();
    const certs = (await (await fetch(base + '/certificate/getcertificatebydate?date=' + day, { headers })).json()).data;
    const cert = certs.find((c) => c.certificateSheetID === detail.data?.certificate?.certificateSheetID)
      ?? certs.find((c) => c.status === false && c.totalNettWeight === 16000);
    const full = await (await fetch(base + '/certificate/getcertificatebyid?id=' + cert.certificateSheetID, { headers })).json();
    assert.equal(full.jobID, 90444);
    assert.equal(full.specialJob, 'z');
  } finally {
    await fetch(base + '/trade/updaterequestjob', { method: 'PUT', headers, body: JSON.stringify({ requestID: job.requestID, jobID: 90004, specialJob: null }) });
  }
});

test('P5: a certificate register number cannot repeat within one type (409)', async () => {
  const headers = await signIn();
  const post = () => fetch(base + '/entirecertificate/postdata', {
    method: 'POST', headers, body: JSON.stringify({ orderbillNo: 99903, certificateType: 'CY', shipping: 'MV DUP', statusAccounting: false }),
  });
  assert.equal((await post()).status, 201);
  assert.equal((await post()).status, 409);
});
