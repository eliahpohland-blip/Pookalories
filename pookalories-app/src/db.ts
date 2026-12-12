import Dexie, { type EntityTable } from 'dexie';
import type { AppPreferences, ChatMessage, DiaryEntry, FoodProduct, Profile, WaterEntry, WeightEntry } from './types';

class PookaloriesDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>;
  preferences!: EntityTable<AppPreferences, 'id'>;
  foods!: EntityTable<FoodProduct, number>;
  diaryEntries!: EntityTable<DiaryEntry, string>;
  waterEntries!: EntityTable<WaterEntry, string>;
  weightEntries!: EntityTable<WeightEntry, string>;
  chatMessages!: EntityTable<ChatMessage, string>;

  constructor() {
    super('PookaloriesDB');
    this.version(1).stores({
      profile: 'id',
      preferences: 'id',
      foods: '++id, name, barcode, sourceId',
      diaryEntries: 'id, date, meal, createdAt',
      waterEntries: 'id, date, createdAt',
      weightEntries: 'id, date, createdAt',
      chatMessages: 'id, role, createdAt',
    });
    this.version(2).stores({
      profile: 'id',
      preferences: 'id',
      foods: '++id, name, barcode, sourceId, source, isFavorite',
      diaryEntries: 'id, date, meal, createdAt',
      waterEntries: 'id, date, createdAt',
      weightEntries: 'id, date, createdAt',
      chatMessages: 'id, role, createdAt',
    });
  }
}

export const db = new PookaloriesDB();
const now = () => new Date().toISOString();

export async function initializeDatabase() {
  await db.transaction('rw', db.profile, db.preferences, async () => {
    if (!(await db.profile.get('local'))) {
      await db.profile.put({
        id: 'local', displayName: 'Pookie', calorieGoal: 2000,
        proteinGoalG: 130, carbsGoalG: 220, fatGoalG: 70, waterGoalMl: 2000,
        createdAt: now(), updatedAt: now(),
      });
    }
    if (!(await db.preferences.get('local'))) await db.preferences.put({ id: 'local', theme: 'light' });
  });
}

export async function getProfile() {
  return (await db.profile.get('local'))!;
}
export async function saveProfile(profile: Profile) {
  await db.profile.put({ ...profile, updatedAt: now() });
}
export async function getPreferences() {
  return (await db.preferences.get('local'))!;
}
export async function savePreferences(preferences: AppPreferences) {
  await db.preferences.put(preferences);
}

export async function getSavedFoods() {
  return db.foods.toArray();
}

export async function saveFoodProduct(food: FoodProduct) {
  const all = await db.foods.toArray();
  const existing = all.find(item => {
    if (food.source === 'open-food-facts') {
      return (food.sourceId && item.sourceId === food.sourceId) || (food.barcode && item.barcode === food.barcode) || (item.source === food.source && item.name.toLocaleLowerCase('de-DE') === food.name.toLocaleLowerCase('de-DE') && item.brand === food.brand);
    }
    return item.source === 'custom' && item.id === food.id;
  });
  const record: FoodProduct = { ...food, id: existing?.id, updatedAt: now() };
  if (existing?.id != null) await db.foods.put(record);
  else await db.foods.add(record);
  return record;
}

export async function createCustomFood(food: Omit<FoodProduct, 'id' | 'source' | 'updatedAt'>) {
  const name = food.name.trim();
  if (!name) throw new Error('Bitte gib einen Namen für das Lebensmittel ein.');
  const duplicate = await db.foods.where('source').equals('custom').filter(item => item.name.toLocaleLowerCase('de-DE') === name.toLocaleLowerCase('de-DE')).first();
  if (duplicate) throw new Error('Dieses eigene Lebensmittel existiert bereits.');
  const record: FoodProduct = {
    ...food, name, source: 'custom', dataQuality: 'high', isFavorite: food.isFavorite ?? true,
    aliases: (food.aliases ?? []).map(alias => alias.trim()).filter(Boolean), updatedAt: now(),
  };
  const id = await db.foods.add(record);
  return { ...record, id };
}

export async function toggleFoodFavorite(food: FoodProduct) {
  const all = await db.foods.toArray();
  const existing = all.find(item => {
    if (food.source === 'open-food-facts') return (food.sourceId && item.sourceId === food.sourceId) || (food.barcode && item.barcode === food.barcode) || (item.source === food.source && item.name.toLocaleLowerCase('de-DE') === food.name.toLocaleLowerCase('de-DE') && item.brand === food.brand);
    return item.source === 'custom' && item.id === food.id;
  });
  if (existing) {
    if (food.source === 'custom') {
      const updated = { ...existing, isFavorite: !existing.isFavorite, updatedAt: now() };
      await db.foods.put(updated);
      return updated;
    }
    if (existing.isFavorite) { await db.foods.delete(existing.id!); return { ...food, isFavorite: false }; }
    const updated = { ...existing, isFavorite: true, updatedAt: now() };
    await db.foods.put(updated); return updated;
  }
  const record: FoodProduct = { ...food, isFavorite: true, updatedAt: now() };
  const id = await db.foods.add(record);
  return { ...record, id };
}

export async function deleteCustomFood(id: number) {
  const product = await db.foods.get(id);
  if (product?.source === 'custom') await db.foods.delete(id);
}

export async function exportAllData() {
  const [profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods] = await Promise.all([
    getProfile(), getPreferences(), db.diaryEntries.toArray(), db.waterEntries.toArray(), db.weightEntries.toArray(), db.chatMessages.toArray(), db.foods.toArray(),
  ]);
  return { schemaVersion: 2 as const, exportedAt: now(), profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods };
}

export async function importAllData(payload: unknown) {
  const data = payload as Partial<{
    schemaVersion: number; profile: Profile; preferences: AppPreferences;
    diaryEntries: DiaryEntry[]; waterEntries: WaterEntry[]; weightEntries: WeightEntry[];
    chatMessages: ChatMessage[]; savedFoods: FoodProduct[];
  }>;
  if (![1, 2].includes(data.schemaVersion ?? 0) || !data.profile || !Array.isArray(data.diaryEntries) || !Array.isArray(data.waterEntries) || !Array.isArray(data.weightEntries) || !Array.isArray(data.chatMessages)) {
    throw new Error('Die Datei ist kein gültiger Pookalories-Export.');
  }
  await db.transaction('rw', db.profile, db.preferences, db.foods, db.diaryEntries, db.waterEntries, db.weightEntries, db.chatMessages, async () => {
    await db.profile.put(data.profile!);
    if (data.preferences) await db.preferences.put(data.preferences);
    await db.diaryEntries.clear(); await db.diaryEntries.bulkPut(data.diaryEntries!);
    await db.waterEntries.clear(); await db.waterEntries.bulkPut(data.waterEntries!);
    await db.weightEntries.clear(); await db.weightEntries.bulkPut(data.weightEntries!);
    await db.chatMessages.clear(); await db.chatMessages.bulkPut(data.chatMessages!);
    if (data.schemaVersion === 2 && Array.isArray(data.savedFoods)) {
      await db.foods.clear();
      if (data.savedFoods.length) await db.foods.bulkPut(data.savedFoods);
    }
  });
}
