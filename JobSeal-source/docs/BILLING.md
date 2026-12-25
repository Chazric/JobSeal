# JobSeal Pro billing (Stripe)

## How it works
- **Free:** unlimited jobs, 10 PDF reports per calendar month on the device.
- **Pro:** unlimited PDF reports, monthly or yearly subscription.
- The app never contains a Stripe key. It talks to the small billing server in `server/`, and the server talks to Stripe.

Flow:
1. Settings → Plan → **Upgrade**. The app calls `POST /api/checkout`, and the server creates a Stripe Customer plus a Checkout Session (subscription mode).
2. Stripe Checkout opens in the in-app browser (Chrome Custom Tab or SFSafariViewController).
3. After payment, the server's `/success` page shows the **license code** and a **Return to JobSeal** button (`jobseal://pro`).
4. The app calls `GET /api/entitlement` with the license code and unlocks Pro. It also re-checks every time the app comes to the foreground.
5. Offline, Pro stays unlocked until the paid period ends plus 3 days of grace.
6. **Manage subscription** opens the Stripe Customer Portal (cancel, change card, invoices).
7. **Restore Pro with license code** unlocks Pro on a new phone.

License code = `DP-<stripe customer id>.<HMAC>`, signed with `LICENSE_SECRET`, so codes can't be guessed or forged. No database is needed because Stripe is the source of truth.

## Server endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | health check |
| GET | `/api/plans` | prices for the monthly and yearly plans (looked up by `lookup_key`) |
| POST | `/api/checkout` | `{installId, plan: "monthly"\|"yearly", license?}` → `{url, license}` |
| GET | `/api/entitlement` | `Authorization: Bearer <license>` → `{pro, status, plan, currentPeriodEnd, cancelAtPeriodEnd}` |
| POST | `/api/portal` | `Authorization: Bearer <license>` → `{url}` (Stripe billing portal) |
| GET | `/success`, `/cancel`, `/return` | pages shown in the browser after Stripe |

## Stripe setup (do test mode first)
1. Stripe Dashboard → turn **Test mode** on → Developers → API keys. Copy the **Secret key** (`sk_test_…`).
   - If you use a restricted key (`rk_…`), give it **Write** access to Customers, Checkout Sessions, Customer portal, Products and Prices, and **Read** access to Subscriptions.
2. Create the product and prices once (defaults: $14.99/month, $149/year; change with flags):
   ```bash
   cd server && npm ci
   STRIPE_SECRET_KEY=sk_test_... npm run setup-stripe -- --monthly 14.99 --yearly 149 --currency usd
   ```
3. Dashboard → Settings → Billing → **Customer portal** → Save. Stripe requires this once in test mode and once in live mode.
4. You do **not** need the publishable key (`pk_…`), because Stripe hosts the Checkout page.

## Deploy the server (Render.com, free plan)
1. Push this repo to GitHub.
2. Go to Render → **New** → **Blueprint** → pick the repo. It reads `render.yaml` and creates `jobseal-billing`.
3. Set the environment variables:
   - `STRIPE_SECRET_KEY` = your key (test first, live later)
   - `PUBLIC_URL` = the Render URL, e.g. `https://dropproof-billing.onrender.com`
   - `LICENSE_SECRET` is generated automatically. **Never change it**, because changing it invalidates existing license codes.
4. Open `https://<your-url>/api/plans`. It should list both prices.

Note: Render's free plan sleeps when idle, so the first request can take about 30 s. For paying customers, use a paid instance ($7/mo).

## Build the app against the server
```bash
VITE_BILLING_URL=https://dropproof-billing.onrender.com npm run build
npx cap sync
cd android && ./gradlew assembleDebug   # or bundleRelease for Play
```
If `VITE_BILLING_URL` is not set, the app shows "Upgrades are not available in this build", and the free limit still applies.

## Local testing without Stripe
```bash
cd server && npm run dev-mock          # fake Stripe on http://localhost:8787
VITE_BILLING_URL=http://localhost:8787 npm run build && npx cap sync android
adb reverse tcp:8787 tcp:8787          # emulator → your machine
```
Debug Android builds allow plain-http `localhost` only (`android/app/src/debug/res/xml/network_security_config.xml`). Release builds allow https only.

Tests: `cd server && npm test` (7 tests, fake Stripe). App: `npm test` includes plan/usage tests.

## App Store / Google Play rules (important)
Apple and Google generally require their own in-app purchase for digital subscriptions bought **inside** an app, and they review this. Options:
- Sell Pro on your website (Stripe) and let the app only *restore* with the license code. On iOS, hide the Upgrade buttons in the store build. Ask your store reviewer or a lawyer about the external-link rules in your countries.
- Add Apple/Google in-app purchase for the store builds and keep Stripe for web and direct-APK customers.

Check the current Apple App Review Guidelines (3.1) and Google Play Payments policy before you submit.

## Security
- Keep Stripe keys only in the server's environment variables, never in the app or in git.
- Any key that has been pasted into chat or email should be **rolled** in the Dashboard (Developers → API keys → ⋯ → Roll key).

## Live deployment

- Render service `jobseal-billing` (team RICARD DIGITAL), auto-deploys from `main` of `Chazric/JobSeal`, root `server/`.
- URL: https://dropproof-billing.onrender.com (`/health`, `/api/plans`). Stripe **test mode**.
- `.env.production` sets `VITE_BILLING_URL` to this URL, so `npm run build` turns the Upgrade buttons on.
- Free Render plan sleeps after ~15 min idle; the first request after that takes ~30-60 s.
- To go live: set the new `sk_live_` key as `STRIPE_SECRET_KEY` in Render, then run `node scripts/setup-stripe.js` with that key.
