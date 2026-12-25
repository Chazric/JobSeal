# iOS build (needs a Mac with Xcode 15+)

The Xcode project is in `ios/App`. It was generated and synced on Linux; it has **not** been compiled yet
because iOS builds require macOS.

```bash
npm install
npm run build && npx cap sync ios
cd ios/App && pod install
open App.xcworkspace
```
In Xcode:
1. Select target **App** → Signing & Capabilities → choose your Apple Developer Team.
   Bundle ID: `com.redreishi.jobseal` (change if already taken).
2. Pick an iPhone or simulator and press Run.
3. Release: Product → Archive → Distribute App → App Store Connect.

Already set in `Info.plist`: camera, photo library, photo-library-add and location-when-in-use
permission messages. App icon is in `App/Assets.xcassets/AppIcon.appiconset`.


## In-App Purchase
Minimum iOS is 15.0 (StoreKit 2). Before archiving, add the **In-App Purchase** capability. App Store Connect setup and product IDs are in `docs/IOS_IAP.md`.
