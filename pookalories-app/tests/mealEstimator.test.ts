import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateMealFromText } from '../src/lib/mealEstimator.ts';
import type { FoodProduct } from '../src/types.ts';

function names(input: string) {
  return estimateMealFromText(input).components.map(component => component.foodName);
}

test('erkennt das bisherige Beispiel inklusive Mengenangabe 2x', () => {
  const estimate = estimateMealFromText('Skyr mit Banane und dazu 2x Babybell');
  assert.deepEqual(names('Skyr mit Banane und dazu 2x Babybell'), ['Skyr natur', 'Banane', 'Mini Babybel']);
  assert.deepEqual(estimate.components.map(component => component.grams), [150, 120, 40]);
  assert.deepEqual(estimate.unmatched, []);
});

test('erkennt Mengen vor und nach dem Lebensmittelnamen', () => {
  const estimate = estimateMealFromText('200 g Skyr, 1 Banane und 2 Babybel');
  assert.deepEqual(estimate.components.map(component => component.grams), [200, 120, 40]);
  assert.deepEqual(estimate.unmatched, []);

  const suffix = estimateMealFromText('Skyr 200 g und Haferflocken, 30g');
  assert.equal(suffix.components.find(component => component.foodName === 'Skyr natur')?.grams, 200);
  assert.equal(suffix.components.find(component => component.foodName === 'Haferflocken')?.grams, 30);
  assert.deepEqual(suffix.unmatched, []);
});

test('unterstützt Stück, Scheiben, Esslöffel, Milliliter und Bruchmengen', () => {
  const estimate = estimateMealFromText('2 Scheiben Vollkornbrot, 1 EL Olivenöl, 500 ml Hafermilch und 1/2 Banane');
  assert.equal(estimate.components.find(component => component.foodName === 'Vollkornbrot')?.grams, 100);
  assert.equal(estimate.components.find(component => component.foodName === 'Olivenöl')?.grams, 13.5);
  assert.equal(estimate.components.find(component => component.foodName === 'Hafermilch')?.grams, 505);
  assert.equal(estimate.components.find(component => component.foodName === 'Banane')?.grams, 60);
  assert.deepEqual(estimate.unmatched, []);
});

test('versteht ausgeschriebene Zahlen und Portionsgrößen', () => {
  const estimate = estimateMealFromText('Zwei Brezeln und eine große Schüssel Haferflocken');
  assert.equal(estimate.components.find(component => component.foodName === 'Brezel')?.grams, 170);
  assert.equal(estimate.components.find(component => component.foodName === 'Haferflocken')?.grams, 75);
  assert.deepEqual(estimate.unmatched, []);
});

test('ignoriert Zubereitungs- und Geschmacksbeschreibungen statt sie als unbekannte Zutaten zu werten', () => {
  const estimate = estimateMealFromText('Protein Pudding Vanille 200g und Thunfisch abgetropft mit Mais');
  assert.deepEqual(estimate.unmatched, []);
  assert.ok(estimate.components.some(component => component.foodName === 'Protein-Pudding'));
  assert.ok(estimate.components.some(component => component.foodName === 'Thunfisch'));
});

test('erkennt typische zusammengesetzte Mahlzeiten', () => {
  const estimate = estimateMealFromText('Pasta mit Tomatensoße und Parmesan, dazu Hähnchen und Brokkoli');
  assert.deepEqual(estimate.unmatched, []);
  assert.deepEqual(estimate.components.map(component => component.foodName), [
    'Nudeln (gekocht)', 'Tomatensoße', 'Parmesan', 'Hähnchenbrust', 'Brokkoli',
  ]);
});

test('kennt weitere Alltagslebensmittel und grammatikalische Formen', () => {
  const estimate = estimateMealFromText('Quark mit Honig und Walnüssen, dazu Edamame');
  assert.deepEqual(estimate.unmatched, []);
  assert.ok(estimate.components.some(component => component.foodName === 'Magerquark'));
  assert.ok(estimate.components.some(component => component.foodName === 'Walnüsse'));
  assert.ok(estimate.components.some(component => component.foodName === 'Edamame'));
});

test('verwendet persönliche Lebensmittel und deren Erkennungsnamen', () => {
  const custom: FoodProduct = {
    source: 'custom', name: 'Vanille Proteinpudding Hausmarke', aliases: ['mein Vanillepudding', 'protein dessert'],
    kcalPer100g: 82, proteinPer100g: 10, carbsPer100g: 7, fatPer100g: 1.2,
    portionGrams: 200, dataQuality: 'high', isFavorite: true, updatedAt: new Date().toISOString(),
  };
  const estimate = estimateMealFromText('mein Vanillepudding 200 g mit Banane', [custom]);
  assert.equal(estimate.components[0]?.foodName, 'Vanille Proteinpudding Hausmarke');
  assert.equal(estimate.components[0]?.grams, 200);
  assert.deepEqual(estimate.unmatched, []);
});

test('weist unbekannte Zutaten sichtbar aus und verschweigt sie nicht', () => {
  const estimate = estimateMealFromText('Skyr mit Drachenfrucht und Banane');
  assert.ok(estimate.components.some(component => component.foodName === 'Skyr natur'));
  assert.ok(estimate.components.some(component => component.foodName === 'Banane'));
  assert.deepEqual(estimate.unmatched, ['drachenfrucht']);
});


test('erkennt Mengen auch hinter dem Lebensmittel sowie x2-Schreibweisen', () => {
  const estimate = estimateMealFromText('Skyr 2 Becher und Babybel x2');
  assert.equal(estimate.components.find(component => component.foodName === 'Skyr natur')?.grams, 300);
  assert.equal(estimate.components.find(component => component.foodName === 'Mini Babybel')?.grams, 40);
  assert.deepEqual(estimate.unmatched, []);
});

test('gleicht Umlaute und übliche Schreibweisen ohne Umlaute ab', () => {
  const estimate = estimateMealFromText('1 Suesskartoffel mit Kaesebrot');
  assert.ok(estimate.components.some(component => component.foodName === 'Süßkartoffel'));
  assert.ok(estimate.components.some(component => component.foodName === 'Käsebrot'));
  assert.deepEqual(estimate.unmatched, []);
});


test('versteht Größenangaben trotz weiterer Adjektive und Teller-/Schüsselmaße', () => {
  const estimate = estimateMealFromText('Eine große Portion rote Linsen und 1 Teller Linsensuppe');
  assert.equal(estimate.components.find(component => component.foodName === 'Linsen (gekocht)')?.grams, 225);
  assert.equal(estimate.components.find(component => component.foodName === 'Linsensuppe')?.grams, 300);
  assert.deepEqual(estimate.unmatched, []);
});

test('liefert für leeren Text eine leere Schätzung', () => {
  const estimate = estimateMealFromText('   ');
  assert.equal(estimate.components.length, 0);
  assert.equal(estimate.kcal, 0);
  assert.equal(estimate.confidencePercent, 0);
});

test('ergänzt KI-erkanntes Lebensmittel ohne lokale Treffer doppelt zu zählen', async () => {
  const { mergeAiMealEstimate } = await import('../src/lib/mealEstimator.ts');
  const local = estimateMealFromText('Skyr mit Drachenfrucht und Banane');
  const merged = mergeAiMealEstimate(local, {
    components: [{
      name: 'Drachenfrucht', grams: 100, portionDescription: 'kleine Portion',
      kcalPer100g: 57, proteinPer100g: 1.1, carbsPer100g: 13, fatPer100g: 0.4, confidencePercent: 65,
    }],
    unmatched: [],
  });
  assert.ok(merged.components.some(component => component.foodName === 'Drachenfrucht'));
  assert.deepEqual(merged.unmatched, []);
  assert.equal(merged.components.filter(component => component.foodName === 'Skyr natur').length, 1);
});

test('behält wirklich ungeklärte KI-Bestandteile sichtbar und verwirft ungültige KI-Werte', async () => {
  const { mergeAiMealEstimate } = await import('../src/lib/mealEstimator.ts');
  const local = estimateMealFromText('Skyr mit Banane');
  const merged = mergeAiMealEstimate(local, {
    components: [{
      name: 'Phantasie-Sauce', grams: 100, portionDescription: 'Portion',
      kcalPer100g: -10, proteinPer100g: 2, carbsPer100g: 3, fatPer100g: 1, confidencePercent: 70,
    }],
    unmatched: ['unbekannte Würzmischung'],
  });
  assert.equal(merged.components.length, 2);
  assert.deepEqual(merged.unmatched, ['unbekannte Würzmischung']);
});


test('ignoriert gewöhnliche Erzählwörter und Beschreibungen bei Mahlzeiten', () => {
  const estimate = estimateMealFromText('Heute gab es Reis mit Hähnchen und Gemüse sowie ein belegtes Brötchen');
  assert.deepEqual(estimate.unmatched, []);
  assert.ok(estimate.components.some(component => component.foodName === 'Reis (gekocht)'));
  assert.ok(estimate.components.some(component => component.foodName === 'Hähnchenbrust'));
  assert.ok(estimate.components.some(component => component.foodName === 'Brötchen'));
});

test('zählt Eier als Rührei nicht doppelt', () => {
  const estimate = estimateMealFromText('3 Eier als Rührei mit zwei Scheiben Brot');
  assert.equal(estimate.components.filter(component => component.foodName === 'Ei' || component.foodName === 'Rührei').length, 1);
  assert.equal(estimate.components.find(component => component.foodName === 'Ei')?.grams, 180);
  assert.ok(estimate.components.some(component => component.foodName === 'Brot'));
});

test('KI-Ergänzungen mit erweitertem Namen werden nicht doppelt gezählt', async () => {
  const { mergeAiMealEstimate } = await import('../src/lib/mealEstimator.ts');
  const local = estimateMealFromText('Skyr mit Banane');
  const merged = mergeAiMealEstimate(local, {
    components: [{
      name: 'Skyr natur', grams: 150, portionDescription: 'Becher',
      kcalPer100g: 63, proteinPer100g: 11, carbsPer100g: 3.8, fatPer100g: 0.2, confidencePercent: 70,
    }, {
      name: 'Banane', grams: 120, portionDescription: 'Stück',
      kcalPer100g: 89, proteinPer100g: 1.1, carbsPer100g: 22.8, fatPer100g: 0.3, confidencePercent: 70,
    }], unmatched: [],
  });
  assert.equal(merged.components.length, 2);
});

test('KI kann lokale Tippfehler explizit auflösen, damit keine falschen unbekannten Wörter übrig bleiben', async () => {
  const { mergeAiMealEstimate } = await import('../src/lib/mealEstimator.ts');
  const local = estimateMealFromText('Nudeln mit hafer cusine und Garnelen');
  assert.ok(local.unmatched.includes('hafer cusine'));
  const merged = mergeAiMealEstimate(local, {
    components: [{
      name: 'Hafer Cuisine', grams: 80, portionDescription: '80 ml Kochcreme',
      kcalPer100g: 120, proteinPer100g: 1, carbsPer100g: 6, fatPer100g: 10, confidencePercent: 65,
    }],
    unmatched: [],
    resolvedUnmatched: ['hafer', 'cusine'],
  });
  assert.ok(merged.components.some(component => component.foodName === 'Hafer Cuisine'));
  assert.deepEqual(merged.unmatched, []);
});


test('gruppiert unbekannte Produktnamen zu einer einzigen Produktsuche', () => {
  const estimate = estimateMealFromText('Ich habe heute einen Kong Strong Energy Drink (500 ml) getrunken.');
  assert.deepEqual(estimate.components, []);
  assert.deepEqual(estimate.unmatched, ['kong strong energy drink']);
});

test('trennt verschiedene Produkte, behält aber mehrteilige Marken- und Produktnamen zusammen', () => {
  const estimate = estimateMealFromText('2 Eier mit Toast und danach ein Kong Strong Energy Drink sowie ein Proteinriegel.');
  assert.ok(estimate.components.some(component => component.foodName === 'Ei'));
  assert.ok(estimate.components.some(component => component.foodName === 'Toastbrot'));
  assert.deepEqual(estimate.unmatched, ['kong strong energy drink']);
  assert.ok(estimate.components.some(component => component.foodName === 'Proteinriegel'));
});

test('erkennt bekannte Lebensmittel in ganzen Sätzen ohne KI und gruppiert nur unbekannte Produkte', () => {
  const estimate = estimateMealFromText('Zum Frühstück hatte ich 200 g Skyr mit einer Banane. Später habe ich einen Kong Strong Energy Drink getrunken.');
  assert.ok(estimate.components.some(component => component.foodName === 'Skyr natur'));
  assert.ok(estimate.components.some(component => component.foodName === 'Banane'));
  assert.deepEqual(estimate.unmatched, ['kong strong energy drink']);
});


test('KI kann einen lokalen Treffer anhand des Satzkontexts präzisieren, ohne Portion oder Nährwerte zu verändern', async () => {
  const { mergeAiMealEstimate } = await import('../src/lib/mealEstimator.ts');
  const local = estimateMealFromText('200 g Skyr');
  const original = local.components.find(component => component.foodName === 'Skyr natur');
  assert.ok(original);
  const merged = mergeAiMealEstimate(local, {
    components: [],
    unmatched: [],
    renamedDetected: [{ detectedName: 'Skyr natur', name: 'Vanille-Skyr' }],
  });
  const renamed = merged.components.find(component => component.foodName === 'Vanille-Skyr');
  assert.ok(renamed);
  assert.equal(renamed.grams, original.grams);
  assert.equal(renamed.kcal, original.kcal);
  assert.equal(merged.components.length, local.components.length);
});
