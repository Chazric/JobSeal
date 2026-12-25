# JobSeal Pro on iPhone: Apple In-App Purchase (StoreKit 2)

On iOS, Pro is sold **only** through Apple In-App Purchase (App Store Review Guideline 3.1.1).
Stripe Checkout and the Stripe billing portal are hidden on iPhone and iPad. Android keeps Stripe.

## What the app does
- Settings → Plan shows **Upgrade — Monthly / Yearly** with Apple's localized prices, plus **Restore App Store purchases**.
- Purchases use StoreKit 2. Apple signs each transaction, and StoreKit verifies it on the device. Unverified transactions are ignored.
- Pro is unlocked while `Transaction.currentEntitlements` contains an active, non-refunded JobSeal subscription.
  The app re-checks at launch, whenever it comes to the foreground, and when StoreKit reports a renewal, refund or Ask-to-Buy approval (`Transaction.updates`).
- **Manage subscription** opens Apple's own manage/cancel sheet.
- People who bought Pro on Android or the web can still unlock with their license code (Guideline 3.1.3(b), multiplatform services). The iOS app never links to or mentions outside purchasing.
- An Apple subscription does not unlock Android. Server-side sharing would need the App Store Server API (Phase 2).

Code:
- `ios/App/App/JobSealStorePlugin.swift`: native StoreKit 2 plugin (`getProducts`, `purchase`, `getEntitlements`, `restore`, `manageSubscriptions`).
- `ios/App/App/MainViewController.swift`: registers the plugin. `Main.storyboard` uses this class.
- `src/data/appstore.ts`: JS bridge plus the entitlement mapping (unit-tested in `src/test/appstore.test.ts`).
- Minimum iOS version is now **15.0**, the first version with StoreKit 2.

## Product IDs (must match App Store Connect exactly)
| Plan | Product ID | Suggested price |
|---|---|---|
| Monthly | `com.redreishi.jobseal.pro.monthly` | $14.99 / 1 month |
| Yearly | `com.redreishi.jobseal.pro.yearly` | $149 / 1 year (if Apple has no $149.00 price point, use the nearest one) |

Both must be in **one subscription group** called "JobSeal Pro". Rank Yearly above Monthly in the group.

## App Store Connect setup (one time)
1. **Agreements, Tax, and Banking:** sign the **Paid Apps** agreement and add your bank and tax info. Subscriptions won't load until this is done.
2. **App:** create the app with bundle ID `com.redreishi.jobseal`.
3. Go to Monetization → **Subscriptions** → create the group "JobSeal Pro" → add the two subscriptions above. For each one:
   - Set the duration and price.
   - Add a localization (display name and description, e.g. "JobSeal Pro Monthly", "Unlimited PDF proof reports").
   - Add a review screenshot of Settings → Plan.
   - Subscription group localization: add an app display name.
4. Add the **Privacy Policy URL** in App Information. Also add it to the app at build time with `VITE_PRIVACY_URL=https://…` so the Plan screen links to it. Apple requires both the Terms of Use link (the app uses Apple's standard EULA) and the Privacy Policy link.
5. Submit the subscriptions **together with the first app version** that uses them ("In-App Purchases and Subscriptions" section on the version page).

## Privacy Policy, Terms and Support (live)

Hosted free on Render (static site `jobseal-legal`, from the `legal-site/` folder; edits republish automatically):

- Privacy Policy: https://dropproof-legal.onrender.com/privacy.html
- Terms of Use (includes Apple's minimum EULA terms): https://dropproof-legal.onrender.com/terms.html
- Support: https://dropproof-legal.onrender.com/support.html
- Support email: redreishilife+jobseal@gmail.com

The app links them on the Plan card (iOS subscription disclosure) and in Settings › Help & legal (Contact support opens an email). URLs can be overridden with `VITE_PRIVACY_URL`, `VITE_TERMS_URL`, `VITE_SUPPORT_URL` and `VITE_SUPPORT_EMAIL` in `.env.production`.

In App Store Connect: App Information › Privacy Policy URL, Version › Support URL, and App Information › License Agreement (custom EULA with the Terms text, or keep Apple's standard EULA and add the Terms link to the app description).

## Xcode
1. Run `npm run build && npx cap sync ios`, then `cd ios/App && pod install`.
2. Open `ios/App/App.xcworkspace` → target **App** → Signing & Capabilities → **+ Capability → In-App Purchase**.
3. Optional local testing without App Store Connect: File → New → File → **StoreKit Configuration File**. Add the two auto-renewable subscriptions with the IDs above in one group. Then Product → Scheme → Edit Scheme → Run → Options → StoreKit Configuration → choose the file.
4. Sandbox testing on a real iPhone: App Store Connect → Users and Access → **Sandbox Testers** → add a tester. On the phone, sign in under Settings → App Store → Sandbox Account.

## Review notes to paste in App Store Connect
> JobSeal Pro (auto-renewable subscription) removes the 10-reports-per-month limit. To test: Settings → Plan → Upgrade. Restore: Settings → Plan → Restore App Store purchases. All proof data is stored on the device.

## Verified
Built and tested in the iOS Simulator with the local StoreKit configuration `ios/App/App/JobSeal.storekit`, which the shared App scheme selects. See `docs/TESTING_IOS.md`. Sandbox testing on a real device is still to do.
