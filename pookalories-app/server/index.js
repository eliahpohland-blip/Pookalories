import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
app.use(express.json({ limit: '20kb' }));

// Capacitor-WebView calls the separately hosted API. Only native app origins
// and explicitly configured web origins are allowed.
const allowedOrigins = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost', ...(process.env.CORS_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean)]);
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

// Groq bietet einen OpenAI-kompatiblen Chat-Completions-Endpunkt.
// Der API-Schlüssel bleibt ausschließlich auf dem Server.
const aiProvider = (process.env.AI_PROVIDER || (process.env.GROQ_API_KEY ? 'groq' : 'openai')).toLowerCase();
const aiApiKey = aiProvider === 'groq' ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY;
const aiModel = process.env.AI_MODEL || (aiProvider === 'groq' ? 'openai/gpt-oss-120b' : process.env.OPENAI_MODEL || 'gpt-4.1-mini');
const aiClient = aiApiKey
  ? new OpenAI({
      apiKey: aiApiKey,
      timeout: 30_000,
      maxRetries: 1,
      ...(aiProvider === 'groq' ? { baseURL: 'https://api.groq.com/openai/v1' } : {}),
    })
  : null;

const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: Number(process.env.AI_REQUESTS_PER_MINUTE || 8),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Gerade sind zu viele Anfragen eingegangen. Bitte versuche es gleich erneut.' },
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(aiClient), aiProvider: aiClient ? aiProvider : null, aiModel: aiClient ? aiModel : null });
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
  },
  required: ['components', 'unmatched', 'resolvedUnmatched'],
};

function getMessageText(completion) {
  return completion.choices?.[0]?.message?.content || '';
}

app.post('/api/ai/meal-estimate', aiLimiter, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 1000) {
    return res.status(400).json({ error: 'Die Mahlzeit muss zwischen 1 und 1.000 Zeichen lang sein.' });
  }
  if (!aiClient) {
    return res.status(503).json({ error: 'Die Online-KI ist noch nicht eingerichtet. Hinterlege GROQ_API_KEY auf dem Server.' });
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
      model: aiModel,
      messages: [
        {
          role: 'system',
          content: [
            'Du bist die präzise Lebensmittel- und Portionsanalyse für die Ernährungs-App Pookalories. Antworte ausschließlich als JSON gemäß dem vorgegebenen JSON-Schema.',
            'Analysiere den gesamten deutschen Freitext und finde ALLE tatsächlich gegessenen Lebensmittel und Zutaten, einschließlich Zutaten in zusammengesetzten Gerichten, Belägen, Soßen, Beilagen und Getränken.',
            'Die lokal bereits erkannten Lebensmittel sind im Input aufgeführt. Füge diese NICHT erneut hinzu und ändere ihre Mengen nicht. Finde nur zusätzliche, noch nicht erkannte Lebensmittel.',
            'Achte besonders auf zusammengesetzte Gerichte: Wenn ein Gericht wie Döner, Burger, Pizza, Sandwich oder Wrap genannt wird und seine Füllungen/Zutaten bereits einzeln erkannt wurden, zähle nicht zusätzlich das komplette Gericht. Wenn das komplette Gericht noch nicht erkannt wurde, gib entweder das Gericht als Ganzes ODER seine einzelnen Bestandteile aus, niemals beides.',
            'Wenn eine Zubereitungsform wie Rührei, Omelett oder Porridge nur die Zubereitung einer bereits erkannten Zutat beschreibt, füge nicht zusätzlich eine zweite Portion desselben Grund-Lebensmittels hinzu.',
            'Ignoriere reine Zubereitungswörter, Adjektive, Mahlzeitenamen und Gewürze ohne relevante Menge. Erkenne umgangssprachliche Namen, Flexionen, Tippfehler, phonetische Schreibweisen und Markennamen, aber erfinde keine Marke. Interpretiere „hafer cusine“ beispielsweise als Hafer-Cuisine, sofern der Kontext eindeutig ist.',
            'Leite Mengen aus konkreten Angaben ab. Nutze realistische typische Portionsgrößen nur, wenn keine Menge genannt ist. Berücksichtige Wörter wie groß, klein, etwas, Schuss, Scheibe, Stück, Becher, Schüssel und Teller.',
            'Gib Nährwerte pro 100 g als plausible Durchschnittswerte an. Bei Flüssigkeiten rechne ml näherungsweise in g um. Werte sind Schätzungen, keine Produktetikett-Daten.',
            'Die lokalen unbekannten Wörter stehen separat im Feld localUnmatched. Prüfe jedes davon. Wenn du es als Tippfehler, Flexion oder Schreibvariante einer von dir erkannten Zutat identifizierst, gib den ursprünglichen Wortlaut exakt in resolvedUnmatched zurück. Wenn es eine weitere erkennbare Zutat ist, ergänze sie in components und markiere den ursprünglichen Begriff ebenfalls als resolvedUnmatched. Wenn es nicht sicher identifizierbar ist, gib es in unmatched zurück. Lass niemals eine erkennbare Zutat stillschweigend weg.',
            'Keine doppelten Zutaten. Keine Lebensmittel hinzufügen, die nicht ausdrücklich oder eindeutig im Text enthalten sind. Maximal 15 zusätzliche Bestandteile.',
            'confidencePercent ist eine vorsichtige Schätzzahl von 35 bis 78; bei generischen Gerichten oder unklarer Menge niedriger. Keine Scheingenauigkeit.',
          ].join(' '),
        },
        { role: 'user', content: JSON.stringify({ mealText: text, alreadyDetected: detected, localUnmatched }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'meal_estimate', strict: true, schema: mealEstimateSchema } },
      reasoning_effort: 'low',
      max_completion_tokens: 1800,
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
    return res.json({ components, unmatched, resolvedUnmatched });
  } catch (error) {
    console.error('Pookalories meal estimate failed:', error?.message || error);
    return res.status(502).json({ error: 'Die KI-Erkennung ist fehlgeschlagen. Die lokale Erkennung bleibt verfügbar.' });
  }
});

const recipeIdeasSchema = {
  type: 'object', additionalProperties: false,
  properties: { recipes: { type: 'array', items: {
    type: 'object', additionalProperties: false,
    properties: {
      meal: { type: 'string', enum: ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'] },
      title: { type: 'string' }, description: { type: 'string' }, prepMinutes: { type: 'integer' },
      kcal: { type: 'number' }, proteinG: { type: 'number' }, carbsG: { type: 'number' }, fatG: { type: 'number' },
      ingredients: { type: 'array', items: { type: 'string' } }, steps: { type: 'array', items: { type: 'string' } }, flexibleTip: { type: 'string' },
    }, required: ['meal', 'title', 'description', 'prepMinutes', 'kcal', 'proteinG', 'carbsG', 'fatG', 'ingredients', 'steps', 'flexibleTip'],
  } } }, required: ['recipes'],
};

app.post('/api/ai/recipe-ideas', aiLimiter, async (req, res) => {
  if (!aiClient) return res.status(503).json({ error: 'Die Online-KI ist noch nicht eingerichtet. Hinterlege GROQ_API_KEY auf dem Server.' });
  const calorieGoal = Number.isFinite(Number(req.body?.calorieGoal)) ? Math.max(1000, Math.min(6000, Number(req.body.calorieGoal))) : 2000;
  const proteinGoalG = Number.isFinite(Number(req.body?.proteinGoalG)) ? Math.max(0, Math.min(400, Number(req.body.proteinGoalG))) : 100;
  const preferences = Array.isArray(req.body?.preferences) ? req.body.preferences.slice(0, 12).map(item => String(item).slice(0, 60)) : [];
  try {
    const completion = await aiClient.chat.completions.create({
      model: aiModel,
      messages: [
        { role: 'system', content: [
          'Du bist Pookie, ein kreativer, alltagstauglicher Rezeptassistent in einer Ernährungs-App. Erstelle genau vier unterschiedliche, realistische Rezeptideen: Frühstück, Mittagessen, Abendessen und Snack – je eine pro Kategorie.',
          'Antworte auf Deutsch und ausschließlich im vorgegebenen JSON-Schema. Die Rezepte sollen mit Zutaten aus normalen Supermärkten machbar sein, unkompliziert und abwechslungsreich. Keine exotischen Spezialzutaten voraussetzen.',
          'Nenne konkrete Zutaten mit sinnvollen Mengen für eine Person und 2 bis 5 kurze Zubereitungsschritte. Gib plausible grobe Nährwerte pro kompletter Portion an. Die Nährwerte sind Schätzungen.',
          'Beachte die genannten Ernährungsziele als Orientierung, aber mache keine extrem kalorienarmen oder restriktiven Vorschläge. Keine medizinischen Versprechen. Biete in flexibleTip mindestens eine einfache Austauschmöglichkeit an.',
          'Die vier Ideen sollen sich deutlich unterscheiden. Frühstück soll frühstückstauglich sein, Snack klein und Mittag-/Abendessen eine richtige Mahlzeit. Zubereitungszeit realistisch angeben.',
        ].join(' ') },
        { role: 'user', content: JSON.stringify({ calorieGoal, proteinGoalG, savedFavoriteFoods: preferences, servings: 1 }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'recipe_ideas', strict: true, schema: recipeIdeasSchema } },
      reasoning_effort: 'low', max_completion_tokens: 3000,
    });
    const raw = getMessageText(completion);
    if (!raw) return res.status(502).json({ error: 'Pookie hat keine Rezeptideen zurückgegeben.' });
    const parsed = JSON.parse(raw);
    const meals = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'];
    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, 4).filter(item =>
      meals.includes(item.meal) && typeof item.title === 'string' && item.title.length <= 100 && typeof item.description === 'string' && item.description.length <= 260 && typeof item.flexibleTip === 'string' && item.flexibleTip.length <= 260 &&
      Number.isFinite(item.prepMinutes) && item.prepMinutes >= 1 && item.prepMinutes <= 240 &&
      ['kcal', 'proteinG', 'carbsG', 'fatG'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 3000) &&
      Array.isArray(item.ingredients) && item.ingredients.length >= 2 && item.ingredients.length <= 15 && item.ingredients.every(value => typeof value === 'string' && value.length <= 160) &&
      Array.isArray(item.steps) && item.steps.length >= 2 && item.steps.length <= 7 && item.steps.every(value => typeof value === 'string' && value.length <= 300)
    ) : [];
    if (recipes.length !== 4 || new Set(recipes.map(item => item.meal)).size !== 4) return res.status(502).json({ error: 'Die Rezeptantwort war unvollständig. Bitte erneut versuchen.' });
    return res.json({ recipes });
  } catch (error) {
    console.error('Pookalories recipe ideas failed:', error?.message || error);
    return res.status(502).json({ error: 'Rezeptideen konnten gerade nicht erstellt werden. Bitte später erneut versuchen.' });
  }
});

app.post('/api/ai/chat', aiLimiter, async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) {
    return res.status(400).json({ error: 'Die Nachricht muss zwischen 1 und 2.000 Zeichen lang sein.' });
  }
  if (!aiClient) {
    return res.status(503).json({ error: 'Pookie AI ist noch nicht konfiguriert. Hinterlege GROQ_API_KEY auf dem Server.' });
  }

  const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8).flatMap((item) => {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return [];
    const content = item.content.trim().slice(0, 2000);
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
      model: aiModel,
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
      max_completion_tokens: Number(process.env.AI_CHAT_MAX_OUTPUT_TOKENS || 4096),
    });
    return res.json({ reply: getMessageText(completion) || 'Ich konnte gerade keine Antwort formulieren. Versuch es bitte noch einmal.' });
  } catch (error) {
    console.error('Pookie AI request failed:', error?.message || error);
    return res.status(502).json({ error: 'Die KI-Anfrage ist fehlgeschlagen. Prüfe API-Schlüssel, Modellzugriff und Anbieterlimits.' });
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

app.listen(port, '0.0.0.0', () => {
  console.log(`Pookalories API läuft auf Port ${port} (${aiClient ? `${aiProvider}/${aiModel}` : 'KI nicht konfiguriert'})`);
});
