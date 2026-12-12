# Pookalories – iOS setup

This branch prepares the existing Capacitor 7 app for iOS. The React app, Supabase authentication/sync, diary, recipes and parser remain shared with Android and web.

## Requirements

- macOS with Xcode 16 or newer (Capacitor 7 requirement)
- Xcode Command Line Tools selected in Xcode > Settings > Locations
- Node.js and npm
- CocoaPods installed and available in the terminal

## First-time setup on the Mac

```bash
git checkout feature/ios-preparation
npm install
npm run ios:add
npm run ios:sync
npm run ios:open
```

If the iOS platform already exists, skip `npm run ios:add` and run `npm run ios:sync`.

## Native iOS settings to verify in Xcode

1. Set the iOS deployment target to **15.5**. The currently installed ML Kit barcode scanner plugin requires iOS 15.5.
2. In the app target's Signing & Capabilities, select the correct Apple development team.
3. Add the **HealthKit** capability.
4. Confirm the following privacy descriptions in `ios/App/App/Info.plist`:
   - `NSCameraUsageDescription`: Pookalories uses the camera to scan food barcodes and capture meal photos.
   - `NSMicrophoneUsageDescription`: Pookalories uses the microphone for meal dictation.
   - `NSSpeechRecognitionUsageDescription`: Pookalories converts meal dictation into text.
   - `NSHealthShareUsageDescription`: Pookalories reads step counts from Apple Health to show activity in your diary.
   - `NSHealthUpdateUsageDescription`: Only add this if the app later writes data to Apple Health. Current step integration reads data only, so do not request write access unnecessarily.

## Platform feature notes

- **Health:** the existing `@capgo/capacitor-health` plugin supports HealthKit on iOS and Health Connect on Android. The iOS HealthKit capability and read permission must be configured in Xcode.
- **Barcode:** the existing ML Kit plugin supports iOS, but its iOS deployment target is 15.5 and it requires the camera usage description.
- **Voice input:** the existing speech-recognition plugin supports iOS and requires microphone and speech-recognition usage descriptions.
- **Meal photos:** image selection/compression is web-based and should work in the iOS WebView; verify camera/photo-library flows on a real device.
- **Push notifications, deep links, sign-in redirects and file export:** verify separately on a real iPhone before release.

## Build and test

```bash
npm run build
npx cap sync ios
npx cap open ios
```

Run on an iPhone simulator first, then a physical iPhone. Verify Google/email sign-in, cross-device Supabase sync, adding/editing diary entries, barcode scan, photo capture, dictation, HealthKit step permissions and background/resume behavior.

## Distribution

A free Apple ID can be used for limited local development signing. TestFlight and App Store distribution require Apple Developer Program membership. Do not upload a release until the privacy policy, App Privacy answers, screenshots, support URL and signing settings are ready.
