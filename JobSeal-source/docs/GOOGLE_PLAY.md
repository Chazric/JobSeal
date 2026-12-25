# JobSeal on Google Play (Google Play Billing)

The Play Store build sells JobSeal Pro through **Google Play Billing** (Billing Library 8.3.0),
as Google Play's Payments policy requires. The APK you distribute yourself and the web keep Stripe.

| Build | Command | Billing |
|---|---|---|
| Google Play (`.aab`) | `npm run android:play` | Google Play Billing |
| Sideloaded APK | `npm run build && npx cap sync android && cd android && ./gradlew assembleRelease` | Stripe Checkout |
| iPhone | Xcode | Apple In-App Purchase (StoreKit 2) |

The switch is the build variable `VITE_ANDROID_STORE=play` (see `src/data/appstore.ts › storeKind`).

## App details
- Package name: `com.redreishi.jobseal`
- Version 1.4.0 (versionCode 5). Increase `versionCode` in `android/app/build.gradle` for every upload.
- targetSdk / compileSdk 36 (Android 16), minSdk 23 (Android 6.0, required by Billing Library 8).
- Output: `android/app/build/outputs/bundle/release/app-release.aab`

## Upload key (keep private)
- Keystore: `keys/dropproof-upload.jks`, alias `jobseal-upload`, details in `android/keystore.properties`.
- Both are git-ignored. Back them up somewhere safe (password manager + offline copy).
- Use **Play App Signing** (default): Google holds the app signing key and this file is only the *upload* key.
  If it is lost, Google can reset the upload key.

## Play Console setup
1. **Create app:** Play Console › Create app › name `JobSeal`, App, Free (subscriptions are in-app), accept declarations.
2. **Payments profile:** Settings › Payments profile (merchant account), bank account and tax info for RED REISHI LLC.
3. **Upload the first build:** Testing › Internal testing › Create release › upload `app-release.aab`.
   Play only lets you create subscriptions after an AAB with the Billing permission has been uploaded.
4. **Subscriptions:** Monetize › Products › Subscriptions › Create subscription:

   | Product ID | Name | Base plan ID | Billing period | Price (US) |
   |---|---|---|---|---|
   | `com.redreishi.jobseal.pro.monthly` | JobSeal Pro Monthly | `monthly` | 1 month, auto-renewing | $14.99 |
   | `com.redreishi.jobseal.pro.yearly` | JobSeal Pro Yearly | `yearly` | 1 year, auto-renewing | $149.00 |

   Activate each base plan. Optional: add a free-trial offer (for example 7 days) to a base plan; the app shows
   whatever price/offer Play returns.
5. **License testing:** Settings › License testing › add the Gmail accounts of testers (test cards, no charge,
   renewals every few minutes).
6. **Store listing:** short and full description, icon 512×512, feature graphic 1024×500, phone screenshots.
7. **App content:**
   - Privacy policy: https://dropproof-legal.onrender.com/privacy.html
   - Data safety: answers in `policies/word/JobSeal_App_Privacy_Answer_Sheet.docx` (Google Play section).
   - Ads: No. Target audience: 18+. Content rating questionnaire: business/productivity tool.
   - Permissions used: Camera, Location (while in use), Photos.
8. **Testing track:** a new *personal* developer account must run a closed test with 12 testers for 14 days
   before production. Organization accounts (RED REISHI LLC with D-U-N-S) do not.

## What the app does
- Plan card shows Google Play prices in the customer's currency, Upgrade buttons open the Google Play purchase sheet.
- Purchases are acknowledged right away (Play refunds unacknowledged purchases after 3 days).
- Pending purchases (cash/slow payment methods) show "pending" and unlock Pro when Play confirms them.
- **Restore Google Play purchases** re-reads the active subscriptions of the signed-in Google account.
- **Manage subscription** opens Google Play's own subscription page for cancelling or changing plan.
- Status is re-checked on every launch and when the app returns to the foreground. If Play can't be
  reached, the last confirmed status counts for up to 7 days offline.
- People who bought Pro on the web can still use **Restore Pro with license code**.

## Before production
- Test with a license tester: buy monthly, buy yearly, restore after reinstall, cancel, let it expire,
  and a declined test card.
- Optional later: Real-time developer notifications plus server-side purchase verification
  (Google Play Developer API) for refund/fraud checks. The current version checks on the device.
