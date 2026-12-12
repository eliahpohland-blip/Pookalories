# Pookie Store API

Independent Node/Express API for the separate Pookie Store.

## Required environment

- `SUPABASE_URL`: existing Supabase project URL
- `SUPABASE_ANON_KEY`: publishable/anon key used to validate user sessions
- `SUPABASE_SERVICE_ROLE_KEY`: server-only secret; never expose to browser or commit
- `STORE_ADMIN_USER_IDS`: comma-separated Supabase Auth UUIDs allowed to publish releases
- `STORE_CORS_ORIGINS`: exact Store frontend origin(s), comma-separated
- `STORE_RELEASE_BUCKET`: optional, defaults to `store-releases`

Run migration `supabase/migrations/20261212_pookie_store.sql` in the Supabase SQL editor before deploying.

## Security model

Every account action validates the Supabase access token with Auth. Publishing, app creation and signed APK uploads require the user's UUID to be in the server-side admin allowlist. The service-role key is only used in this backend. APK files stay in a private bucket and download URLs expire after five minutes.

## API

- Public: `GET /api/health`, `GET /api/store/apps`, `GET /api/store/apps/:appId`, `GET /api/store/apps/:appId/releases/latest?platform=android`
- Authenticated: `GET /api/store/updates`, `POST /api/store/devices/register`, `GET /api/store/notifications`, `POST /api/store/notifications/:id/read`
- Admin: `POST /api/store/admin/apps`, `POST /api/store/admin/releases`, `POST /api/store/admin/releases/:id/upload-url`, `POST /api/store/admin/releases/:id/publish`

## Current boundary

Publishing creates durable in-app notifications for users who registered an installation. Actual Android push notifications are not yet sent; they require Firebase Cloud Messaging credentials and a device-token registration flow in the Android app. The API calculates and stores a SHA-256 hash and file size when publishing an APK and performs a basic ZIP-header check. This does not verify the APK signing certificate or package identity; add `apksigner`/Android build-tool verification before broad public distribution.
