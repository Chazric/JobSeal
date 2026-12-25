# Android build

Requirements: Node 20, JDK 17, Android SDK 34 (Android Studio is easiest).

```bash
npm install
npm run build && npx cap sync android
cd android
./gradlew assembleDebug           # app/build/outputs/apk/debug/app-debug.apk
```
Install on a phone: enable "Install unknown apps", copy `JobSeal-debug.apk`, tap it
(or `adb install -r JobSeal-debug.apk`).

## Play Store release
1. Create an upload key once (keep it safe and backed up):
   `keytool -genkey -v -keystore dropproof-upload.jks -alias jobseal -keyalg RSA -keysize 2048 -validity 10000`
2. In Android Studio: Build → Generate Signed Bundle → Android App Bundle → choose the key.
   Or add a `signingConfigs.release` block in `android/app/build.gradle` and run `./gradlew bundleRelease`.
3. Bump `versionCode` / `versionName` in `android/app/build.gradle` for every upload.
4. Play Console: create app "JobSeal", upload the .aab, fill Data safety
   (camera, precise location, photos — stored on device only, not collected by the developer).

Permissions declared: CAMERA, ACCESS_FINE/COARSE_LOCATION, READ_MEDIA_IMAGES (camera/GPS hardware optional).
