import type { FoodProduct } from '../types';
import { apiUrl } from './api';

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_de?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
};
type OffSearchResponse = { products?: OffProduct[]; stale?: boolean; error?: string };
type OffBarcodeResponse = { status?: number; product?: OffProduct; stale?: boolean; error?: string };
type StoredCache<T> = { savedAt: number; expiresAt: number; staleUntil: number; value: T };

const searchCache = new Map<string, { expiresAt: number; foods: FoodProduct[] }>();
const barcodeCache = new Map<string, { expiresAt: number; food: FoodProduct }>();
const pending = new Map<string, Promise<unknown>>();
const SEARCH_CACHE_MS = 12 * 60 * 60 * 1000;
const SEARCH_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const BARCODE_CACHE_MS = 30 * 24 * 60 * 60 * 1000;
const SEARCH_STORAGE_PREFIX = 'pookalories-off-search-v2:';
const BARCODE_STORAGE_PREFIX = 'pookalories-off-barcode-v2:';

function numberOrZero(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function fromOff(product: OffProduct): FoodProduct | null {
  const n = product.nutriments ?? {};
  let energy = n['energy-kcal_100g'] != null ? numberOrZero(n['energy-kcal_100g']) : null;
  if (energy == null && n['energy_100g'] != null) energy = numberOrZero(n['energy_100g']) / 4.184;
  const name = product.product_name_de || product.product_name;
  if (!name || energy == null || !Number.isFinite(energy)) return null;
  const nutrientCount = ['proteins_100g', 'carbohydrates_100g', 'fat_100g'].filter(k => n[k] != null).length;
  return {
    source: 'open-food-facts',
    sourceId: product.code,
    barcode: product.code,
    name,
    brand: product.brands,
    kcalPer100g: Math.max(0, energy),
    proteinPer100g: numberOrZero(n.proteins_100g),
    carbsPer100g: numberOrZero(n.carbohydrates_100g),
    fatPer100g: numberOrZero(n.fat_100g),
    fiberPer100g: numberOrZero(n.fiber_100g),
    dataQuality: nutrientCount === 3 ? 'high' : nutrientCount > 0 ? 'medium' : 'low',
    updatedAt: new Date().toISOString(),
  };
}

function readStoredCache<T>(key: string): StoredCache<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCache<T>;
    if (!parsed || typeof parsed.savedAt !== 'number' || typeof parsed.expiresAt !== 'number' || typeof parsed.staleUntil !== 'number') return null;
    if (parsed.staleUntil <= Date.now()) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredCache<T>(key: string, value: T, freshMs: number, staleMs: number): void {
  try {
    const now = Date.now();
    localStorage.setItem(key, JSON.stringify({
      savedAt: now,
      expiresAt: now + freshMs,
      staleUntil: now + staleMs,
      value,
    } satisfies StoredCache<T>));

    const keys: Array<{ key: string; savedAt: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const existingKey = localStorage.key(i);
      if (!existingKey?.startsWith(SEARCH_STORAGE_PREFIX)) continue;
      try {
        const existing = JSON.parse(localStorage.getItem(existingKey) || 'null') as StoredCache<unknown> | null;
        keys.push({ key: existingKey, savedAt: existing?.savedAt ?? 0 });
      } catch { keys.push({ key: existingKey, savedAt: 0 }); }
    }
    if (keys.length > 50) {
      keys.sort((a, b) => a.savedAt - b.savedAt);
      keys.slice(0, keys.length - 50).forEach(item => localStorage.removeItem(item.key));
    }
  } catch {
    // Search still works when local storage is full or disabled.
  }
}

async function requestOff<T>(path: string, key: string): Promise<T> {
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;
  const request = (async () => {
    const response = await fetch(apiUrl(path), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(90_000),
    });
    const data = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) {
      if (response.status === 429 || response.status === 503 || response.status === 504) {
        throw new Error(data.error || 'Open Food Facts ist gerade ausgelastet. Bitte versuche es in einem Moment erneut.');
      }
      throw new Error(data.error || 'Die Open-Food-Facts-Abfrage ist fehlgeschlagen.');
    }
    return data;
  })();
  pending.set(key, request);
  try { return await request; }
  finally { pending.delete(key); }
}

async function fetchSearch(normalized: string): Promise<FoodProduct[]> {
  const params = new URLSearchParams({ q: normalized });
  const data = await requestOff<OffSearchResponse>(
    '/api/foods/search?' + params.toString(),
    'search:' + normalized,
  );
  const foods = (data.products ?? []).map(fromOff).filter((x): x is FoodProduct => x !== null);
  const now = Date.now();
  searchCache.set(normalized, { expiresAt: now + SEARCH_CACHE_MS, foods });
  writeStoredCache(SEARCH_STORAGE_PREFIX + encodeURIComponent(normalized), foods, SEARCH_CACHE_MS, SEARCH_STALE_MS);
  if (searchCache.size > 120) {
    const first = searchCache.keys().next().value;
    if (first) searchCache.delete(first);
  }
  return foods;
}

export async function searchOpenFoodFacts(query: string): Promise<FoodProduct[]> {
  const normalized = query.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de-DE');
  if (normalized.length < 2) return [];
  const now = Date.now();
  const memory = searchCache.get(normalized);
  if (memory && memory.expiresAt > now) return memory.foods;

  const stored = readStoredCache<FoodProduct[]>(SEARCH_STORAGE_PREFIX + encodeURIComponent(normalized));
  if (stored) {
    const foods = Array.isArray(stored.value) ? stored.value : [];
    searchCache.set(normalized, { expiresAt: stored.expiresAt, foods });
    if (stored.expiresAt > now) return foods;
    if (foods.length) {
      void fetchSearch(normalized).catch(error => console.warn('Open Food Facts background refresh:', error));
      return foods;
    }
  }
  return fetchSearch(normalized);
}

async function fetchBarcode(normalized: string): Promise<FoodProduct> {
  const data = await requestOff<OffBarcodeResponse>(
    '/api/foods/barcode/' + encodeURIComponent(normalized),
    'barcode:' + normalized,
  );
  const food = data.product ? fromOff(data.product) : null;
  if (data.status !== 1 || !food) {
    throw new Error(data.error || 'Für diesen Barcode wurde kein Produkt mit Kalorienangaben gefunden.');
  }
  const now = Date.now();
  barcodeCache.set(normalized, { expiresAt: now + BARCODE_CACHE_MS, food });
  writeStoredCache(BARCODE_STORAGE_PREFIX + normalized, food, BARCODE_CACHE_MS, BARCODE_CACHE_MS * 3);
  if (barcodeCache.size > 500) {
    const first = barcodeCache.keys().next().value;
    if (first) barcodeCache.delete(first);
  }
  return food;
}

export async function findOpenFoodFactsBarcode(barcode: string): Promise<FoodProduct> {
  const normalized = barcode.trim();
  if (!/^\d{8,14}$/.test(normalized)) throw new Error('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben.');
  const memory = barcodeCache.get(normalized);
  if (memory && memory.expiresAt > Date.now()) return memory.food;
  const stored = readStoredCache<FoodProduct>(BARCODE_STORAGE_PREFIX + normalized);
  if (stored) {
    barcodeCache.set(normalized, { expiresAt: stored.expiresAt, food: stored.value });
    if (stored.expiresAt > Date.now()) return stored.value;
    void fetchBarcode(normalized).catch(error => console.warn('Open Food Facts barcode refresh:', error));
    return stored.value;
  }
  return fetchBarcode(normalized);
}
