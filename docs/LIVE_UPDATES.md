# Pookalories Live Updates

Pookalories uses \`@capgo/capacitor-updater\` in manual mode for Android WebView bundles. Update archives and the current manifest are hosted on the existing GitHub Pages site; no Capgo Cloud account or token is required.

## Publish a live update

1. Merge/push the web-layer changes through the normal Pookalories source workflow so the current source is on the \`render-deploy\` branch.
2. Open **GitHub → Actions → Publish Pookalories Live Update**.
3. Choose **Run workflow**.
4. Enter the release notes shown to users.
5. Keep the mandatory option at \`false\` for normal feature releases. Choose \`true\` only for a critical update that users must install immediately.
6. Start the workflow and wait for its green success result.

The workflow runs the test suite, builds the current web layer, creates a Capacitor-compatible ZIP, writes \`ota/latest.json\`, and publishes both to GitHub Pages.

The app checks the manifest on launch. When a new bundle is found, the Play-Store-inspired update screen shows the version and release notes. The native updater downloads the ZIP, activates it and reloads the WebView. User accounts and tracked data remain in the existing application storage.

## Update URLs

- Manifest: https://pookalories.github.io/Pookalories/ota/latest.json
- OTA bundles: https://pookalories.github.io/Pookalories/ota/

## Important boundaries

- OTA releases are limited to the HTML, CSS and JavaScript/WebView layer.
- Capacitor plugins, Android permissions, Gradle settings, app identity and other native changes still require a new Android APK.
- The current Android build pipeline still produces a debug APK. Do not use that output as a long-term in-place update channel.
- A proper sideloaded APK update requires the same stable signing key for every release. The signing key must be stored as a GitHub Actions secret, never committed to this repository. Existing 0.10.3 debug installs may require a one-time reinstall before moving onto a stable release-signed channel.
- If Pookalories is later distributed through Google Play, native updates should use Google Play's in-app update API. Store-distributed apps must follow Play's update policies; the self-hosted OTA path should only ship permitted web assets and must not be used to replace Play's native update mechanism.

## Rollback

Do not publish another bundle with an old version label. For a bad web release, publish a corrected bundle through the same workflow. The plugin keeps the previous working bundle and will roll back when a new bundle fails its app-ready check.
