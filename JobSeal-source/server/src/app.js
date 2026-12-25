'use strict';
const express = require('express');
const { makeLicense, readLicense } = require('./license');

const PLANS = { monthly: 'jobseal_pro_monthly', yearly: 'jobseal_pro_yearly' };
const ACTIVE = new Set(['active', 'trialing']);
const INSTALL_RE = /^[A-Za-z0-9-]{8,64}$/;
const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;
const APP_LINK = 'jobseal://pro';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} - JobSeal</title>
<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#06143d;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:440px;padding:32px 24px;text-align:center}h1{font-size:24px;margin:0 0 12px}p{color:#cbd5e1;line-height:1.5}
.code{font-family:ui-monospace,monospace;background:#0f2463;border-radius:10px;padding:12px;word-break:break-all;color:#fff;user-select:all}
a.btn{display:inline-block;margin-top:20px;background:#f97316;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px}</style></head>
<body><main>${body}</main></body></html>`;
}

function periodEnd(sub) {
  const s = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return typeof s === 'number' ? s * 1000 : null;
}

function rateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const h = hits.get(key);
    if (!h || now - h.start > windowMs) hits.set(key, { start: now, n: 1 });
    else if (++h.n > max) return res.status(429).json({ error: 'rate_limited' });
    if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
    next();
  };
}

function createApp({ stripe, licenseSecret, publicUrl, allowedOrigins = [], rateLimit }) {
  if (!stripe || !licenseSecret || !publicUrl) throw new Error('stripe, licenseSecret and publicUrl are required');
  const base = publicUrl.replace(/\/+$/, '');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10kb' }));
  app.use((req, res, next) => {
    const o = req.headers.origin;
    if (o && allowedOrigins.includes(o)) {
      res.set({ 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use('/api', rateLimiter(rateLimit));

  const wrap = (fn) => (req, res) =>
    fn(req, res).catch((e) => {
      const status = e instanceof HttpError ? e.status : e?.type === 'StripeInvalidRequestError' && e?.code === 'resource_missing' ? 404 : 500;
      if (status >= 500) console.error(`[${req.method} ${req.path}]`, e?.message);
      res.status(status).json({ error: status >= 500 ? 'server_error' : e.message || 'not_found' });
    });

  const priceCache = new Map();
  async function price(plan) {
    const lookup = PLANS[plan];
    if (!lookup) throw new HttpError(400, 'unknown_plan');
    const hit = priceCache.get(lookup);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.price;
    const r = await stripe.prices.list({ lookup_keys: [lookup], active: true, limit: 1 });
    const p = r.data[0];
    if (!p) throw new HttpError(503, 'price_not_configured');
    priceCache.set(lookup, { price: p, at: Date.now() });
    return p;
  }

  function customerFrom(req) {
    const auth = req.get('authorization') || '';
    const code = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const id = readLicense(code, licenseSecret);
    if (!id) throw new HttpError(401, 'invalid_license');
    return id;
  }

  async function entitlement(customer) {
    const subs = await stripe.subscriptions.list({ customer, status: 'all', limit: 20 });
    const live = subs.data.find((s) => ACTIVE.has(s.status));
    const latest = live || subs.data[0];
    const interval = latest?.items?.data?.[0]?.price?.recurring?.interval ?? null;
    return {
      pro: !!live,
      status: latest?.status ?? 'none',
      plan: interval === 'month' || interval === 'year' ? interval : null,
      currentPeriodEnd: latest ? periodEnd(latest) : null,
      cancelAtPeriodEnd: !!latest?.cancel_at_period_end,
      checkedAt: Date.now(),
    };
  }

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/plans', wrap(async (_req, res) => {
    const plans = [];
    for (const id of Object.keys(PLANS)) {
      const p = await price(id);
      plans.push({ id, amount: p.unit_amount, currency: p.currency, interval: p.recurring?.interval ?? null });
    }
    res.json({ plans });
  }));

  app.post('/api/checkout', wrap(async (req, res) => {
    const { installId, plan, license } = req.body || {};
    if (typeof installId !== 'string' || !INSTALL_RE.test(installId)) throw new HttpError(400, 'invalid_install_id');
    const p = await price(plan);
    let customer = null;
    if (license) {
      customer = readLicense(license, licenseSecret);
      if (!customer) throw new HttpError(401, 'invalid_license');
      if ((await entitlement(customer)).pro) throw new HttpError(409, 'already_subscribed');
    } else {
      customer = (await stripe.customers.create({ metadata: { app: 'jobseal', install_id: installId } })).id;
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: installId,
      line_items: [{ price: p.id, quantity: 1 }],
      subscription_data: { metadata: { app: 'jobseal', install_id: installId } },
      allow_promotion_codes: true,
      success_url: `${base}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${base}/cancel`,
    });
    res.json({ url: session.url, license: makeLicense(customer, licenseSecret) });
  }));

  app.get('/api/entitlement', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await entitlement(customerFrom(req)));
  }));

  app.post('/api/portal', wrap(async (req, res) => {
    const customer = customerFrom(req);
    const s = await stripe.billingPortal.sessions.create({ customer, return_url: `${base}/return` });
    res.json({ url: s.url });
  }));

  app.get('/success', wrap(async (req, res) => {
    const id = String(req.query.session_id || '');
    if (!SESSION_RE.test(id)) throw new HttpError(400, 'invalid_session');
    const s = await stripe.checkout.sessions.retrieve(id);
    const customer = typeof s.customer === 'string' ? s.customer : s.customer?.id;
    if (s.status !== 'complete' || !customer) {
      return res.type('html').send(page('Payment pending', `<h1>Payment not finished</h1><p>Your payment has not completed yet. You can close this page and try again from the app.</p><a class="btn" href="${APP_LINK}">Return to JobSeal</a>`));
    }
    const code = makeLicense(customer, licenseSecret);
    res.set('Cache-Control', 'no-store').type('html').send(page('Pro activated', `<h1>JobSeal Pro is active</h1>
<p>Thank you. Return to the app; Pro unlocks automatically.</p>
<p>Your license code (keep it to unlock Pro on a new phone):</p><p class="code">${esc(code)}</p>
<a class="btn" href="${APP_LINK}">Return to JobSeal</a>`));
  }));

  app.get('/cancel', (_req, res) => res.type('html').send(page('Checkout canceled', `<h1>Checkout canceled</h1><p>No payment was taken.</p><a class="btn" href="${APP_LINK}">Return to JobSeal</a>`)));
  app.get('/return', (_req, res) => res.type('html').send(page('Subscription', `<h1>All set</h1><p>Your subscription changes are saved.</p><a class="btn" href="${APP_LINK}">Return to JobSeal</a>`)));

  app.use((err, _req, res, _next) => {
    res.status(err.status || 400).json({ error: err.type === 'entity.parse.failed' ? 'invalid_json' : 'bad_request' });
  });
  return app;
}

module.exports = { createApp, PLANS };
