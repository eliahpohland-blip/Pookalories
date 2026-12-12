import express from 'express';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
const port = Number(process.env.PORT || 8790);
const supabaseUrl = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const allowedOrigins = new Set((process.env.STORE_CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean));
const bucket = process.env.STORE_RELEASE_BUCKET || 'store-releases';
const adminIds = new Set((process.env.STORE_ADMIN_USER_IDS || '').split(',').map(v => v.trim()).filter(Boolean));
const adminActivationCode = process.env.STORE_ADMIN_ACTIVATION_CODE || '';

if (!supabaseUrl || !anonKey || !serviceKey) {
  console.error('Missing SUPABASE_URL, SUPABASE_ANON_KEY or SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const adminDb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/api/store', rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-8', legacyHeaders: false }));

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
async function getUser(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) return null;
  const { data, error } = await authClient.auth.getUser(match[1]);
  if (error || !data?.user) return null;
  return { user: data.user, token: match[1] };
}
const requireUser = asyncRoute(async (req, res, next) => {
  const auth = await getUser(req);
  if (!auth) return res.status(401).json({ error: 'Bitte melde dich im Pookie Store an.' });
  req.storeUser = auth.user;
  req.storeToken = auth.token;
  next();
});
const requireAdmin = asyncRoute(async (req, res, next) => {
  if (!req.storeUser) return res.status(403).json({ error: 'Nur freigeschaltete Store-Administratoren dürfen diese Aktion ausführen.' });
  if (adminIds.has(req.storeUser.id)) return next();
  const { data, error } = await adminDb.from('store_admins').select('user_id').eq('user_id', req.storeUser.id).maybeSingle();
  if (error) throw error;
  if (!data) return res.status(403).json({ error: 'Nur freigeschaltete Store-Administratoren dürfen diese Aktion ausführen.' });
  next();
});
const safeAppId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,48}$/.test(value);
const validVersion = value => typeof value === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:[-+][0-9A-Za-z.-]+)?$/.test(value);
const slug = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 49);

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'pookie-store-api' }));
app.get('/api/store/apps', asyncRoute(async (_req, res) => {
  const { data, error } = await adminDb.from('store_apps').select('id,name,description,icon_url,category,platforms,created_at').eq('published', true).order('name');
  if (error) throw error;
  res.json({ apps: data || [] });
}));
app.get('/api/store/apps/:appId', asyncRoute(async (req, res) => {
  const { data: appRow, error } = await adminDb.from('store_apps').select('id,name,description,icon_url,category,platforms,created_at').eq('id', req.params.appId).eq('published', true).maybeSingle();
  if (error) throw error;
  if (!appRow) return res.status(404).json({ error: 'App nicht gefunden.' });
  const { data: releases, error: releaseError } = await adminDb.from('store_releases').select('id,version,platform,build_number,changelog,min_supported_version,published_at,sha256,file_size').eq('app_id', appRow.id).eq('status', 'published').order('published_at', { ascending: false }).limit(30);
  if (releaseError) throw releaseError;
  res.json({ app: appRow, releases: releases || [] });
}));
app.get('/api/store/apps/:appId/releases/latest', asyncRoute(async (req, res) => {
  const platform = String(req.query.platform || 'android');
  if (!['android', 'web'].includes(platform)) return res.status(400).json({ error: 'Unbekannte Plattform.' });
  const { data, error } = await adminDb.from('store_releases').select('id,version,platform,build_number,changelog,min_supported_version,published_at,sha256,file_size,storage_path').eq('app_id', req.params.appId).eq('platform', platform).eq('status', 'published').order('build_number', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!data) return res.status(404).json({ error: 'Noch kein Release veröffentlicht.' });
  let downloadUrl = null;
  if (platform === 'android' && data.storage_path) {
    const { data: signed, error: signError } = await adminDb.storage.from(bucket).createSignedUrl(data.storage_path, 300);
    if (signError) throw signError;
    downloadUrl = signed.signedUrl;
  }
  res.json({ release: { ...data, storage_path: undefined }, downloadUrl });
}));
app.get('/api/store/updates', requireUser, asyncRoute(async (req, res) => {
  const { data: installs, error } = await adminDb.from('store_installations').select('app_id,platform,installed_version').eq('user_id', req.storeUser.id);
  if (error) throw error;
  const updates = [];
  for (const install of installs || []) {
    const { data, error: releaseError } = await adminDb.from('store_releases').select('id,version,platform,build_number,changelog,published_at,storage_path').eq('app_id', install.app_id).eq('platform', install.platform).eq('status', 'published').order('build_number', { ascending: false }).limit(1).maybeSingle();
    if (releaseError) throw releaseError;
    if (data && data.version !== install.installed_version) {
      let downloadUrl = null;
      if (data.storage_path) {
        const { data: signed, error: signError } = await adminDb.storage.from(bucket).createSignedUrl(data.storage_path, 300);
        if (signError) throw signError;
        downloadUrl = signed.signedUrl;
      }
      updates.push({ ...data, storage_path: undefined, app_id: install.app_id, installed_version: install.installed_version, downloadUrl });
    }
  }
  res.json({ updates });
}));
app.post('/api/store/devices/register', requireUser, asyncRoute(async (req, res) => {
  const appId = String(req.body?.appId || '');
  const platform = String(req.body?.platform || '');
  const version = String(req.body?.installedVersion || '');
  if (!safeAppId(appId) || !['android', 'web'].includes(platform) || !validVersion(version)) return res.status(400).json({ error: 'App, Plattform oder Versionsnummer ist ungültig.' });
  const { error } = await adminDb.from('store_installations').upsert({ user_id: req.storeUser.id, app_id: appId, platform, installed_version: version, last_seen_at: new Date().toISOString() }, { onConflict: 'user_id,app_id,platform' });
  if (error) throw error;
  res.json({ registered: true });
}));
app.get('/api/store/notifications', requireUser, asyncRoute(async (req, res) => {
  const { data, error } = await adminDb.from('store_notifications').select('id,title,body,app_id,release_id,created_at,read_at').eq('user_id', req.storeUser.id).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  res.json({ notifications: data || [] });
}));
app.post('/api/store/notifications/:id/read', requireUser, asyncRoute(async (req, res) => {
  const { error } = await adminDb.from('store_notifications').update({ read_at: new Date().toISOString() }).eq('id', req.params.id).eq('user_id', req.storeUser.id);
  if (error) throw error;
  res.json({ read: true });
}));

app.get('/api/store/admin/me', requireUser, requireAdmin, (_req, res) => res.json({ admin: true }));
app.post('/api/store/admin/activate', requireUser, asyncRoute(async (req, res) => {
  const supplied = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!adminActivationCode || supplied.length < 20 || supplied.length > 200) return res.status(403).json({ error: 'Der Freischaltcode ist ungültig.' });
  const expected = Buffer.from(adminActivationCode);
  const actual = Buffer.from(supplied);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return res.status(403).json({ error: 'Der Freischaltcode ist ungültig.' });
  const { error } = await adminDb.from('store_admins').upsert({ user_id: req.storeUser.id, activated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  res.json({ activated: true });
}));

app.post('/api/store/admin/apps', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const id = slug(req.body?.id);
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const description = String(req.body?.description || '').trim().slice(0, 500);
  if (!safeAppId(id) || !name || !description) return res.status(400).json({ error: 'App-ID, Name und Beschreibung sind erforderlich.' });
  const row = { id, name, description, category: String(req.body?.category || 'Apps').slice(0, 60), icon_url: req.body?.iconUrl || null, platforms: Array.isArray(req.body?.platforms) ? req.body.platforms.filter(x => ['android', 'web'].includes(x)) : ['web'], published: false, created_by: req.storeUser.id };
  const { data, error } = await adminDb.from('store_apps').insert(row).select().single();
  if (error) throw error;
  res.status(201).json({ app: data });
}));
app.post('/api/store/admin/releases', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const appId = String(req.body?.appId || '');
  const version = String(req.body?.version || '');
  const platform = String(req.body?.platform || '');
  const buildNumber = Number(req.body?.buildNumber);
  const changelog = Array.isArray(req.body?.changelog) ? req.body.changelog.map(x => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 30) : [];
  if (!safeAppId(appId) || !validVersion(version) || !['android', 'web'].includes(platform) || !Number.isSafeInteger(buildNumber) || buildNumber < 1 || changelog.length === 0) return res.status(400).json({ error: 'App, Version, Plattform, Build-Nummer und Changelog sind erforderlich.' });
  const { data: appRow, error: appError } = await adminDb.from('store_apps').select('id').eq('id', appId).maybeSingle();
  if (appError) throw appError;
  if (!appRow) return res.status(404).json({ error: 'App nicht gefunden.' });
  const row = { app_id: appId, version, platform, build_number: buildNumber, changelog, min_supported_version: req.body?.minSupportedVersion || null, status: 'draft', created_by: req.storeUser.id };
  let { data, error } = await adminDb.from('store_releases').insert(row).select().single();
  let assignedBuildNumber = buildNumber;
  // If a previous attempt already reserved this app/platform/build number, allocate the next free number.
  if (error?.code === '23505' && String(error.message || '').includes('store_releases_app_id_platform_build_number_key')) {
    const { data: existing, error: lookupError } = await adminDb.from('store_releases').select('build_number').eq('app_id', appId).eq('platform', platform).order('build_number', { ascending: false }).limit(1).maybeSingle();
    if (lookupError) throw lookupError;
    assignedBuildNumber = Math.max(buildNumber, Number(existing?.build_number || 0) + 1);
    ({ data, error } = await adminDb.from('store_releases').insert({ ...row, build_number: assignedBuildNumber }).select().single());
  }
  if (error) throw error;
  res.status(201).json({ release: data, buildNumberAdjusted: assignedBuildNumber !== buildNumber, requestedBuildNumber: buildNumber });
}));
app.post('/api/store/admin/releases/:id/upload-url', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const { data: release, error } = await adminDb.from('store_releases').select('id,app_id,platform,status').eq('id', req.params.id).maybeSingle();
  if (error) throw error;
  if (!release || release.platform !== 'android' || release.status !== 'draft') return res.status(404).json({ error: 'Kein offener Android-Release gefunden.' });
  const path = `${release.app_id}/${release.id}.apk`;
  const { data, error: uploadError } = await adminDb.storage.from(bucket).createSignedUploadUrl(path, { upsert: false });
  if (uploadError) throw uploadError;
  const { error: updateError } = await adminDb.from('store_releases').update({ storage_path: path }).eq('id', release.id);
  if (updateError) throw updateError;
  res.json({ path, token: data.token, signedUrl: data.signedUrl, uploadUrl: data.signedUrl });
}));
app.post('/api/store/admin/releases/:id/publish', requireUser, requireAdmin, asyncRoute(async (req, res) => {
  const { data: release, error } = await adminDb.from('store_releases').select('*').eq('id', req.params.id).eq('status', 'draft').maybeSingle();
  if (error) throw error;
  if (!release) return res.status(404).json({ error: 'Release-Entwurf nicht gefunden.' });
  if (release.platform === 'android' && !release.storage_path) return res.status(400).json({ error: 'Vor der Veröffentlichung muss eine APK hochgeladen werden.' });
  const { data: appRow, error: appError } = await adminDb.from('store_apps').select('id,name').eq('id', release.app_id).single();
  if (appError) throw appError;

  let releaseIntegrity = {};
  if (release.platform === 'android') {
    const { data: file, error: downloadError } = await adminDb.storage.from(bucket).download(release.storage_path);
    if (downloadError || !file) return res.status(400).json({ error: 'Die APK-Datei fehlt im Store-Speicher oder kann nicht gelesen werden.' });
    if (file.size < 8 || file.size > 200_000_000) return res.status(400).json({ error: 'Die APK-Datei hat eine ungültige Größe (maximal 200 MB).' });
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return res.status(400).json({ error: 'Die hochgeladene Datei ist keine gültige APK/ZIP-Datei.' });
    releaseIntegrity = { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), file_size: bytes.length };
  }

  const { error: appPublishError } = await adminDb.from('store_apps').update({ published: true }).eq('id', release.app_id);
  if (appPublishError) throw appPublishError;
  const { error: updateError } = await adminDb.from('store_releases').update({ ...releaseIntegrity, status: 'published', published_at: new Date().toISOString() }).eq('id', release.id).eq('status', 'draft');
  if (updateError) throw updateError;

  const { data: users, error: usersError } = await adminDb.from('store_installations').select('user_id').eq('app_id', release.app_id).eq('platform', release.platform);
  if (usersError) throw usersError;
  const uniqueUsers = [...new Set((users || []).map(x => x.user_id))];
  let notificationsCreated = true;
  if (uniqueUsers.length) {
    const rows = uniqueUsers.map(user_id => ({ user_id, app_id: release.app_id, release_id: release.id, title: `${appRow.name}: Update ${release.version}`, body: release.changelog.join(' · ').slice(0, 500) }));
    const { error: notifyError } = await adminDb.from('store_notifications').insert(rows);
    if (notifyError) {
      notificationsCreated = false;
      console.error('Store notification insert failed:', notifyError.message);
    }
  }
  res.json({ published: true, notifiedUsers: notificationsCreated ? uniqueUsers.length : 0, notificationsCreated, sha256: releaseIntegrity.sha256 || null, fileSize: releaseIntegrity.file_size || null, push: 'not-configured', note: 'In-App-Benachrichtigungen werden angelegt. Push benötigt zusätzlich FCM und registrierte Android-Geräte.' });
}));

app.use((error, _req, res, _next) => {
  console.error('Pookie Store API error:', error?.message || error);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Der Store-Server konnte die Anfrage nicht verarbeiten.' });
});
app.listen(port, '0.0.0.0', () => console.log(`Pookie Store API läuft auf Port ${port}`));
