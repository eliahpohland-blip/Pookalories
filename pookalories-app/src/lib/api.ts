const API_BASE_KEY = 'pookalories-api-base-url';
export function getApiBaseUrl(): string {
  const fallback = (import.meta.env.VITE_API_BASE_URL || 'https://pookalories-backend.onrender.com').trim().replace(/\/+$/, '');
  try {
    const saved = localStorage.getItem(API_BASE_KEY)?.trim();
    if (saved) {
      const normalized = saved.replace(/\/+$/, '');
      if (normalized.toLowerCase().endsWith('.supabase.co')) { localStorage.setItem(API_BASE_KEY, fallback); return fallback; }
      return normalized;
    }
  } catch { /* restricted storage */ }
  return fallback;
}
export function setApiBaseUrl(value: string): void {
  const normalized = value.trim().replace(/\/+$/, '');
  if (normalized) localStorage.setItem(API_BASE_KEY, normalized); else localStorage.removeItem(API_BASE_KEY);
}
export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  return base + (path.startsWith('/') ? path : '/' + path);
}

const AI_KEY_STORAGE = 'pookalories-personal-ai-key';
const AI_KEY_NOTICE = 'pookalories-ai-key-migration-notice';

function isGeminiApiKey(key: string): boolean {
  return /^AIza[A-Za-z0-9_-]{20,}$/.test(key) || (key.startsWith('AQ.') && key.length >= 20);
}

export function getAiApiKey(): string {
  try {
    const key = localStorage.getItem(AI_KEY_STORAGE) ?? '';
    if (key && !isGeminiApiKey(key)) {
      localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.setItem(AI_KEY_NOTICE, 'Ein alter OpenAI-Schlüssel wurde erkannt und entfernt. Pookalories verwendet Google Gemini. Bitte füge hier deinen Gemini-Key aus Google AI Studio ein.');
      return '';
    }
    return key;
  } catch { return ''; }
}

export function setAiApiKey(value: string): void {
  const key = value.trim();
  if (key && !isGeminiApiKey(key)) {
    throw new Error('Das ist kein Google-Gemini-API-Key. Bitte verwende einen Schlüssel aus Google AI Studio (beginnend mit AIza oder AQ.). OpenAI-Schlüssel werden nicht unterstützt.');
  }
  try {
    if (key) localStorage.setItem(AI_KEY_STORAGE, key);
    else localStorage.removeItem(AI_KEY_STORAGE);
    localStorage.removeItem(AI_KEY_NOTICE);
  } catch { throw new Error('Der API-Key konnte nicht lokal gespeichert werden.'); }
}

export function aiRequestHeaders(): Record<string, string> {
  const key = getAiApiKey();
  return key ? { 'x-pookalories-api-key': key } : {};
}
