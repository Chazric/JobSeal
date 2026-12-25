'use strict';
const Stripe = require('stripe');
const { createApp } = require('./app');

const need = (k) => {
  const v = process.env[k];
  if (!v) {
    console.error(`Missing environment variable ${k}`);
    process.exit(1);
  }
  return v;
};

const stripe = new Stripe(need('STRIPE_SECRET_KEY'), { appInfo: { name: 'JobSeal Billing' } });
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'https://localhost,capacitor://localhost,http://localhost,http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

const app = createApp({ stripe, licenseSecret: need('LICENSE_SECRET'), publicUrl: need('PUBLIC_URL'), allowedOrigins });
const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`JobSeal billing listening on :${port}`));
