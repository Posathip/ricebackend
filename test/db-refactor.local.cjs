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
