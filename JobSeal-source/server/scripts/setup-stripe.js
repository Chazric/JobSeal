'use strict';
// Creates the "JobSeal Pro" product and its monthly/yearly prices (idempotent: skips prices that already exist).
// Usage: STRIPE_SECRET_KEY=sk_test_... node scripts/setup-stripe.js [--monthly 14.99] [--yearly 149] [--currency usd]
const Stripe = require('stripe');
const { PLANS } = require('../src/app');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const cents = (v) => {
  const n = Math.round(Number(v) * 100);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid amount: ${v}`);
  return n;
};

async function main() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('Set STRIPE_SECRET_KEY');
  const stripe = new Stripe(key);
  const currency = arg('currency', 'usd').toLowerCase();
  const wanted = { monthly: { amount: cents(arg('monthly', '14.99')), interval: 'month' }, yearly: { amount: cents(arg('yearly', '149')), interval: 'year' } };
  console.log(`Mode: ${key.includes('_live_') ? 'LIVE' : 'test'}`);

  const existing = await stripe.prices.list({ lookup_keys: Object.values(PLANS), active: true, expand: ['data.product'] });
  let productId = existing.data[0] && (typeof existing.data[0].product === 'string' ? existing.data[0].product : existing.data[0].product.id);
  if (!productId) {
    const product = await stripe.products.create({ name: 'JobSeal Pro', description: 'Unlimited JobSeal PDF proof reports.', metadata: { app: 'jobseal' } });
    productId = product.id;
    console.log(`Created product ${productId}`);
  }
  for (const [plan, lookup] of Object.entries(PLANS)) {
    const found = existing.data.find((p) => p.lookup_key === lookup);
    if (found) {
      console.log(`${plan}: exists ${found.id} ${(found.unit_amount / 100).toFixed(2)} ${found.currency}/${found.recurring?.interval}`);
      continue;
    }
    const w = wanted[plan];
    const p = await stripe.prices.create({ product: productId, currency, unit_amount: w.amount, recurring: { interval: w.interval }, lookup_key: lookup, nickname: `JobSeal Pro ${plan}` });
    console.log(`${plan}: created ${p.id} ${(w.amount / 100).toFixed(2)} ${currency}/${w.interval}`);
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
