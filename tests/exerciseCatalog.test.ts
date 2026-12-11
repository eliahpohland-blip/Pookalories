import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateActiveCalories, exerciseCatalog, getActivity } from '../src/lib/exerciseCatalog.ts';

test('fitness catalogue contains aerobic and strength activities', () => {
  assert.ok(exerciseCatalog.length >= 20);
  assert.ok(exerciseCatalog.some(item => item.id === 'strength-general'));
  assert.ok(exerciseCatalog.some(item => item.id === 'running-jog'));
});

test('activity lookup falls back safely for unknown identifiers', () => {
  assert.equal(getActivity('not-a-real-activity').id, 'strength-general');
});

test('active calories use MET, body weight and duration, excluding resting baseline', () => {
  assert.equal(estimateActiveCalories(1, 75, 60), 0);
  assert.equal(estimateActiveCalories(3.5, 75, 60), 188);
  assert.equal(estimateActiveCalories(3.5, 75, 30), 94);
});
