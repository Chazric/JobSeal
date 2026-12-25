'use strict';
const crypto = require('node:crypto');

const PREFIX = 'DP-';
const CUSTOMER_RE = /^cus_[A-Za-z0-9]{6,64}$/;

function sign(customerId, secret) {
  return crypto.createHmac('sha256', secret).update(`jobseal-license:${customerId}`).digest('base64url').slice(0, 22);
}

/** License code = Stripe customer id + HMAC, so codes can't be guessed or forged. */
function makeLicense(customerId, secret) {
  return `${PREFIX}${customerId}.${sign(customerId, secret)}`;
}

/** Returns the Stripe customer id for a valid license code, otherwise null. */
function readLicense(code, secret) {
  if (typeof code !== 'string') return null;
  const s = code.trim();
  if (!s.startsWith(PREFIX)) return null;
  const [customerId, sig] = s.slice(PREFIX.length).split('.');
  if (!customerId || !sig || !CUSTOMER_RE.test(customerId)) return null;
  const want = Buffer.from(sign(customerId, secret));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? customerId : null;
}

module.exports = { makeLicense, readLicense };
