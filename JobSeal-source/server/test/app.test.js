'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { makeLicense, readLicense } = require('../src/license');

const SECRET = 'test-secret';
const calls = [];
const subs = new Map();
const prices = {
  jobseal_pro_monthly: { id: 'price_m', unit_amount: 1499, currency: 'usd', recurring: { interval: 'month' }, lookup_key: 'jobseal_pro_monthly' },
  jobseal_pro_yearly: { id: 'price_y', unit_amount: 14900, currency: 'usd', recurring: { interval: 'year' }, lookup_key: 'jobseal_pro_yearly' },
};
let nextCus = 1;
const fakeStripe = {
  prices: { list: async (q) => ({ data: q.lookup_keys.map((k) => prices[k]).filter(Boolean) }) },
  customers: { create: async (p) => (calls.push(['customers.create', p]), { id: `cus_TEST${String(nextCus++).padStart(6, '0')}` }) },
  checkout: {
    sessions: {
      create: async (p) => (calls.push(['checkout.create', p]), { id: 'cs_test_abcdefghijkl', url: 'https://checkout.stripe.com/c/pay/cs_test_abcdefghijkl' }),
      retrieve: async (id) => ({ id, status: id.endsWith('open') ? 'open' : 'complete', customer: 'cus_TEST000001' }),
    },
  },
  subscriptions: { list: async ({ customer }) => ({ data: subs.get(customer) || [] }) },
  billingPortal: { sessions: { create: async (p) => (calls.push(['portal.create', p]), { url: 'https://billing.stripe.com/p/session/x' }) } },
};

let server;
let url;
before(async () => {
  const app = createApp({ stripe: fakeStripe, licenseSecret: SECRET, publicUrl: 'https://billing.example.com/', allowedOrigins: ['https://localhost'], rateLimit: { max: 1000 } });
  await new Promise((r) => { server = app.listen(0, r); });
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (p, body, headers = {}) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('license codes round-trip and reject forgeries', () => {
  const code = makeLicense('cus_ABC123def', SECRET);
  assert.equal(readLicense(code, SECRET), 'cus_ABC123def');
  assert.equal(readLicense(code, 'other-secret'), null);
  assert.equal(readLicense(code.replace('ABC', 'ABD'), SECRET), null);
  assert.equal(readLicense('DP-cus_x', SECRET), null);
  assert.equal(readLicense(undefined, SECRET), null);
});

test('plans lists both prices', async () => {
  const r = await fetch(`${url}/api/plans`);
  assert.deepEqual((await r.json()).plans.map((p) => [p.id, p.amount, p.interval]), [['monthly', 1499, 'month'], ['yearly', 14900, 'year']]);
});

test('checkout creates customer + subscription session and returns license', async () => {
  const r = await post('/api/checkout', { installId: 'install-1234-abcd', plan: 'yearly' }, { origin: 'https://localhost' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://localhost');
  const j = await r.json();
  assert.match(j.url, /^https:\/\/checkout\.stripe\.com\//);
  assert.equal(readLicense(j.license, SECRET), 'cus_TEST000001');
  const [, s] = calls.find((c) => c[0] === 'checkout.create');
  assert.equal(s.mode, 'subscription');
  assert.equal(s.customer, 'cus_TEST000001');
  assert.deepEqual(s.line_items, [{ price: 'price_y', quantity: 1 }]);
  assert.equal(s.success_url, 'https://billing.example.com/success?session_id={CHECKOUT_SESSION_ID}');
  assert.equal(s.client_reference_id, 'install-1234-abcd');
});

test('checkout validates input and reuses licensed customer', async () => {
  assert.equal((await post('/api/checkout', { installId: 'x', plan: 'monthly' })).status, 400);
  assert.equal((await post('/api/checkout', { installId: 'install-1234-abcd', plan: 'weekly' })).status, 400);
  assert.equal((await post('/api/checkout', { installId: 'install-1234-abcd', plan: 'monthly', license: 'DP-cus_FAKE123.bad' })).status, 401);
  const before = calls.filter((c) => c[0] === 'customers.create').length;
  const r = await post('/api/checkout', { installId: 'install-1234-abcd', plan: 'monthly', license: makeLicense('cus_TEST000001', SECRET) });
  assert.equal(r.status, 200);
  assert.equal(calls.filter((c) => c[0] === 'customers.create').length, before);
});

test('entitlement reflects subscription state', async () => {
  const lic = makeLicense('cus_TEST000001', SECRET);
  const get = () => fetch(`${url}/api/entitlement`, { headers: { authorization: `Bearer ${lic}` } }).then((r) => r.json());
  assert.deepEqual((({ pro, status }) => ({ pro, status }))(await get()), { pro: false, status: 'none' });
  subs.set('cus_TEST000001', [{ status: 'active', current_period_end: 1800000000, cancel_at_period_end: false, items: { data: [{ price: { recurring: { interval: 'year' } } }] } }]);
  const e = await get();
  assert.equal(e.pro, true);
  assert.equal(e.plan, 'year');
  assert.equal(e.currentPeriodEnd, 1800000000000);
  assert.equal((await post('/api/checkout', { installId: 'install-1234-abcd', plan: 'monthly', license: lic })).status, 409);
  subs.set('cus_TEST000001', [{ status: 'canceled', items: { data: [{ current_period_end: 1700000000, price: { recurring: { interval: 'month' } } }] } }]);
  const c = await get();
  assert.equal(c.pro, false);
  assert.equal(c.status, 'canceled');
  assert.equal(c.currentPeriodEnd, 1700000000000);
  assert.equal((await fetch(`${url}/api/entitlement`)).status, 401);
});

test('portal requires a valid license', async () => {
  assert.equal((await post('/api/portal', {})).status, 401);
  const r = await post('/api/portal', {}, { authorization: `Bearer ${makeLicense('cus_TEST000001', SECRET)}` });
  assert.equal((await r.json()).url, 'https://billing.stripe.com/p/session/x');
  assert.equal(calls.find((c) => c[0] === 'portal.create')[1].return_url, 'https://billing.example.com/return');
});

test('success page shows license only for completed sessions', async () => {
  const ok = await (await fetch(`${url}/success?session_id=cs_test_abcdefghijkl`)).text();
  assert.match(ok, /JobSeal Pro is active/);
  assert.ok(ok.includes(makeLicense('cus_TEST000001', SECRET)));
  const pending = await (await fetch(`${url}/success?session_id=cs_test_abcdefghopen`)).text();
  assert.match(pending, /not finished/);
  assert.ok(!pending.includes('DP-'));
  assert.equal((await fetch(`${url}/success?session_id=<script>`)).status, 400);
});
