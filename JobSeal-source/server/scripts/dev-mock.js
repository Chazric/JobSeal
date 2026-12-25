'use strict';
// Local development server with an in-memory fake Stripe (no keys, no network). Never use in production.
// Usage: node scripts/dev-mock.js   (then build the app with VITE_BILLING_URL=http://localhost:8787)
const { createApp } = require('../src/app');

const port = Number(process.env.PORT || 8787);
const base = `http://localhost:${port}`;
const sessions = new Map();
const subs = new Map();
let n = 0;
const prices = {
  jobseal_pro_monthly: { id: 'price_mock_m', unit_amount: 1499, currency: 'usd', recurring: { interval: 'month' } },
  jobseal_pro_yearly: { id: 'price_mock_y', unit_amount: 14900, currency: 'usd', recurring: { interval: 'year' } },
};
const stripe = {
  prices: { list: async (q) => ({ data: q.lookup_keys.map((k) => prices[k]).filter(Boolean) }) },
  customers: { create: async () => ({ id: `cus_MOCK${String(++n).padStart(8, '0')}` }) },
  checkout: {
    sessions: {
      create: async (p) => {
        const id = `cs_test_mock${String(++n).padStart(10, '0')}`;
        sessions.set(id, { id, status: 'open', customer: p.customer, price: p.line_items[0].price, success: p.success_url });
        return { id, url: `${base}/mock-checkout/${id}` };
      },
      retrieve: async (id) => sessions.get(id) || Promise.reject(Object.assign(new Error('No such session'), { type: 'StripeInvalidRequestError', code: 'resource_missing' })),
    },
  },
  subscriptions: { list: async ({ customer }) => ({ data: subs.get(customer) || [] }) },
  billingPortal: { sessions: { create: async (p) => ({ url: `${base}/mock-portal/${p.customer}` }) } },
};

const app = createApp({ stripe, licenseSecret: 'dev-mock-secret', publicUrl: base, allowedOrigins: ['https://localhost', 'capacitor://localhost', 'http://localhost', 'http://localhost:5173'] });
const btn = 'display:block;width:100%;padding:16px;margin-top:16px;border:0;border-radius:12px;font-size:18px;font-weight:700;color:#fff';
app.get('/mock-checkout/:id', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.sendStatus(404);
  const p = Object.values(prices).find((x) => x.id === s.price);
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:24px;max-width:420px;margin:auto">
<p style="background:#fef3c7;padding:8px;border-radius:8px">MOCK checkout (local test, no real payment)</p><h2>JobSeal Pro</h2><p>$${(p.unit_amount / 100).toFixed(2)} / ${p.recurring.interval}</p>
<form method="post" action="/mock-checkout/${s.id}/pay"><button style="${btn};background:#4f46e5">Pay (mock)</button></form></body>`);
});
app.post('/mock-checkout/:id/pay', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.sendStatus(404);
  s.status = 'complete';
  const p = Object.values(prices).find((x) => x.id === s.price);
  const days = p.recurring.interval === 'year' ? 365 : 30;
  subs.set(s.customer, [{ status: 'active', cancel_at_period_end: false, current_period_end: Math.floor(Date.now() / 1000) + days * 86400, items: { data: [{ price: p }] } }]);
  res.redirect(303, s.success.replace('{CHECKOUT_SESSION_ID}', s.id));
});
app.get('/mock-portal/:customer', (req, res) => {
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;padding:24px;max-width:420px;margin:auto">
<p style="background:#fef3c7;padding:8px;border-radius:8px">MOCK billing portal</p><form method="post" action="/mock-portal/${req.params.customer}/cancel"><button style="${btn};background:#dc2626">Cancel subscription now</button></form></body>`);
});
app.post('/mock-portal/:customer/cancel', (req, res) => {
  const list = subs.get(req.params.customer) || [];
  for (const s of list) s.status = 'canceled';
  res.redirect(303, '/return');
});
app.listen(port, () => console.log(`JobSeal MOCK billing on ${base}`));
