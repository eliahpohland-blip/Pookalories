import type { FoodProduct } from '../types';

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_de?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
};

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
    source: 'open-food-facts', sourceId: product.code, barcode: product.code,
    name, brand: product.brands, kcalPer100g: Math.max(0, energy),
    proteinPer100g: numberOrZero(n.proteins_100g),
    carbsPer100g: numberOrZero(n.carbohydrates_100g),
    fatPer100g: numberOrZero(n.fat_100g),
    fiberPer100g: numberOrZero(n.fiber_100g),
    dataQuality: nutrientCount === 3 ? 'high' : nutrientCount > 0 ? 'medium' : 'low',
    updatedAt: new Date().toISOString(),
  };
}

export async function searchOpenFoodFacts(query: string): Promise<FoodProduct[]> {
  const params = new URLSearchParams({
    search_terms: query, search_simple: '1', action: 'process', json: '1', page_size: '20',
    fields: 'product_name,product_name_de,brands,nutriments,code',
  });
  const response = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?${params}`);
  if (!response.ok) throw new Error('Die Produktdatenbank ist gerade nicht erreichbar.');
  const data = await response.json() as { products?: OffProduct[] };
  return (data.products ?? []).map(fromOff).filter((x): x is FoodProduct => x !== null);
}

export async function findOpenFoodFactsBarcode(barcode: string): Promise<FoodProduct> {
  const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_de,brands,nutriments,code`);
  if (!response.ok) throw new Error('Barcode-Suche fehlgeschlagen.');
  const data = await response.json() as { status?: number; product?: OffProduct };
  const food = data.product ? fromOff(data.product) : null;
  if (data.status !== 1 || !food) throw new Error('Für diesen Barcode wurde kein Produkt mit Kalorienangaben gefunden.');
  return food;
}
