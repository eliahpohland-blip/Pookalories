import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';

const app = express();
app.set('trust proxy', 1);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
app.use(express.json({ limit: '5mb' }));

// Capacitor-WebView calls the separately hosted API. Only native app origins
// and explicitly configured web origins are allowed.
const allowedOrigins = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost', ...(process.env.CORS_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean)]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-pookalories-api-key');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function getRequestAi(req) {
  const personalKey = typeof req.headers['x-pookalories-api-key'] === 'string' ? req.headers['x-pookalories-api-key'].trim() : '';
  const isLegacyKey = /^AIza[A-Za-z0-9_-]{20,}$/.test(personalKey);
  const isAuthKey = personalKey.startsWith('AQ.') && personalKey.length >= 20;
  if (!personalKey || personalKey.length > 200 || (!isLegacyKey && !isAuthKey)) return null;

  // Use Google's native Gemini generateContent endpoint and x-goog-api-key.
  return {
    apiKey: personalKey,
    chat: {
      completions: {
        create: async (request) => {
          const systemText = request.messages
            .filter(message => message.role === 'system')
            .map(message => String(message.content || ''))
            .join(' ');
          const contents = request.messages
            .filter(message => message.role !== 'system')
            .map(message => ({
              role: message.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: String(message.content ?? '') }],
            }));

          const generationConfig = {};
          if (Number.isFinite(request.max_completion_tokens)) {
            generationConfig.maxOutputTokens = request.max_completion_tokens;
          }
          // Gemini 3 models expose an explicit thinking budget. Keep user-facing
          // chat low-latency and use minimal reasoning for constrained recipe JSON.
          if (['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'].includes(String(request.thinking_level || '').toUpperCase())) {
            generationConfig.thinkingConfig = { thinkingLevel: String(request.thinking_level).toUpperCase() };
          }
          if (Number.isFinite(request.temperature)) generationConfig.temperature = request.temperature;
          const schema = request.response_format?.json_schema?.schema;
          if (schema) {
            generationConfig.responseMimeType = 'application/json';
            generationConfig.responseSchema = toGeminiResponseSchema(schema);
          }

          const body = { contents };
          if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
          if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': personalKey,
              },
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(Number(request.timeout_ms) || 30_000),
            },
          );
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const error = new Error(data?.error?.message || `Gemini request failed with HTTP ${response.status}`);
            error.status = response.status;
            error.error = data?.error;
            throw error;
          }

          const text = (data?.candidates?.[0]?.content?.parts || [])
            .map(part => typeof part.text === 'string' ? part.text : '')
            .join('')
            .trim();
          return { choices: [{ message: { content: text } }] };
        },
      },
    },
  };
}

function toGeminiResponseSchema(schema) {
  const type = String(schema?.type || '').toUpperCase();
  const result = {};
  if (type) result.type = type;
  if (typeof schema?.description === 'string') result.description = schema.description;
  if (Array.isArray(schema?.enum)) result.enum = schema.enum;
  if (schema?.properties && typeof schema.properties === 'object') {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toGeminiResponseSchema(value)]),
    );
  }
  if (Array.isArray(schema?.required)) result.required = schema.required;
  if (Number.isFinite(schema?.minItems)) result.minItems = schema.minItems;
  if (Number.isFinite(schema?.maxItems)) result.maxItems = schema.maxItems;
  if (schema?.items) result.items = toGeminiResponseSchema(schema.items);
  return result;
}

const personalAiModel = 'gemini-3.1-flash-lite';

function getAiFailure(error, fallback) {
  const status = Number(error?.status || error?.response?.status || 0);
  const detail = String(error?.message || error?.error?.message || '').toLowerCase();
  if (status === 429) return { status: 429, message: 'Das kostenlose Gemini-Kontingent oder das Anfragelimit ist erreicht. Bitte warte, bis das Kontingent zurückgesetzt wird, oder prüfe die Limits in Google AI Studio.' };
  if (status === 401 || status === 403 || /api.?key.*(invalid|not valid)|invalid api key/.test(detail)) return { status: 401, message: 'Google Gemini hat deinen API-Key abgelehnt. Bitte prüfe den Google-Key in den Pookalories-Einstellungen.' };
  if (status === 404) return { status: 404, message: 'Das Gemini-Modell ist für diesen API-Key nicht verfügbar. Prüfe Modellzugriff und Projekt in Google AI Studio.' };
  return { status: 502, message: fallback };
}


// Open Food Facts: upstream calls use one cache and conservative queue.
// OFF limits search queries to 10/minute/IP and requests a descriptive User-Agent.
const OFF_USER_AGENT = 'Pookalories/0.8 (https://github.com/pookalories/Pookalories)';
const offCache = new Map();
let offQueue = Promise.resolve();
let offLastRequestAt = 0;
const offPending = new Map();

const offLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Zu viele Lebensmittelsuchen in kurzer Zeit. Bitte warte kurz.' },
});

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function parseRetryAfter(response) {
  const header = response.headers.get('retry-after');
  if (!header) return 20_000;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(1000, Math.min(60_000, seconds * 1000));
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(1000, Math.min(60_000, date - Date.now())) : 20_000;
}

function rememberOffResponse(url, data, freshMs, staleMs) {
  offCache.set(url, {
    data,
    expiresAt: Date.now() + freshMs,
    staleUntil: Date.now() + staleMs,
  });
  if (offCache.size > 500) {
    const oldestKey = offCache.keys().next().value;
    if (oldestKey) offCache.delete(oldestKey);
  }
}

function fetchOpenFoodFacts(url, freshMs, staleMs) {
  const existing = offPending.get(url);
  if (existing) return existing;
  const task = offQueue.catch(() => undefined).then(async () => {
    const initial = offCache.get(url);
    if (initial && initial.expiresAt > Date.now()) return { data: initial.data, stale: false };

    let lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const waitMs = Math.max(0, 6500 - (Date.now() - offLastRequestAt));
      if (waitMs > 0) await sleep(waitMs);
      offLastRequestAt = Date.now();

      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'User-Agent': OFF_USER_AGENT },
          signal: AbortSignal.timeout(15_000),
        });

        if (!response.ok) {
          const error = new Error(
            response.status === 429 || response.status === 503
              ? 'Open Food Facts begrenzt gerade Anfragen. Der Abruf wird kurz pausiert.'
              : 'Open Food Facts antwortet mit HTTP ' + response.status + '.',
          );
          error.status = response.status;
          if (attempt === 0 && [502, 503, 504].includes(response.status)) {
            await sleep(parseRetryAfter(response));
            lastError = error;
            continue;
          }
          throw error;
        }

        const data = await response.json();
        rememberOffResponse(url, data, freshMs, staleMs);
        return { data, stale: false };
      } catch (error) {
        lastError = error;
        if (attempt === 0 && ![429, 502, 503, 504].includes(Number(error?.status || 0))) {
          await sleep(1500);
        }
      }
    }

    const previous = offCache.get(url);
    if (previous && previous.staleUntil > Date.now()) return { data: previous.data, stale: true };
    throw lastError || new Error('Open Food Facts ist vorübergehend nicht erreichbar.');
  });

  offPending.set(url, task);
  void task.then(
    () => { if (offPending.get(url) === task) offPending.delete(url); },
    () => { if (offPending.get(url) === task) offPending.delete(url); },
  );
  offQueue = task.then(() => undefined, () => undefined);
  return task;
}

app.get('/api/foods/search', offLimiter, async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().replace(/\s+/g, ' ') : '';
  if (query.length < 2 || query.length > 80) {
    return res.status(400).json({ error: 'Bitte gib einen Suchbegriff mit 2 bis 80 Zeichen ein.' });
  }

  const params = new URLSearchParams({
    search_terms: query,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: '20',
    fields: 'product_name,product_name_de,brands,nutriments,code',
    lc: 'de',
    cc: 'de',
  });
  const url = 'https://world.openfoodfacts.org/cgi/search.pl?' + params.toString();

  try {
    const result = await fetchOpenFoodFacts(url, 10 * 60_000, 24 * 60 * 60_000);
    return res.json({ products: result.data?.products || [], stale: result.stale });
  } catch (error) {
    console.error('Open Food Facts search failed:', error?.message || error);
    return res.status(503).json({
      error: 'Open Food Facts ist gerade nicht erreichbar oder begrenzt Anfragen. Bitte versuche es gleich erneut.',
    });
  }
});

app.get('/api/foods/barcode/:barcode', offLimiter, async (req, res) => {
  const barcode = String(req.params.barcode || '').trim();
  if (!/^\d{8,14}$/.test(barcode)) {
    return res.status(400).json({ error: 'Der Barcode muss aus 8 bis 14 Ziffern bestehen.' });
  }
  const fields = 'product_name,product_name_de,brands,nutriments,code';
  const url = 'https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(barcode) + '.json?fields=' + encodeURIComponent(fields);

  try {
    const result = await fetchOpenFoodFacts(url, 7 * 24 * 60 * 60_000, 90 * 24 * 60 * 60_000);
    return res.json({
      status: result.data?.status || 0,
      product: result.data?.product || null,
      stale: result.stale,
    });
  } catch (error) {
    console.error('Open Food Facts barcode lookup failed:', error?.message || error);
    return res.status(503).json({ error: 'Die Barcode-Datenbank ist gerade nicht erreichbar. Bitte versuche es erneut.' });
  }
});

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.AI_REQUESTS_PER_MINUTE || 8),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Gerade sind zu viele Anfragen eingegangen. Bitte versuche es gleich erneut.' },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, aiConfigured: true, aiProvider: 'Google Gemini', aiModel: personalAiModel, apiKeyMode: 'Google Gemini key per user', acceptsOpenAIKeys: false });
});

// Public exercise library from wger. Cache query results briefly so the app
// does not hit the upstream API for every repeated search.
const fitnessExerciseCache = new Map();
const fitnessExerciseCacheTtlMs = 6 * 60 * 60 * 1000;
const fitnessExerciseLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const plainText = (value) => String(value || '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 900);
const normalizeExerciseText = (value) => String(value || '').toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

app.get('/api/fitness/exercises', fitnessExerciseLimiter, async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  if (query.length < 2) return res.status(400).json({ error: 'Bitte mindestens zwei Zeichen eingeben.' });
  const cacheKey = normalizeExerciseText(query);
  const cached = fitnessExerciseCache.get(cacheKey);
  if (cached && Date.now() - cached.createdAt < fitnessExerciseCacheTtlMs) return res.json(cached.payload);

  try {
    const url = new URL('https://wger.de/api/v2/exerciseinfo/');
    url.searchParams.set('name__search', query);
    url.searchParams.set('language__code', 'de,en');
    url.searchParams.set('limit', '20');
    const upstream = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Pookalories/0.7.4 (exercise library search)' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!upstream.ok) {
      const error = new Error(`Exercise library returned HTTP ${upstream.status}`);
      error.status = upstream.status;
      throw error;
    }
    const data = await upstream.json();
    const normalizedQuery = normalizeExerciseText(query);
    const exercises = (Array.isArray(data?.results) ? data.results : []).map(item => {
      const translations = Array.isArray(item?.translations) ? item.translations.filter(entry => entry && typeof entry.name === 'string') : [];
      const translation = translations.find(entry => normalizeExerciseText(entry.name).includes(normalizedQuery)) || translations[0];
      const image = Array.isArray(item?.images) ? item.images.find(entry => entry?.is_main) || item.images[0] : null;
      const video = Array.isArray(item?.videos) ? item.videos.find(entry => entry?.is_main) || item.videos[0] : null;
      return {
        id: Number(item?.id),
        name: plainText(translation?.name || `Übung ${item?.id || ''}`),
        description: plainText(translation?.description),
        category: plainText(item?.category?.name),
        muscles: Array.isArray(item?.muscles) ? item.muscles.map(muscle => plainText(muscle?.name)).filter(Boolean).slice(0, 8) : [],
        secondaryMuscles: Array.isArray(item?.muscles_secondary) ? item.muscles_secondary.map(muscle => plainText(muscle?.name)).filter(Boolean).slice(0, 8) : [],
        equipment: Array.isArray(item?.equipment) ? item.equipment.map(piece => plainText(piece?.name)).filter(Boolean).slice(0, 8) : [],
        imageUrl: typeof image?.thumbnails?.medium === 'string' ? image.thumbnails.medium : typeof image?.image === 'string' ? image.image : undefined,
        videoUrl: typeof video?.video === 'string' ? video.video : undefined,
        license: plainText(item?.license?.short_name || item?.license?.name || ''),
        licenseUrl: typeof item?.license?.url === 'string' ? item.license.url : undefined,
        author: plainText(item?.license_author || translation?.license_author || ''),
        source: 'wger',
      };
    }).filter(item => Number.isFinite(item.id) && item.name).slice(0, 20);

    const payload = { source: 'wger', count: Number(data?.count) || exercises.length, exercises };
    if (fitnessExerciseCache.size > 120) fitnessExerciseCache.clear();
    fitnessExerciseCache.set(cacheKey, { createdAt: Date.now(), payload });
    return res.json(payload);
  } catch (error) {
    console.error('Pookalories exercise search failed:', error?.message || error);
    const status = Number(error?.status) === 429 ? 503 : 502;
    return res.status(status).json({ error: 'Die externe Übungsdatenbank ist gerade nicht erreichbar. Die lokale MET-Datenbank für Kalorienschätzungen bleibt verfügbar.' });
  }
});

const mealEstimateSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    components: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          portionDescription: { type: 'string' },
          kcalPer100g: { type: 'number' },
          proteinPer100g: { type: 'number' },
          carbsPer100g: { type: 'number' },
          fatPer100g: { type: 'number' },
          confidencePercent: { type: 'integer' },
        },
        required: ['name', 'grams', 'portionDescription', 'kcalPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g', 'confidencePercent'],
      },
    },
    unmatched: { type: 'array', items: { type: 'string' } },
    resolvedUnmatched: { type: 'array', items: { type: 'string' } },
    renamedDetected: { type: 'array', items: {
      type: 'object', additionalProperties: false,
      properties: { detectedName: { type: 'string' }, name: { type: 'string' } },
      required: ['detectedName', 'name'],
    } },
  },
  required: ['components', 'unmatched', 'resolvedUnmatched', 'renamedDetected'],
};

function getMessageText(completion) {
  return completion.choices?.[0]?.message?.content || '';
}


app.post('/api/ai/meal-photo-estimate', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  if (!aiClient?.apiKey) {
    return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  }

  const image = req.body?.image && typeof req.body.image === 'object' ? req.body.image : {};
  const mimeType = ['image/jpeg', 'image/png', 'image/webp'].includes(String(image.mimeType)) ? String(image.mimeType) : '';
  const encoded = typeof image.data === 'string' ? image.data : '';
  if (!mimeType || !encoded || encoded.length > 3_600_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return res.status(400).json({ error: 'Das Foto fehlt oder hat ein nicht unterstütztes Format. Bitte wähle JPG, PNG oder WebP.' });
  }
  const imageBytes = Buffer.from(encoded, 'base64');
  if (!imageBytes.length || imageBytes.length > 2_500_000) {
    return res.status(413).json({ error: 'Das Foto ist zu groß. Bitte wähle ein kleineres Bild.' });
  }
  const context = typeof req.body?.context === 'string' ? req.body.context.trim().slice(0, 500) : '';
  const prompt = [
    'Du bist Pookie, die vorsichtige Lebensmittel- und Portionsanalyse für Pookalories. Antworte ausschließlich als JSON gemäß dem vorgegebenen Schema.',
    'Untersuche das Foto und erkenne die tatsächlich sichtbaren Lebensmittel, Zutaten und Getränke. Berücksichtige erkennbare Teller, Schüsseln, Gläser und typische Portionsgrößen, aber leite keine exakten Gewichte aus Pixeln ab.',
    'Wenn ein zusammengesetztes Gericht eindeutig als Ganzes erkennbar ist, erfasse es als Ganzes ODER als getrennte Bestandteile, niemals beides. Keine doppelten Zutaten und keine Lebensmittel hinzufügen, die nicht sichtbar oder durch den optionalen Kontext eindeutig genannt sind.',
    'Schätze Gramm pro sichtbarer Portion und plausible durchschnittliche Nährwerte pro 100 g (kcal, Protein, Kohlenhydrate, Fett). Werte sind Näherungen und keine Produktetikett-Daten. Keine Scheingenauigkeit.',
    'confidencePercent ist eine vorsichtige Schätzzahl von 35 bis 78. Bei verdeckten Zutaten, Getränken oder unklaren Mengen soll die Sicherheit niedrig sein.',
    'Wenn ein Lebensmittel nicht sicher erkannt werden kann, trage es als unmatched ein und erfinde keine Details. Maximal 15 Bestandteile. Gib resolvedUnmatched als leeres Array zurück, wenn keine Begriffe aus dem Kontext aufgelöst wurden.',
    'Der Nutzer muss die erkannten Lebensmittel und Mengen vor dem Speichern prüfen können. Die Werte sind keine medizinische oder ernährungswissenschaftliche Messung.',
    context ? 'Zusätzlicher Nutzerkontext: ' + context : 'Es wurde kein zusätzlicher Nutzerkontext angegeben.',
  ].join(' ');

  try {
    const upstream = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(personalAiModel) + ':generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiClient.apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: encoded } }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: toGeminiResponseSchema(mealEstimateSchema),
            thinkingConfig: { thinkingLevel: 'LOW' },
            maxOutputTokens: 2600,
          },
        }),
        signal: AbortSignal.timeout(40000),
      },
    );
    const providerData = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const error = new Error(providerData?.error?.message || 'Gemini konnte das Foto nicht analysieren.');
      error.status = upstream.status;
      throw error;
    }
    const raw = (providerData?.candidates?.[0]?.content?.parts || [])
      .map(part => typeof part.text === 'string' ? part.text : '')
      .join('').trim();
    if (!raw) return res.status(502).json({ error: 'Die KI hat keine verwertbare Fotoanalyse geliefert.' });
    const parsed = JSON.parse(raw);
    const components = Array.isArray(parsed.components) ? parsed.components.slice(0, 15).filter(item =>
      item && typeof item.name === 'string' && item.name.trim().length > 0 &&
      Number.isFinite(item.grams) && item.grams > 0 && item.grams <= 3000 &&
      ['kcalPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 1000)
    ).map(item => ({
      ...item,
      name: item.name.trim().slice(0, 100),
      portionDescription: String(item.portionDescription || 'KI-geschätzte Portion').slice(0, 160),
      confidencePercent: Math.max(35, Math.min(78, Math.round(Number(item.confidencePercent) || 55))),
    })) : [];
    const unmatched = Array.isArray(parsed.unmatched) ? parsed.unmatched.slice(0, 15).map(item => String(item).trim().slice(0, 100)).filter(Boolean) : [];
    const resolvedUnmatched = Array.isArray(parsed.resolvedUnmatched) ? parsed.resolvedUnmatched.slice(0, 30).map(item => String(item).trim().slice(0, 100)).filter(Boolean) : [];
    return res.json({ components, unmatched, resolvedUnmatched, renamedDetected: [] });
  } catch (error) {
    console.error('Pookalories photo meal estimate failed:', error?.message || error);
    const failure = getAiFailure(error, 'Die KI-Fotoanalyse ist fehlgeschlagen. Bitte versuche es mit einem anderen Foto erneut.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

app.post('/api/ai/meal-estimate', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  const requestModel = personalAiModel;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 1000) {
    return res.status(400).json({ error: 'Die Mahlzeit muss zwischen 1 und 1.000 Zeichen lang sein.' });
  }
  if (!aiClient) {
    return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  }
  const localUnmatched = Array.isArray(req.body?.unmatched)
    ? [...new Set(req.body.unmatched.slice(0, 30).map(item => String(item).trim().slice(0, 80)).filter(Boolean))]
    : [];
  const detected = Array.isArray(req.body?.detected) ? req.body.detected.slice(0, 20).map(item => ({
    name: String(item?.name || '').slice(0, 100),
    grams: Math.max(0, Math.min(3000, Number(item?.grams) || 0)),
  })).filter(item => item.name) : [];

  try {
    const completion = await aiClient.chat.completions.create({
      model: requestModel,
      messages: [
        {
          role: 'system',
          content: [
            'Du bist die präzise Lebensmittel- und Portionsanalyse für die Ernährungs-App Pookalories. Antworte ausschließlich als JSON gemäß dem vorgegebenen JSON-Schema.',
            'Analysiere den gesamten deutschen Freitext und finde ALLE tatsächlich gegessenen Lebensmittel und Zutaten, einschließlich Zutaten in zusammengesetzten Gerichten, Belägen, Soßen, Beilagen und Getränken.',
            'Prüfe den gesamten Satz im Zusammenhang und kontrolliere ausdrücklich auch die lokalen Treffer. Die lokale Erkennung ist eine erste Näherung und kann Produktnamen aufteilen oder falsch zuordnen.',
            'Füge lokal erkannte Lebensmittel NICHT erneut als zusätzliche Komponente hinzu und ändere ihre Mengen nicht. Wenn ein lokaler Treffer aber eindeutig nur ein Teil eines Markennamens oder Produktnamens ist, gib in renamedDetected den exakten lokalen detectedName und den vollständigen, kontextuell korrekten Produktnamen zurück. Beispiel: lokaler Treffer „Energy Drink“, Text „Kong Strong Energy Drink“ → benenne exakt „Energy Drink“ in „Kong Strong Energy Drink“ um. Erfinde keine Marke und benenne nur bei eindeutiger Übereinstimmung um.',
            'Finde zusätzlich alle tatsächlich gegessenen, noch nicht erkannten Lebensmittel. Achte besonders auf zusammengesetzte Gerichte: Wenn ein Gericht wie Döner, Burger, Pizza, Sandwich oder Wrap genannt wird und seine Füllungen/Zutaten bereits einzeln erkannt wurden, zähle nicht zusätzlich das komplette Gericht. Wenn das komplette Gericht noch nicht erkannt wurde, gib entweder das Gericht als Ganzes ODER seine einzelnen Bestandteile aus, niemals beides.',
            'Wenn eine Zubereitungsform wie Rührei, Omelett oder Porridge nur die Zubereitung einer bereits erkannten Zutat beschreibt, füge nicht zusätzlich eine zweite Portion desselben Grund-Lebensmittels hinzu.',
            'Ignoriere reine Zubereitungswörter, Adjektive, Mahlzeitenamen und Gewürze ohne relevante Menge. Erkenne umgangssprachliche Namen, Flexionen, Tippfehler, phonetische Schreibweisen und Markennamen, aber erfinde keine Marke. Interpretiere „hafer cusine“ beispielsweise als Hafer-Cuisine, sofern der Kontext eindeutig ist.',
            'Leite Mengen aus konkreten Angaben ab. Nutze realistische typische Portionsgrößen nur, wenn keine Menge genannt ist. Berücksichtige Wörter wie groß, klein, etwas, Schuss, Scheibe, Stück, Becher, Schüssel und Teller.',
            'Gib Nährwerte pro 100 g als plausible Durchschnittswerte an. Bei Flüssigkeiten rechne ml näherungsweise in g um. Werte sind Schätzungen, keine Produktetikett-Daten.',
            'Die lokalen unbekannten Wörter stehen separat im Feld localUnmatched. Prüfe jedes davon. Wenn du es als Tippfehler, Flexion oder Schreibvariante einer von dir erkannten Zutat identifizierst, gib den ursprünglichen Wortlaut exakt in resolvedUnmatched zurück. Wenn es eine weitere erkennbare Zutat ist, ergänze sie in components und markiere den ursprünglichen Begriff ebenfalls als resolvedUnmatched. Wenn es nicht sicher identifizierbar ist, gib es in unmatched zurück. Lass niemals eine erkennbare Zutat stillschweigend weg.',
            'Keine doppelten Zutaten. Keine Lebensmittel hinzufügen, die nicht ausdrücklich oder eindeutig im Text enthalten sind. Maximal 15 zusätzliche Bestandteile.',
            'Gib renamedDetected als leeres Array zurück, wenn keine lokalen Treffer eindeutig umbenannt werden müssen. confidencePercent ist eine vorsichtige Schätzzahl von 35 bis 78; bei generischen Gerichten oder unklarer Menge niedriger. Keine Scheingenauigkeit.',
          ].join(' '),
        },
        { role: 'user', content: JSON.stringify({ mealText: text, alreadyDetected: detected, localUnmatched }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'meal_estimate', strict: true, schema: mealEstimateSchema } },
      reasoning_effort: 'low', thinking_level: 'LOW',
      max_completion_tokens: 2200,
    });
    const raw = getMessageText(completion);
    if (!raw) return res.status(502).json({ error: 'Die KI hat keine verwertbare Analyse geliefert.' });
    const parsed = JSON.parse(raw);
    const components = Array.isArray(parsed.components) ? parsed.components.slice(0, 15).filter(item =>
      item && typeof item.name === 'string' && Number.isFinite(item.grams) && item.grams > 0 && item.grams <= 3000 &&
      ['kcalPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 1000)
    ) : [];
    const unmatched = Array.isArray(parsed.unmatched) ? parsed.unmatched.slice(0, 15).map(item => String(item).slice(0, 100)) : [];
    const resolvedUnmatched = Array.isArray(parsed.resolvedUnmatched) ? parsed.resolvedUnmatched.slice(0, 30).map(item => String(item).slice(0, 100)) : [];
    const renamedDetected = Array.isArray(parsed.renamedDetected) ? parsed.renamedDetected.slice(0, 20).flatMap(item => {
      const detectedName = String(item?.detectedName || '').trim().slice(0, 100);
      const name = String(item?.name || '').trim().slice(0, 100);
      return detectedName && name ? [{ detectedName, name }] : [];
    }) : [];
    return res.json({ components, unmatched, resolvedUnmatched, renamedDetected });
  } catch (error) {
    console.error('Pookalories meal estimate failed:', error?.message || error);
    const failure = getAiFailure(error, 'Die KI-Erkennung ist fehlgeschlagen. Die lokale Erkennung bleibt verfügbar.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

const recipeIdeasSchema = {
  type: 'object', additionalProperties: false,
  properties: { recipes: { type: 'array', minItems: 7, maxItems: 7, items: {
    type: 'object', additionalProperties: false,
    properties: {
      meal: { type: 'string', enum: ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'] },
      title: { type: 'string' }, description: { type: 'string' }, prepMinutes: { type: 'integer' },
      kcal: { type: 'number' }, proteinG: { type: 'number' }, carbsG: { type: 'number' }, fatG: { type: 'number' },
      ingredients: { type: 'array', items: { type: 'string' } }, steps: { type: 'array', items: { type: 'string' } }, flexibleTip: { type: 'string' },
      isVegan: { type: 'boolean' },
    }, required: ['meal', 'title', 'description', 'prepMinutes', 'kcal', 'proteinG', 'carbsG', 'fatG', 'ingredients', 'steps', 'flexibleTip', 'isVegan'],
  } } }, required: ['recipes'],
};

app.post('/api/ai/recipe-ideas', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  const requestModel = personalAiModel;
  if (!aiClient) return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  const calorieGoal = Number.isFinite(Number(req.body?.calorieGoal)) ? Math.max(1000, Math.min(6000, Number(req.body.calorieGoal))) : 2000;
  const proteinGoalG = Number.isFinite(Number(req.body?.proteinGoalG)) ? Math.max(0, Math.min(400, Number(req.body.proteinGoalG))) : 100;
  const preferences = Array.isArray(req.body?.preferences) ? req.body.preferences.slice(0, 12).map(item => String(item).slice(0, 60)) : [];
  const veganOnly = req.body?.veganOnly === true;
  try {
    const completion = await aiClient.chat.completions.create({
      model: requestModel,
      messages: [
        { role: 'system', content: [
          'Du bist Pookie, Rezeptassistent in Pookalories. Erstelle genau sieben unkomplizierte, unterschiedliche Rezepte: zwei Frühstücksideen, zwei Mittagessen, zwei Abendessen und einen Snack.',
          'Antworte auf Deutsch und ausschließlich im JSON-Schema. Nutze Zutaten aus normalen Supermärkten, für eine Person, 3 bis 6 Zutaten und 2 bis 4 kurze Zubereitungsschritte pro Rezept.',
          'Gib grobe Nährwerte pro Portion an. Beachte Kalorien- und Proteinziel als Orientierung; keine Crash-Diäten oder medizinischen Versprechen.',
          'Halte die Antwort kompakt. Liefere genau sieben eigenständige Vorschläge mit der Verteilung 2 Frühstück, 2 Mittagessen, 2 Abendessen und 1 Snack. Gib in flexibleTip einen einfachen Austausch an.',
          veganOnly ? 'Alle Rezepte müssen strikt vegan sein: keine tierischen Zutaten, auch keine Milch, Eier, Honig, Butter, Käse oder tierischen Brühen.' : 'Kennzeichne jedes Rezept ehrlich mit isVegan true oder false. Wenn möglich, mische vegane und nicht-vegane Ideen.',
        ].join(' ') },
        { role: 'user', content: JSON.stringify({ calorieGoal, proteinGoalG, savedFavoriteFoods: preferences, servings: 1, veganOnly }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'recipe_ideas', strict: true, schema: recipeIdeasSchema } },
      reasoning_effort: 'low', thinking_level: 'MINIMAL', temperature: 0.35, max_completion_tokens: 8192, timeout_ms: 60_000,
    });
    const raw = getMessageText(completion);
    if (!raw) return res.status(502).json({ error: 'Pookie hat keine Rezeptideen zurückgegeben.' });
    const parsed = JSON.parse(raw);
    const distribution = [['Frühstück', 2], ['Mittagessen', 2], ['Abendessen', 2], ['Snack', 1]];
    const normalized = (Array.isArray(parsed.recipes) ? parsed.recipes : []).map(item => ({
      meal: String(item?.meal || '').trim(), title: String(item?.title || '').trim(),
      description: String(item?.description || '').trim(), prepMinutes: Math.round(Number(item?.prepMinutes)),
      kcal: Number(item?.kcal), proteinG: Number(item?.proteinG), carbsG: Number(item?.carbsG), fatG: Number(item?.fatG),
      ingredients: Array.isArray(item?.ingredients) ? item.ingredients.map(value => String(value || '').trim()).filter(Boolean) : [],
      steps: Array.isArray(item?.steps) ? item.steps.map(value => String(value || '').trim()).filter(Boolean) : [],
      flexibleTip: String(item?.flexibleTip || '').trim(), isVegan: item?.isVegan,
    })).filter(item =>
      distribution.some(([meal]) => meal === item.meal) && item.title.length > 0 && item.title.length <= 100 &&
      item.description.length > 0 && item.description.length <= 260 && item.flexibleTip.length > 0 && item.flexibleTip.length <= 260 &&
      Number.isFinite(item.prepMinutes) && item.prepMinutes >= 1 && item.prepMinutes <= 240 &&
      ['kcal', 'proteinG', 'carbsG', 'fatG'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 3000) &&
      item.ingredients.length >= 2 && item.ingredients.length <= 15 && item.ingredients.every(value => value.length <= 160) &&
      item.steps.length >= 2 && item.steps.length <= 7 && item.steps.every(value => value.length > 0 && value.length <= 300) &&
      typeof item.isVegan === 'boolean' && (!veganOnly || item.isVegan)
    );
    const recipes = distribution.flatMap(([meal, count]) => normalized.filter(item => item.meal === meal).slice(0, count));
    if (recipes.length !== 7 || distribution.some(([meal, count]) => recipes.filter(item => item.meal === meal).length !== count)) {
      console.warn('Pookalories recipe response incomplete:', { returned: Array.isArray(parsed.recipes) ? parsed.recipes.length : 0, valid: normalized.length, veganOnly });
      return res.status(502).json({ error: 'Die Rezeptantwort war unvollständig. Bitte erneut versuchen.' });
    }
    return res.json({ recipes });
  } catch (error) {
    console.error('Pookalories recipe ideas failed:', error?.message || error);
    const failure = getAiFailure(error, 'Rezeptideen konnten gerade nicht erstellt werden. Bitte später erneut versuchen.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

const trainingPlanSchema = {
  type: 'object', additionalProperties: false,
  properties: { sessions: { type: 'array', items: {
    type: 'object', additionalProperties: false,
    properties: {
      title: { type: 'string' }, focus: { type: 'string' }, durationMinutes: { type: 'integer' },
      exercises: { type: 'array', items: {
        type: 'object', additionalProperties: false,
        properties: { activityId: { type: 'string' }, name: { type: 'string' }, sets: { type: 'integer' }, reps: { type: 'string' }, restSeconds: { type: 'integer' } },
        required: ['activityId', 'name', 'sets', 'reps', 'restSeconds'],
      } },
    }, required: ['title', 'focus', 'durationMinutes', 'exercises'],
  } } }, required: ['sessions'],
};

app.post('/api/ai/training-plan', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  if (!aiClient) return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  const raw = req.body?.preferences && typeof req.body.preferences === 'object' ? req.body.preferences : {};
  const preferences = {
    goal: ['fitness', 'muscle', 'strength', 'endurance'].includes(raw.goal) ? raw.goal : 'fitness',
    experience: ['beginner', 'intermediate', 'advanced'].includes(raw.experience) ? raw.experience : 'beginner',
    daysPerWeek: Math.max(2, Math.min(6, Number(raw.daysPerWeek) || 3)),
    sessionMinutes: Math.max(20, Math.min(90, Number(raw.sessionMinutes) || 45)),
    equipment: ['bodyweight', 'dumbbells', 'gym'].includes(raw.equipment) ? raw.equipment : 'bodyweight',
    bodyWeightKg: Math.max(30, Math.min(250, Number(raw.bodyWeightKg) || 75)),
  };
  const activities = Array.isArray(req.body?.activities) ? req.body.activities.slice(0, 30).map(item => ({
    id: String(item?.id || '').slice(0, 60), name: String(item?.name || '').slice(0, 80), category: String(item?.category || '').slice(0, 40), met: Math.max(1, Math.min(20, Number(item?.met) || 3)), description: String(item?.description || '').slice(0, 160),
  })).filter(item => item.id && item.name) : [];
  if (activities.length < 5) return res.status(400).json({ error: 'Die Aktivitätsdatenbank konnte nicht geladen werden.' });
  try {
    const completion = await aiClient.chat.completions.create({
      model: personalAiModel,
      messages: [
        { role: 'system', content: [
          'Du bist ein vorsichtiger, alltagstauglicher Fitnessplaner in Pookalories.',
          'Erstelle einen ausgewogenen Wochenplan mit genau der gewünschten Anzahl von Einheiten und sinnvoller Erholung.',
          'Nutze ausschließlich activityId-Werte aus dem mitgegebenen Katalog. Keine Diagnosen, Reha-Anweisungen oder extremen Belastungen.',
          'Für Anfänger: einfache, kontrollierbare Einheiten und moderate Sätze/Wiederholungen. Nenne Übungen, Sätze, Wiederholungen und Pausen.',
          'Antworte kompakt und ausschließlich im JSON-Schema.',
        ].join(' ') },
        { role: 'user', content: JSON.stringify({ preferences, activityCatalogue: activities }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'training_plan', strict: true, schema: trainingPlanSchema } },
      reasoning_effort: 'low', thinking_level: 'LOW', temperature: 0.45, max_completion_tokens: 2200,
    });
    const rawText = getMessageText(completion);
    if (!rawText) return res.status(502).json({ error: 'Die KI hat keinen Trainingsplan zurückgegeben.' });
    const parsed = JSON.parse(rawText);
    const allowed = new Set(activities.map(item => item.id));
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions.slice(0, preferences.daysPerWeek).map(session => ({
      title: String(session?.title || 'Training').slice(0, 80), focus: String(session?.focus || 'Ganzkörper').slice(0, 140),
      durationMinutes: Math.max(15, Math.min(120, Number(session?.durationMinutes) || preferences.sessionMinutes)),
      exercises: (Array.isArray(session?.exercises) ? session.exercises : []).slice(0, 8).map(exercise => ({
        activityId: allowed.has(String(exercise?.activityId)) ? String(exercise.activityId) : activities[0].id,
        name: String(exercise?.name || '').slice(0, 80), sets: Math.max(1, Math.min(6, Number(exercise?.sets) || 3)),
        reps: String(exercise?.reps || '8–12').slice(0, 30), restSeconds: Math.max(20, Math.min(180, Number(exercise?.restSeconds) || 60)),
      })).filter(exercise => exercise.name),
    })).filter(session => session.exercises.length >= 2) : [];
    if (sessions.length < 2) return res.status(502).json({ error: 'Der Trainingsplan war unvollständig. Bitte erneut versuchen.' });
    return res.json({ sessions });
  } catch (error) {
    console.error('Pookalories training plan failed:', error?.message || error);
    const failure = getAiFailure(error, 'Der Trainingsplan konnte gerade nicht erstellt werden. Bitte später erneut versuchen.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

app.post('/api/ai/chat', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  const requestModel = personalAiModel;
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) {
    return res.status(400).json({ error: 'Die Nachricht muss zwischen 1 und 2.000 Zeichen lang sein.' });
  }
  if (!aiClient) {
    return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  }

  const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8).flatMap((item) => {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return [];
    const content = item.content.trim().slice(0, 900);
    return content ? [{ role: item.role, content }] : [];
  }) : [];
  const safeNumber = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100_000, Number(value))) : 0;
  const nutritionContext = [
    `Kalorienziel: ${safeNumber(context.calorieGoal)} kcal`,
    `Heute gegessen: ${safeNumber(context.eatenKcal)} kcal`,
    `Protein: ${safeNumber(context.proteinG)} g`,
    `Kohlenhydrate: ${safeNumber(context.carbsG)} g`,
    `Fett: ${safeNumber(context.fatG)} g`,
  ].join('\n');

  try {
    const completion = await aiClient.chat.completions.create({
      model: requestModel,
      messages: [
        {
          role: 'system',
          content: [
            'Du bist Pookie, der freundliche Ernährungsassistent in Pookalories.',
            'Antworte auf Deutsch, praktisch, respektvoll und ohne Beschämung.',
            'Nutze bereitgestellte Trackingwerte nur als Kontext und weise auf unvollständige Daten hin.',
            'Stelle keine Diagnosen und gib keine medizinischen Behandlungsanweisungen.',
            'Gib keine gefährlichen Crash-Diäten, extremen Kalorienziele oder Empfehlungen zu Essstörungen.',
            'Erkläre, dass Kalorien- und Makroschätzungen Näherungswerte sein können.',
            'Bei medizinischen Beschwerden, Schwangerschaft, Essstörungen oder besonderen Ernährungsbedürfnissen verweise auf qualifizierte Fachpersonen.',
          ].join(' '),
        },
        { role: 'user', content: `Aktueller Tracking-Kontext:\n${nutritionContext}\n\nBitte berücksichtige diesen Kontext in deinen Antworten.` },
        ...history,
        { role: 'user', content: message },
      ],
      max_completion_tokens: Number(process.env.AI_CHAT_MAX_OUTPUT_TOKENS || 1400),
    });
    return res.json({ reply: getMessageText(completion) || 'Ich konnte gerade keine Antwort formulieren. Versuch es bitte noch einmal.' });
  } catch (error) {
    console.error('Pookie AI request failed:', error?.message || error);
    const failure = getAiFailure(error, 'Die KI-Anfrage ist fehlgeschlagen. Bitte versuche es später erneut.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

// Im Produktionsbetrieb liefert derselbe Dienst das gebaute React-Frontend und die API aus.
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.sendFile(path.join(distPath, 'index.html'), (error) => { if (error) next(error); });
  }
  return next();
});

app.post('/api/ai/chat-stream', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) return res.status(400).json({ error: 'Die Nachricht muss zwischen 1 und 2.000 Zeichen lang sein.' });
  if (!aiClient?.apiKey) return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-4).flatMap(item => {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return [];
    const content = item.content.trim().slice(0, 900);
    return content ? [{ role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: content }] }] : [];
  }) : [];
  const safeNumber = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100_000, Number(value))) : 0;
  const nutritionContext = `Kalorienziel ${safeNumber(context.calorieGoal)} kcal; heute gegessen ${safeNumber(context.eatenKcal)} kcal; Protein ${safeNumber(context.proteinG)} g; Kohlenhydrate ${safeNumber(context.carbsG)} g; Fett ${safeNumber(context.fatG)} g.`;
  const contents = [...history, { role: 'user', parts: [{ text: `Tracking-Kontext: ${nutritionContext}\n\nFrage: ${message}` }] }];
  try {
    const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(personalAiModel)}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiClient.apiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: 'Du bist Pookie, ein freundlicher Ernährungs- und Fitnessassistent. Antworte auf Deutsch, praktisch, respektvoll und kompakt. Nutze Trackingwerte als Kontext, keine Diagnosen und keine Crash-Diäten. Kennzeichne Schätzungen.' }] }, contents, generationConfig: { maxOutputTokens: 900, temperature: 0.6, thinkingConfig: { thinkingLevel: 'LOW' } } }),
      signal: AbortSignal.timeout(25000),
    });
    if (!upstream.ok) {
      const data = await upstream.json().catch(() => ({}));
      const error = new Error(data?.error?.message || `Gemini request failed with HTTP ${upstream.status}`);
      error.status = upstream.status;
      throw error;
    }
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const decoder = new TextDecoder();
    let buffer = '';
    const forwardLine = line => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const rawData = trimmed.slice(5).trim();
      if (!rawData || rawData === '[DONE]') return;
      try {
        const payload = JSON.parse(rawData);
        const delta = (payload?.candidates?.[0]?.content?.parts || []).map(part => typeof part.text === 'string' ? part.text : '').join('');
        if (delta && !res.destroyed) res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
      } catch { /* Skip malformed provider frames; keep the stream alive. */ }
    };
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        forwardLine(line);
      }
      if (res.destroyed) break;
    }
    if (buffer.trim()) forwardLine(buffer);
    if (!res.destroyed) { res.write('data: {"done":true}\n\n'); res.end(); }
  } catch (error) {
    if (!res.headersSent) {
      const failure = getAiFailure(error, 'Die KI-Anfrage ist fehlgeschlagen. Bitte versuche es später erneut.');
      return res.status(failure.status).json({ error: failure.message });
    }
    if (!res.destroyed) { res.write(`data: ${JSON.stringify({ error: 'Die Antwort wurde unterbrochen.' })}\n\n`); res.end(); }
  }
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Pookalories API läuft auf Port ${port} (Google Gemini pro Nutzer)`);
});
