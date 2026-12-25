# JobSeal

**Capture the proof. Record the job. Generate the report. Share the evidence.**

JobSeal is an offline-first field-documentation app for dump-truck operators, roll-off/dumpster
companies, aggregate & material delivery, contractors and other field-service teams.
One codebase (React + TypeScript + Capacitor 6) builds native **Android** and **iOS** apps.

App ID: `com.redreishi.jobseal` · Version 1.0.0

## What works in this version (all on-device, no account needed)
- New Proof in 2 taps: pick a trade template (dump truck, roll-off, gravel/sand/mulch, construction,
  solar/electrical, cleaning, landscaping, equipment rental, general).
- Photos by stage (Before / During / After / Ticket / Other) from the camera or gallery.
  Each original is kept byte-for-byte, fingerprinted with **SHA-256**, and stamped with device time,
  GPS (or an honest "denied/unavailable" state) and source (camera/import).
- Job details, notes, quantity + unit, trade checklist, arrival/complete times.
- Customer signature with signer name, time and signature fingerprint.
- Professional PDF report generated offline (company logo/name, details, checklist, photos with
  time/GPS/fingerprint, signature, evidence-integrity section, history-chain head). Versioned (v1, v2…).
- Share the PDF through the phone's share sheet (email, SMS, Drive, WhatsApp, print…).
- **Verify evidence**: re-hashes every original photo and checks the tamper-evident job history chain.
- **Verify a PDF** (Reports tab): pick any PDF and check whether it matches a report generated on this device.
- Calculators: volume (rectangle/circle), weight ⇄ volume with material densities, coverage,
  truck loads (volume + payload), dumpster fill / recommended size.
- Customers list linked to jobs, job search and status filters.
- Settings: company name/contact/logo, default driver, ticket prefix, English/French/Spanish,
  imperial/metric, light/dark/system theme, full backup export/import (JSON).

## Not in this version (shown honestly in the app)
Cloud sync, team accounts, customer web links, QuickBooks or other
integrations. All data stays on the device; use **Settings → Backup** to keep a copy.

## Develop
```bash
npm install
npm run dev        # browser preview (file-input camera fallback)
npm test           # unit + repository workflow tests (Vitest)
npm run lint
npm run build      # type-check + production web build
npx cap sync       # copy web build into android/ and ios/
```
See `docs/ANDROID_BUILD.md`, `docs/IOS_BUILD.md`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`.

## JobSeal Pro (Stripe)
Free: 10 PDF reports per month. Pro: unlimited reports, monthly or yearly through Stripe Checkout.
The billing server lives in `server/` (no Stripe keys in the app). Setup, deployment and store-policy notes are in `docs/BILLING.md`.
