import Dexie, { type EntityTable } from 'dexie';
import { getCommunityState, saveCommunityState, resetCommunityState } from './lib/communityState';
import type { AppPreferences, ChatMessage, CommunityState, DailyStepSummary, DiaryEntry, FoodProduct, Profile, TrainingPlan, TrainingPreferences, WaterEntry, WeightEntry, WorkoutSession } from './types';

class PookaloriesDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>;
  preferences!: EntityTable<AppPreferences, 'id'>;
  foods!: EntityTable<FoodProduct, 'id'>;
  diaryEntries!: EntityTable<DiaryEntry, 'id'>;
  waterEntries!: EntityTable<WaterEntry, 'id'>;
  weightEntries!: EntityTable<WeightEntry, 'id'>;
  chatMessages!: EntityTable<ChatMessage, 'id'>;
  trainingPreferences!: EntityTable<TrainingPreferences, 'id'>;
  trainingPlans!: EntityTable<TrainingPlan, 'id'>;
  workoutSessions!: EntityTable<WorkoutSession, 'id'>;
  stepSummaries!: EntityTable<DailyStepSummary, 'id'>;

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
    this.version(3).stores({
      profile: 'id',
      preferences: 'id',
      foods: '++id, name, barcode, sourceId, source, isFavorite',
      diaryEntries: 'id, date, meal, createdAt',
      waterEntries: 'id, date, createdAt',
      weightEntries: 'id, date, createdAt',
      chatMessages: 'id, role, createdAt',
      trainingPreferences: 'id',
      trainingPlans: 'id, generatedAt',
      workoutSessions: 'id, date, planId, plannedWorkoutId, completedAt',
      stepSummaries: 'id, date, updatedAt',
    });
  }
}

export const db = new PookaloriesDB();
const now = () => new Date().toISOString();
let suppressCloudChangeEvents = 0;

function announceLocalDataChange() {
  if (suppressCloudChangeEvents === 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pookalories:data-changed'));
  }
}

for (const table of [db.profile, db.preferences, db.foods, db.diaryEntries, db.waterEntries, db.weightEntries, db.chatMessages, db.trainingPreferences, db.trainingPlans, db.workoutSessions, db.stepSummaries]) {
  table.hook('creating', () => announceLocalDataChange());
  table.hook('updating', () => announceLocalDataChange());
  table.hook('deleting', () => announceLocalDataChange());
}


export async function initializeDatabase() {
  await db.transaction('rw', db.profile, db.preferences, async () => {
    if (!(await db.profile.get('local'))) {
      await db.profile.put({
        id: 'local', displayName: 'Pookie', calorieGoal: 2000,
        proteinGoalG: 130, carbsGoalG: 220, fatGoalG: 70, waterGoalMl: 2000,
        createdAt: now(), updatedAt: now(),
      });
    }
    if (!(await db.preferences.get('local'))) await db.preferences.put({ id: 'local', theme: 'light', dashboardLayout: 'balanced' });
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

export async function getTrainingPreferences() {
  return (await db.trainingPreferences.get('local')) ?? { id: 'local' as const, goal: 'fitness' as const, experience: 'beginner' as const, daysPerWeek: 3, sessionMinutes: 45, equipment: 'bodyweight' as const, bodyWeightKg: 75, updatedAt: now() };
}
export async function saveTrainingPreferences(value: TrainingPreferences) {
  await db.trainingPreferences.put({ ...value, id: 'local', updatedAt: now() });
}
export async function getCurrentTrainingPlan() { return await db.trainingPlans.get('current'); }
export async function saveCurrentTrainingPlan(plan: TrainingPlan) { await db.trainingPlans.put({ ...plan, id: 'current' }); }

export async function exportAllData(includeLocalHealthData = false) {
  const [profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods, trainingPreferences, trainingPlan, workoutSessions] = await Promise.all([
    getProfile(), getPreferences(), db.diaryEntries.toArray(), db.waterEntries.toArray(), db.weightEntries.toArray(), db.chatMessages.toArray(), db.foods.toArray(), getTrainingPreferences(), getCurrentTrainingPlan(), db.workoutSessions.toArray(),
  ]);
  // Health Connect data is excluded from Supabase cloud sync by default. It is included only in an explicit user-created local backup.
  const payload = { schemaVersion: 3 as const, exportedAt: now(), profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods, trainingPreferences, trainingPlan, workoutSessions, communityState: getCommunityState() };
  if (includeLocalHealthData) return { ...payload, stepSummaries: await db.stepSummaries.toArray() };
  return payload;
}

export async function importAllData(payload: unknown) {
  const data = payload as Partial<{
    schemaVersion: number; profile: Profile; preferences: AppPreferences;
    diaryEntries: DiaryEntry[]; waterEntries: WaterEntry[]; weightEntries: WeightEntry[];
    chatMessages: ChatMessage[]; savedFoods: FoodProduct[]; trainingPreferences: TrainingPreferences;
    trainingPlan: TrainingPlan | null; workoutSessions: WorkoutSession[]; communityState: CommunityState; stepSummaries: DailyStepSummary[];
  }>;
  if (![1, 2, 3].includes(data.schemaVersion ?? 0) || !data.profile || !Array.isArray(data.diaryEntries) || !Array.isArray(data.waterEntries) || !Array.isArray(data.weightEntries) || !Array.isArray(data.chatMessages)) {
    throw new Error('Die Cloud-Daten sind kein gültiger Pookalories-Export.');
  }

  suppressCloudChangeEvents++;
  try {
    await db.transaction('rw', [db.profile, db.preferences, db.foods, db.diaryEntries, db.waterEntries, db.weightEntries, db.chatMessages, db.trainingPreferences, db.trainingPlans, db.workoutSessions, db.stepSummaries], async () => {
      await db.profile.clear();
      await db.profile.put({ ...data.profile!, id: 'local' });
      await db.preferences.clear();
      await db.preferences.put(data.preferences ? { ...data.preferences, id: 'local' } : { id: 'local', theme: 'light' });
      await db.diaryEntries.clear();
      if (data.diaryEntries!.length) await db.diaryEntries.bulkPut(data.diaryEntries!);
      await db.waterEntries.clear();
      if (data.waterEntries!.length) await db.waterEntries.bulkPut(data.waterEntries!);
      await db.weightEntries.clear();
      if (data.weightEntries!.length) await db.weightEntries.bulkPut(data.weightEntries!);
      await db.chatMessages.clear();
      if (data.chatMessages!.length) await db.chatMessages.bulkPut(data.chatMessages!);
      await db.foods.clear();
      if ((data.schemaVersion ?? 1) >= 2 && Array.isArray(data.savedFoods) && data.savedFoods.length) {
        await db.foods.bulkPut(data.savedFoods);
      }
      await db.trainingPreferences.clear();
      if (data.trainingPreferences) await db.trainingPreferences.put({ ...data.trainingPreferences, id: 'local' });
      await db.trainingPlans.clear();
      if (data.trainingPlan) await db.trainingPlans.put({ ...data.trainingPlan, id: 'current' });
      await db.workoutSessions.clear();
      if (Array.isArray(data.workoutSessions) && data.workoutSessions.length) await db.workoutSessions.bulkPut(data.workoutSessions);
      if (Array.isArray(data.stepSummaries)) {
        await db.stepSummaries.clear();
        if (data.stepSummaries.length) await db.stepSummaries.bulkPut(data.stepSummaries);
      }
    });
    if (data.communityState) saveCommunityState(data.communityState, false);
    else resetCommunityState();
  } finally {
    suppressCloudChangeEvents--;
  }
}

export async function resetAllData() {
  suppressCloudChangeEvents++;
  try {
    await db.transaction('rw', [db.profile, db.preferences, db.foods, db.diaryEntries, db.waterEntries, db.weightEntries, db.chatMessages, db.trainingPreferences, db.trainingPlans, db.workoutSessions, db.stepSummaries], async () => {
      await Promise.all([db.profile.clear(), db.preferences.clear(), db.foods.clear(), db.diaryEntries.clear(), db.waterEntries.clear(), db.weightEntries.clear(), db.chatMessages.clear(), db.trainingPreferences.clear(), db.trainingPlans.clear(), db.workoutSessions.clear(), db.stepSummaries.clear()]);
    });
    await initializeDatabase();
    resetCommunityState();
  } finally {
    suppressCloudChangeEvents--;
  }
}

