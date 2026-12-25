# Testing

## Automated (`npm test`)
19 tests: SHA-256 vectors (WebCrypto + pure-JS fallback), UUIDs, audit chain + tamper detection,
unit conversions, calculators, input validation, ticket formatting, translation completeness, templates,
PDF-safe text, and a full repository workflow on fake IndexedDB (create job → add photo → hash → complete
→ report → status reverts on edit → verify → tampered photo detected → tampered history detected → delete cleans up).

## Manual acceptance on Android emulator (API 34) — passed
1. Home → New Proof → Dump truck delivery: job DP-YYMMDD-0001 created.
2. Take photo (Before) with camera; with no GPS fix the photo shows "Location unavailable".
3. Take photo (After) with GPS: lat/long ±5 m recorded and shown with pin.
4. Filled customer, PO, site, driver, material, quantity, notes; marked arrived; ticked checklist.
5. Customer signature captured with name + fingerprint.
6. Generate PDF report: 3-page PDF (~190 KB) with photos, GPS, SHA-256, signature, history-chain head.
7. Share: Android share sheet opens with JobSeal_<ticket>_v2.pdf.
8. Verify evidence: "Verified: all photo fingerprints and the job history match."
9. Calculators: 20 ft × 10 ft × 6 in gravel = 3.7 yd³.

## Not yet tested
iOS device/simulator (needs a Mac), real-phone GPS/camera in sunlight, very large jobs (100+ photos).

## v1.1.0 — JobSeal Pro billing (Android emulator, mock Stripe)
- Free plan: Settings → Plan shows "0/10 free reports used this month" and both upgrade prices fetched from the server.
- Upgrade Monthly → Checkout opened in a Chrome Custom Tab → mock payment → success page with license code → "Return to JobSeal" (`jobseal://pro`) → app shows "JobSeal Pro — active", renewal date, license code.
- Manage subscription → mock portal → cancel → app back to Free ("Subscription status: canceled").
- Usage set to 10/10 → Generate report blocked with "Free limit reached" and redirected to Plan.
- Build without `VITE_BILLING_URL` shows "Upgrades are not available in this build" (the shipped APK).
- Not tested: real Stripe (test or live) payments, deployed server, iOS.
- Automated: app 22 tests pass; server 7 tests pass (`cd server && npm test`).
