import type { CommunityState, DiaryEntry, FoodProduct, WaterEntry, WorkoutSession } from '../types';
import { getCommunityState, saveCommunityState } from './communityState.ts';

export type DailyQuestTask = { id: string; title: string; description: string; done: boolean; category: string };
export type DailyQuestSnapshot = {
  entries: DiaryEntry[];
  water: WaterEntry[];
  favorites: FoodProduct[];
  workouts: WorkoutSession[];
  steps: number;
  actions: string[];
};

function stableHash(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function createDailyQuests(date: string, snapshot: DailyQuestSnapshot): DailyQuestTask[] {
  const { entries, water, favorites, workouts, steps, actions } = snapshot;
  const mainTasks: DailyQuestTask[] = [
    { id: 'breakfast', title: 'Frühstück festhalten', description: 'Erfasse dein Frühstück im Tagebuch.', done: entries.some(item => item.meal === 'Frühstück'), category: 'Tagebuch' },
    { id: 'lunch', title: 'Mittagessen festhalten', description: 'Dokumentiere deine Mittagsmahlzeit.', done: entries.some(item => item.meal === 'Mittagessen'), category: 'Tagebuch' },
    { id: 'dinner', title: 'Abendessen festhalten', description: 'Halte dein Abendessen fest.', done: entries.some(item => item.meal === 'Abendessen'), category: 'Tagebuch' },
  ];
  const extraTasks: DailyQuestTask[] = [
    { id: 'snack', title: 'Snack dokumentieren', description: 'Erfasse eine Zwischenmahlzeit, wenn du eine hattest.', done: entries.some(item => item.meal === 'Snack'), category: 'Tagebuch' },
    { id: 'water-once', title: 'Wasser protokollieren', description: 'Trage eine Wasserportion ein.', done: water.length >= 1, category: 'Routine' },
    { id: 'water-spread', title: 'Wasser über den Tag verteilen', description: 'Dokumentiere Wasser zu drei verschiedenen Zeitpunkten.', done: water.length >= 3, category: 'Routine' },
    { id: 'variety', title: 'Abwechslung festhalten', description: 'Erfasse drei unterschiedliche Lebensmittel.', done: new Set(entries.map(item => item.foodName.trim().toLocaleLowerCase('de-DE'))).size >= 3, category: 'Tagebuch' },
    { id: 'favorite', title: 'Lieblingslebensmittel speichern', description: 'Markiere ein Lebensmittel als Favorit.', done: favorites.length > 0, category: 'Entdecken' },
    { id: 'movement', title: 'Bewegung dokumentieren', description: 'Halte eine Trainingseinheit oder Schritte fest.', done: workouts.length > 0 || steps > 0, category: 'Bewegung' },
    { id: 'recipe-viewed', title: 'Rezeptdetails entdecken', description: 'Öffne die Zutaten und Anleitung eines Rezepts.', done: actions.includes('recipe-viewed'), category: 'Entdecken' },
    { id: 'diary-viewed', title: 'Tagesübersicht ansehen', description: 'Sieh dir dein heutiges Tagebuch an.', done: actions.includes('diary-viewed'), category: 'Entdecken' },
    { id: 'two-meals', title: 'Zwei Mahlzeiten eintragen', description: 'Halte zwei Mahlzeiten fest, ganz ohne Mengen- oder Kalorienvorgabe.', done: new Set(entries.map(item => item.meal)).size >= 2, category: 'Tagebuch' },
  ];
  const rotating = [...extraTasks].sort((a, b) => stableHash(date + a.id) - stableHash(date + b.id)).slice(0, 7);
  return [...mainTasks, ...rotating];
}

/**
 * Awards only the increase over the highest score already recorded for this date.
 * The synchronous local read/write makes concurrent dashboard/community effects idempotent.
 */
export function awardDailyQuestProgress(date: string, score: number): {
  state: CommunityState;
  awarded: number;
  perfectBonus: number;
} {
  const current = getCommunityState();
  const previousBest = Math.max(0, Number(current.dailyScores[date]) || 0);
  if (score <= previousBest) return { state: current, awarded: 0, perfectBonus: 0 };
  const earned = score - previousBest;
  const perfectBonus = score >= 10 && previousBest < 10 ? 5 : 0;
  const next: CommunityState = {
    ...current,
    coins: current.coins + earned + perfectBonus,
    xp: current.xp + earned + perfectBonus,
    dailyScores: { ...current.dailyScores, [date]: score },
  };
  saveCommunityState(next);
  return { state: next, awarded: earned + perfectBonus, perfectBonus };
}
