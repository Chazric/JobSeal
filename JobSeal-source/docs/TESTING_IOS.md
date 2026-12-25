# iOS Simulator test: Apple In-App Purchase (StoreKit 2)

Tested on 2026-10-20 with Xcode 26.6 (17F113) on macOS 26.6. Device: iPhone 17 Simulator, iOS 26.5. Build from `main` @ 593f696 plus this branch.
Purchases used the local StoreKit configuration `ios/App/App/JobSeal.storekit` (selected in the shared App scheme under Run > Options). App Store Connect and Stripe were not used.

## Build
`npm ci && npm run build && npx cap sync ios`, then `cd ios/App && pod install` (CocoaPods 1.17), then build the `App` scheme for the iOS Simulator.
**Result: BUILD SUCCEEDED.** `JobSealStorePlugin.swift` and `MainViewController.swift` compiled on the first try with 0 errors and 0 warnings. No Swift changes were needed.

## Results
| Check | Result |
|---|---|
| Plan card loads Apple prices (Monthly $14.99/month, Yearly $149.00/year) | PASS |
| Buy Monthly → Apple sheet → "JobSeal Pro — active", renews in 1 month | PASS |
| Manage subscription opens Apple's manage sheet | PASS |
| Clear app data (WebKit storage), relaunch → Pro restored from StoreKit at launch | PASS |
| Restore App Store purchases button calls `AppStore.sync()` and re-checks entitlements | PASS |
| Delete + reinstall → Restore | Can't be tested in Xcode: Xcode's local StoreKit environment deletes the app's transactions when the app is uninstalled (Transaction Manager shows "No Transactions"). The app correctly shows Free. Needs a sandbox tester on a real device. |
| Refund in Debug > StoreKit > Manage Transactions → app returns to Free right away (`Transaction.updates`) | PASS |
| Buy Yearly → Pro active, renews 10/20/2027 | PASS (the Pro card shows the renewal date. It doesn't show a plan name for either plan.) |
| Cancel renewal in Transaction Manager → card shows "Ends …" | PASS (applies on the next foreground) |
| Expire (renewal rate set to 30 s for this test, then cancelled) → app returns to Free | PASS |
| No Stripe purchase or portal buttons on iOS | PASS (only the license-code restore remains, as designed) |
| Apple auto-renew disclosure text + Terms of Use (Apple EULA) link | PASS. The Privacy Policy link only appears when the build sets `VITE_PRIVACY_URL`. |
| Core flow: New Proof → Import → Photo Library → Generate PDF report → Share | PASS (1-page PDF with photo, GPS and SHA-256) |

## Notes
- Settings > About still says "JobSeal 1.1.0" (`APP_VERSION` in `SettingsScreen.tsx`), and Xcode's `MARKETING_VERSION` is 1.1. Bump both before submitting.
- The renewal rate in `JobSeal.storekit` is set back to Real Time.
- Still needs a real device or App Store Connect: sandbox purchases, restore after reinstall or on a second device, Ask to Buy, the In-App Purchase capability with signing, and App Review.
