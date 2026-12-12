import test from 'node:test';
import assert from 'node:assert/strict';
import { createDailyQuests, awardDailyQuestProgress } from '../src/lib/dailyQuests.ts';
import type { DailyQuestSnapshot } from '../src/lib/dailyQuests.ts';

const emptySnapshot = (): DailyQuestSnapshot => ({
  entries: [], water: [], favorites: [], workouts: [], steps: 0, actions: [],
});

test('erstellt genau zehn tägliche Quests mit drei festen Mahlzeiten-Aufgaben', () => {
  const tasks = createDailyQuests('2026-12-12', emptySnapshot());
  assert.equal(tasks.length, 10);
  assert.deepEqual(tasks.slice(0, 3).map(task => task.id), ['breakfast', 'lunch', 'dinner']);
  assert.equal(tasks.filter(task => task.done).length, 0);
});

test('Quest-Auswahl bleibt für denselben Tag stabil', () => {
  const first = createDailyQuests('2026-12-12', emptySnapshot()).map(task => task.id);
  const second = createDailyQuests('2026-12-12', emptySnapshot()).map(task => task.id);
  assert.deepEqual(first, second);
});

test('erkennt dokumentierte Mahlzeiten, Wasser und Bewegung automatisch', () => {
  const snapshot = emptySnapshot();
  snapshot.entries = [
    { meal: 'Frühstück', foodName: 'Skyr' },
    { meal: 'Mittagessen', foodName: 'Kartoffeln' },
    { meal: 'Snack', foodName: 'Banane' },
  ] as DailyQuestSnapshot['entries'];
  snapshot.water = [{ id: 'w1' }, { id: 'w2' }, { id: 'w3' }] as DailyQuestSnapshot['water'];
  snapshot.workouts = [{ id: 'training1' }] as DailyQuestSnapshot['workouts'];
  const tasks = createDailyQuests('2026-12-02', snapshot);
  assert.equal(tasks.find(task => task.id === 'breakfast')?.done, true);
  assert.equal(tasks.find(task => task.id === 'lunch')?.done, true);
  assert.equal(tasks.find(task => task.id === 'dinner')?.done, false);
  assert.equal(tasks.find(task => task.id === 'water-once')?.done, true);
  assert.equal(tasks.find(task => task.id === 'water-spread')?.done, true);
  assert.equal(tasks.find(task => task.id === 'movement')?.done, true);
});

test('vergibt Münzen und XP pro Tagesfortschritt nur einmal', () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    },
  });
  const first = awardDailyQuestProgress('2026-12-12', 3);
  assert.equal(first.awarded, 3);
  assert.equal(awardDailyQuestProgress('2026-12-12', 3).awarded, 0);
  assert.equal(awardDailyQuestProgress('2026-12-12', 4).awarded, 1);
  const perfect = awardDailyQuestProgress('2026-12-12', 10);
  assert.equal(perfect.awarded, 11);
  assert.equal(perfect.perfectBonus, 5);
  const repeated = awardDailyQuestProgress('2026-12-12', 10);
  assert.equal(repeated.awarded, 0);
  assert.equal(repeated.state.coins, 15);
  assert.equal(repeated.state.xp, 15);
});
