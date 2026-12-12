import type { FoodProduct, MealEstimate, MealEstimateComponent } from '../types';

/**
 * Approximate German food reference catalogue. Values are averages per 100 g,
 * not claims about a specific brand/product. Prefer barcode/product data when available.
 */
type FoodUnit = 'slice' | 'tablespoon' | 'teaspoon' | 'handful' | 'cup' | 'bowl' | 'can' | 'package' | 'scoop';
type FoodReference = {
  name: string;
  aliases: string[];
  portionGrams: number;
  portionLabel: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  density?: number;
  unitGrams?: Partial<Record<FoodUnit, number>>;
  baseConfidence?: number;
};

const FOOD_REFERENCES: FoodReference[] = [
  // Dairy, dairy alternatives and eggs
  { name: 'Mini Babybel', aliases: ['mini babybells', 'mini babybels', 'mini babybel', 'babybells', 'babybels', 'babybel', 'babybell'], portionGrams: 20, portionLabel: '1 Mini-Käse', kcal: 317, protein: 22.5, carbs: 0.5, fat: 25, baseConfidence: 91 },
  { name: 'Skyr natur', aliases: ['skyr natur', 'skyr'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 63, protein: 11, carbs: 3.8, fat: 0.2 },
  { name: 'Magerquark', aliases: ['magerquark', 'quark mager', 'quark'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 67, protein: 12.5, carbs: 4, fat: 0.2 },
  { name: 'Protein-Pudding', aliases: ['protein pudding', 'proteinpudding', 'high protein pudding', 'highprotein pudding'], portionGrams: 200, portionLabel: '1 Becher', kcal: 75, protein: 10, carbs: 6, fat: 1.5, unitGrams: { cup: 200, package: 200 } },
  { name: 'Naturjoghurt', aliases: ['naturjoghurt', 'joghurt natur', 'jogurt natur', 'joghurt', 'jogurt'], portionGrams: 150, portionLabel: 'kleiner Becher', kcal: 63, protein: 4.3, carbs: 4.7, fat: 3.5 },
  { name: 'Griechischer Joghurt', aliases: ['griechischer joghurt', 'griechischer yoghurt', 'griechisches joghurt'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 130, protein: 5, carbs: 4, fat: 10, unitGrams: { cup: 150 } },
  { name: 'Hüttenkäse', aliases: ['hüttenkäse', 'huettenkaese', 'körniger frischkäse', 'koerniger frischkaese', 'cottage cheese'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 98, protein: 12.5, carbs: 3.4, fat: 4.3 },
  { name: 'Frischkäse', aliases: ['frischkäse', 'frischkaese', 'cream cheese'], portionGrams: 30, portionLabel: 'Aufstrichportion', kcal: 250, protein: 6, carbs: 4, fat: 23, unitGrams: { slice: 20, tablespoon: 20 } },
  { name: 'Milch (3,5 %)', aliases: ['vollmilch', 'kuhmilch', 'milch'], portionGrams: 200, portionLabel: '1 Glas', kcal: 64, protein: 3.3, carbs: 4.8, fat: 3.5, density: 1.03, unitGrams: { cup: 200 } },
  { name: 'Hafermilch', aliases: ['hafermilch', 'hafer drink', 'haferdrink'], portionGrams: 200, portionLabel: '1 Glas', kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, density: 1.01, unitGrams: { cup: 200 } },
  { name: 'Mandelmilch', aliases: ['mandelmilch', 'mandeldrink'], portionGrams: 200, portionLabel: '1 Glas', kcal: 24, protein: 0.8, carbs: 0.5, fat: 1.1, density: 1.01, unitGrams: { cup: 200 } },
  { name: 'Sojamilch', aliases: ['sojamilch', 'sojadrink'], portionGrams: 200, portionLabel: '1 Glas', kcal: 45, protein: 3.3, carbs: 2.5, fat: 2.1, density: 1.02, unitGrams: { cup: 200 } },
  { name: 'Sahne', aliases: ['sahne', 'schlagsahne', 'cremefine'], portionGrams: 30, portionLabel: 'kleiner Schuss', kcal: 292, protein: 2.4, carbs: 3, fat: 29, density: 1.0 },
  { name: 'Mozzarella', aliases: ['mozzarella'], portionGrams: 125, portionLabel: '1 Kugel', kcal: 250, protein: 18, carbs: 1, fat: 19, unitGrams: { package: 125, cup: 125 } },
  { name: 'Feta', aliases: ['feta', 'schafskäse', 'schafskaese'], portionGrams: 40, portionLabel: 'kleine Portion', kcal: 265, protein: 14, carbs: 4, fat: 21 },
  { name: 'Gouda', aliases: ['gouda'], portionGrams: 25, portionLabel: '1 Scheibe', kcal: 356, protein: 25, carbs: 0.1, fat: 27, unitGrams: { slice: 25 } },
  { name: 'Cheddar', aliases: ['cheddar'], portionGrams: 25, portionLabel: '1 Scheibe', kcal: 403, protein: 25, carbs: 1.3, fat: 33, unitGrams: { slice: 25 } },
  { name: 'Parmesan', aliases: ['parmesan', 'parmigiano'], portionGrams: 10, portionLabel: 'kleine Streuportion', kcal: 431, protein: 38, carbs: 4, fat: 29, unitGrams: { tablespoon: 7, teaspoon: 3 } },
  { name: 'Käse (gemischt)', aliases: ['käse', 'kaese'], portionGrams: 25, portionLabel: '1 Scheibe / kleine Portion', kcal: 350, protein: 24, carbs: 1, fat: 27, unitGrams: { slice: 25 } },
  { name: 'Ei', aliases: ['eiern', 'eier', 'ei'], portionGrams: 60, portionLabel: '1 Ei (essbarer Anteil)', kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 },
  { name: 'Rührei', aliases: ['rührei', 'ruehrei', 'spiegelei', 'omelett', 'omelette'], portionGrams: 120, portionLabel: 'kleine Eierportion', kcal: 170, protein: 12, carbs: 1, fat: 13 },

  // Fruit
  { name: 'Banane', aliases: ['banane', 'bananen'], portionGrams: 120, portionLabel: '1 mittelgroße Banane (ohne Schale)', kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3 },
  { name: 'Apfel', aliases: ['äpfel', 'aepfel', 'apfel'], portionGrams: 150, portionLabel: '1 mittelgroßer Apfel', kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2 },
  { name: 'Birne', aliases: ['birne', 'birnen'], portionGrams: 160, portionLabel: '1 mittelgroße Birne', kcal: 57, protein: 0.4, carbs: 15, fat: 0.1 },
  { name: 'Orange', aliases: ['orange', 'orangen'], portionGrams: 130, portionLabel: '1 mittelgroße Orange', kcal: 47, protein: 0.9, carbs: 11.8, fat: 0.1 },
  { name: 'Mandarine', aliases: ['mandarine', 'mandarinen', 'clementine', 'clementinen'], portionGrams: 75, portionLabel: '1 Mandarine', kcal: 53, protein: 0.8, carbs: 13.3, fat: 0.3 },
  { name: 'Trauben', aliases: ['trauben', 'weintrauben', 'traube'], portionGrams: 100, portionLabel: 'kleine Handvoll', kcal: 69, protein: 0.7, carbs: 18, fat: 0.2 },
  { name: 'Erdbeeren', aliases: ['erdbeeren', 'erdbeere'], portionGrams: 100, portionLabel: 'kleine Handvoll', kcal: 32, protein: 0.7, carbs: 7.7, fat: 0.3 },
  { name: 'Heidelbeeren', aliases: ['heidelbeeren', 'blaubeeren', 'blaubeere'], portionGrams: 80, portionLabel: 'kleine Handvoll', kcal: 57, protein: 0.7, carbs: 14.5, fat: 0.3 },
  { name: 'Himbeeren', aliases: ['himbeeren', 'himbeere'], portionGrams: 80, portionLabel: 'kleine Handvoll', kcal: 52, protein: 1.2, carbs: 12, fat: 0.7 },
  { name: 'Kiwi', aliases: ['kiwi', 'kiwis'], portionGrams: 75, portionLabel: '1 Kiwi', kcal: 61, protein: 1.1, carbs: 14.7, fat: 0.5 },
  { name: 'Mango', aliases: ['mango', 'mangos'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 60, protein: 0.8, carbs: 15, fat: 0.4 },
  { name: 'Ananas', aliases: ['ananas'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 50, protein: 0.5, carbs: 13, fat: 0.1 },
  { name: 'Datteln', aliases: ['datteln', 'dattel'], portionGrams: 8, portionLabel: '1 Dattel', kcal: 282, protein: 2.5, carbs: 75, fat: 0.4 },

  // Grains and starchy foods
  { name: 'Haferflocken', aliases: ['haferflocken', 'haferflocke', 'oats', 'porridge', 'haferbrei', 'oatmeal', 'overnight oats'], portionGrams: 50, portionLabel: 'übliche Frühstücksportion', kcal: 372, protein: 13.5, carbs: 58.7, fat: 7, unitGrams: { tablespoon: 10, handful: 35, cup: 80 } },
  { name: 'Müsli', aliases: ['müsli', 'muesli'], portionGrams: 50, portionLabel: 'übliche Frühstücksportion', kcal: 370, protein: 10, carbs: 64, fat: 7 },
  { name: 'Granola', aliases: ['granola', 'knuspermüsli', 'knuspermuesli'], portionGrams: 40, portionLabel: 'kleine Schale', kcal: 450, protein: 10, carbs: 64, fat: 16 },
  { name: 'Cornflakes', aliases: ['cornflakes', 'corn flakes'], portionGrams: 40, portionLabel: 'übliche Portion', kcal: 370, protein: 7, carbs: 84, fat: 0.6 },
  { name: 'Vollkornbrot', aliases: ['vollkornbrot', 'vollkorn brot'], portionGrams: 50, portionLabel: '1 Scheibe', kcal: 235, protein: 8.5, carbs: 41, fat: 3.5, unitGrams: { slice: 50 } },
  { name: 'Roggenbrot', aliases: ['roggenbrot', 'schwarzbrot'], portionGrams: 50, portionLabel: '1 Scheibe', kcal: 220, protein: 6, carbs: 42, fat: 1.5, unitGrams: { slice: 50 } },
  { name: 'Toastbrot', aliases: ['toastbrot', 'toast', 'toasts'], portionGrams: 30, portionLabel: '1 Scheibe Toast', kcal: 265, protein: 8, carbs: 49, fat: 3.5, unitGrams: { slice: 30 } },
  { name: 'Brot', aliases: ['brotscheibe', 'brot'], portionGrams: 50, portionLabel: '1 Scheibe', kcal: 250, protein: 8.5, carbs: 48, fat: 2.5, unitGrams: { slice: 50 } },
  { name: 'Käsebrot', aliases: ['käsebrot', 'kaesebrot'], portionGrams: 50, portionLabel: '1 belegte Scheibe', kcal: 280, protein: 12, carbs: 34, fat: 10, unitGrams: { slice: 50 } },
  { name: 'Brötchen', aliases: ['brötchen', 'broetchen', 'semmel', 'weck'], portionGrams: 60, portionLabel: '1 Brötchen', kcal: 270, protein: 9, carbs: 53, fat: 2.5 },
  { name: 'Wrap', aliases: ['wraps', 'wrap', 'tortilla wrap', 'tortilla'], portionGrams: 65, portionLabel: '1 Wrap', kcal: 310, protein: 8, carbs: 51, fat: 8 },
  { name: 'Reis (gekocht)', aliases: ['reis gekocht', 'gekochter reis', 'reis'], portionGrams: 150, portionLabel: 'übliche Portion, gekocht', kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 },
  { name: 'Reis (ungekocht)', aliases: ['ungekochter reis', 'reis roh', 'roher reis'], portionGrams: 75, portionLabel: 'übliche trockene Portion', kcal: 360, protein: 7, carbs: 80, fat: 0.7 },
  { name: 'Nudeln (gekocht)', aliases: ['nudeln gekocht', 'gekochte nudeln', 'pasta gekocht', 'nudeln', 'pasta'], portionGrams: 180, portionLabel: 'übliche Portion, gekocht', kcal: 158, protein: 5.8, carbs: 30.9, fat: 0.9 },
  { name: 'Nudeln (ungekocht)', aliases: ['ungekochte nudeln', 'nudeln roh', 'rohe nudeln', 'pasta roh', 'ungekochte pasta'], portionGrams: 80, portionLabel: 'übliche trockene Portion', kcal: 350, protein: 12, carbs: 70, fat: 1.5 },
  { name: 'Kartoffeln', aliases: ['kartoffeln', 'kartoffel'], portionGrams: 200, portionLabel: 'übliche Beilagenportion, gekocht', kcal: 77, protein: 2, carbs: 17, fat: 0.1 },
  { name: 'Süßkartoffel', aliases: ['süßkartoffel', 'suesskartoffel', 'süßkartoffeln', 'suesskartoffeln'], portionGrams: 180, portionLabel: 'übliche Portion', kcal: 86, protein: 1.6, carbs: 20, fat: 0.1 },
  { name: 'Pommes frites', aliases: ['pommes frites', 'pommes', 'fritten'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 312, protein: 3.4, carbs: 41, fat: 15 },
  { name: 'Couscous (gekocht)', aliases: ['couscous', 'kuskus'], portionGrams: 150, portionLabel: 'übliche Portion, gekocht', kcal: 112, protein: 3.8, carbs: 23, fat: 0.2 },
  { name: 'Quinoa (gekocht)', aliases: ['quinoa'], portionGrams: 150, portionLabel: 'übliche Portion, gekocht', kcal: 120, protein: 4.4, carbs: 21.3, fat: 1.9 },
  { name: 'Reiswaffeln', aliases: ['reiswaffeln', 'reiswaffel'], portionGrams: 7, portionLabel: '1 Reiswaffel', kcal: 387, protein: 8, carbs: 81, fat: 3, unitGrams: { slice: 7 } },
  { name: 'Pizza', aliases: ['pizza', 'pizzastück', 'pizzastueck'], portionGrams: 300, portionLabel: '1/2 mittelgroße Pizza / große Portion', kcal: 266, protein: 11, carbs: 33, fat: 10 },

  // Meat, fish and plant proteins
  { name: 'Hähnchenbrust', aliases: ['hähnchenbrust', 'haehnchenbrust', 'hähnchen', 'haehnchen', 'hühnchen', 'huehnchen', 'huhn', 'chicken'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 165, protein: 31, carbs: 0, fat: 3.6 },
  { name: 'Putenbrust', aliases: ['putenbrust', 'pute', 'truthahn'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 135, protein: 29, carbs: 0, fat: 1.5 },
  { name: 'Rindfleisch', aliases: ['rindfleisch', 'rind', 'rindersteak', 'steak'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 190, protein: 26, carbs: 0, fat: 9 },
  { name: 'Hackfleisch (gemischt)', aliases: ['hackfleisch gemischt', 'gemischtes hackfleisch', 'hackfleisch', 'hack'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 250, protein: 17, carbs: 0, fat: 20 },
  { name: 'Lachs', aliases: ['lachs'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 208, protein: 20, carbs: 0, fat: 13 },
  { name: 'Thunfisch', aliases: ['thunfisch', 'tunfisch'], portionGrams: 130, portionLabel: '1 kleine Dose, abgetropft', kcal: 116, protein: 26, carbs: 0, fat: 1, unitGrams: { can: 130, package: 130 } },
  { name: 'Garnelen', aliases: ['garnelen', 'garnele', 'shrimps', 'shrimp'], portionGrams: 120, portionLabel: 'übliche Portion', kcal: 99, protein: 24, carbs: 0.2, fat: 0.3 },
  { name: 'Tofu', aliases: ['tofu'], portionGrams: 125, portionLabel: 'übliche Portion', kcal: 144, protein: 16, carbs: 2, fat: 9 },
  { name: 'Salami', aliases: ['salami'], portionGrams: 30, portionLabel: 'kleine Portion / einige Scheiben', kcal: 390, protein: 22, carbs: 1, fat: 33, unitGrams: { slice: 10 } },
  { name: 'Schinken', aliases: ['kochschinken', 'schinken', 'putenschinken'], portionGrams: 30, portionLabel: 'einige Scheiben', kcal: 110, protein: 20, carbs: 1, fat: 3, unitGrams: { slice: 15 } },
  { name: 'Bacon', aliases: ['bacon', 'speck'], portionGrams: 30, portionLabel: 'kleine Portion', kcal: 400, protein: 14, carbs: 1, fat: 39 },
  { name: 'Wiener Würstchen', aliases: ['wiener würstchen', 'wienerwurst', 'wiener'], portionGrams: 90, portionLabel: '1 Würstchen', kcal: 290, protein: 12, carbs: 1, fat: 26 },

  // Vegetables
  { name: 'Tomate', aliases: ['tomaten', 'tomate'], portionGrams: 100, portionLabel: '1 mittelgroße Tomate', kcal: 18, protein: 0.9, carbs: 3.9, fat: 0.2 },
  { name: 'Gurke', aliases: ['gurke', 'gurken'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 15, protein: 0.7, carbs: 3.6, fat: 0.1 },
  { name: 'Paprika', aliases: ['paprika', 'paprikaschote'], portionGrams: 120, portionLabel: '1 Paprika', kcal: 31, protein: 1, carbs: 6, fat: 0.3 },
  { name: 'Brokkoli', aliases: ['brokkoli', 'broccoli'], portionGrams: 150, portionLabel: 'übliche Beilagenportion', kcal: 34, protein: 2.8, carbs: 6.6, fat: 0.4 },
  { name: 'Blumenkohl', aliases: ['blumenkohl'], portionGrams: 150, portionLabel: 'übliche Beilagenportion', kcal: 25, protein: 1.9, carbs: 5, fat: 0.3 },
  { name: 'Karotte', aliases: ['karotten', 'karotte', 'möhren', 'moehren', 'möhre', 'moehre'], portionGrams: 80, portionLabel: '1 mittelgroße Karotte', kcal: 41, protein: 0.9, carbs: 9.6, fat: 0.2 },
  { name: 'Salat', aliases: ['salat', 'blattsalat', 'kopfsalat'], portionGrams: 50, portionLabel: 'kleine Handvoll', kcal: 15, protein: 1.4, carbs: 2.9, fat: 0.2 },
  { name: 'Spinat', aliases: ['spinat'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 23, protein: 2.9, carbs: 3.6, fat: 0.4 },
  { name: 'Zucchini', aliases: ['zucchini'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 17, protein: 1.2, carbs: 3.1, fat: 0.3 },
  { name: 'Champignons', aliases: ['champignons', 'champignon', 'pilze', 'pilz'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 22, protein: 3.1, carbs: 3.3, fat: 0.3 },
  { name: 'Zwiebel', aliases: ['zwiebeln', 'zwiebel'], portionGrams: 40, portionLabel: '1 kleine Zwiebel', kcal: 40, protein: 1.1, carbs: 9.3, fat: 0.1 },
  { name: 'Mais', aliases: ['mais', 'maiskörner', 'maiskoerner'], portionGrams: 50, portionLabel: 'kleine Portion', kcal: 86, protein: 3.3, carbs: 19, fat: 1.2 },
  { name: 'Erbsen', aliases: ['erbsen', 'erbse'], portionGrams: 80, portionLabel: 'kleine Portion', kcal: 81, protein: 5.4, carbs: 14, fat: 0.4 },
  { name: 'Avocado', aliases: ['avocado', 'avocados'], portionGrams: 70, portionLabel: '½ mittelgroße Avocado', kcal: 160, protein: 2, carbs: 8.5, fat: 14.7 },

  // Oils, sauces and spreads
  { name: 'Olivenöl', aliases: ['olivenöl', 'olivenoel'], portionGrams: 10, portionLabel: '1 kleiner Esslöffel', kcal: 884, protein: 0, carbs: 0, fat: 100, density: 0.92, unitGrams: { tablespoon: 13.5, teaspoon: 4.5 } },
  { name: 'Rapsöl', aliases: ['rapsöl', 'rapsoel', 'sonnenblumenöl', 'sonnenblumenoel'], portionGrams: 10, portionLabel: '1 kleiner Esslöffel', kcal: 884, protein: 0, carbs: 0, fat: 100, density: 0.92, unitGrams: { tablespoon: 13.5, teaspoon: 4.5 } },
  { name: 'Butter', aliases: ['butter'], portionGrams: 10, portionLabel: 'kleine Portion', kcal: 744, protein: 0.7, carbs: 0.6, fat: 82, unitGrams: { teaspoon: 5, tablespoon: 15 } },
  { name: 'Margarine', aliases: ['margarine'], portionGrams: 10, portionLabel: 'kleine Portion', kcal: 720, protein: 0.2, carbs: 0.5, fat: 80 },
  { name: 'Tomatensoße', aliases: ['tomatensoße', 'tomatensosse', 'tomatensauce', 'passata'], portionGrams: 100, portionLabel: 'kleine Kelle', kcal: 45, protein: 1.5, carbs: 7, fat: 1 },
  { name: 'Pesto', aliases: ['pesto', 'pesto verde', 'pesto rosso'], portionGrams: 20, portionLabel: '1 Esslöffel', kcal: 450, protein: 5, carbs: 8, fat: 43, unitGrams: { tablespoon: 18, teaspoon: 6 } },
  { name: 'Ketchup', aliases: ['ketchup'], portionGrams: 15, portionLabel: '1 Esslöffel', kcal: 110, protein: 1.3, carbs: 25, fat: 0.2, unitGrams: { tablespoon: 15, teaspoon: 5 } },
  { name: 'Mayonnaise', aliases: ['mayonnaise', 'mayo'], portionGrams: 15, portionLabel: '1 Esslöffel', kcal: 680, protein: 1, carbs: 1, fat: 75, unitGrams: { tablespoon: 15, teaspoon: 5 } },
  { name: 'Soße (allgemein)', aliases: ['soße', 'sosse', 'sauce'], portionGrams: 30, portionLabel: 'kleine Portion Soße', kcal: 100, protein: 2, carbs: 10, fat: 5 },
  { name: 'Salatdressing', aliases: ['salatdressing', 'dressing'], portionGrams: 25, portionLabel: 'kleine Portion', kcal: 250, protein: 1, carbs: 8, fat: 24 },
  { name: 'Sojasauce', aliases: ['sojasauce', 'sojasoße', 'sojasosse'], portionGrams: 15, portionLabel: '1 Esslöffel', kcal: 53, protein: 8, carbs: 5, fat: 0, unitGrams: { tablespoon: 15, teaspoon: 5 } },
  { name: 'Teriyaki-Sauce', aliases: ['teriyaki sauce', 'teriyakisauce', 'teriyaki soße', 'teriyaki sosse'], portionGrams: 20, portionLabel: 'kleine Portion', kcal: 90, protein: 3, carbs: 18, fat: 0.5, unitGrams: { tablespoon: 18, teaspoon: 6 } },
  { name: 'Erdnussbutter', aliases: ['erdnussbutter', 'peanut butter'], portionGrams: 15, portionLabel: '1 Esslöffel', kcal: 588, protein: 25, carbs: 20, fat: 50, unitGrams: { tablespoon: 16, teaspoon: 5 } },
  { name: 'Honig', aliases: ['honig'], portionGrams: 10, portionLabel: '1 Teelöffel', kcal: 304, protein: 0.3, carbs: 82.4, fat: 0, unitGrams: { tablespoon: 21, teaspoon: 7 } },
  { name: 'Zucker', aliases: ['zucker', 'rohrzucker', 'brauner zucker'], portionGrams: 4, portionLabel: '1 Teelöffel', kcal: 400, protein: 0, carbs: 100, fat: 0, unitGrams: { teaspoon: 4, tablespoon: 12 } },
  { name: 'Agavendicksaft', aliases: ['agavendicksaft', 'agavensirup'], portionGrams: 10, portionLabel: '1 Teelöffel', kcal: 310, protein: 0, carbs: 76, fat: 0, unitGrams: { teaspoon: 7, tablespoon: 21 } },

  // Nuts, seeds and snacks
  { name: 'Mandeln', aliases: ['mandeln', 'mandel'], portionGrams: 25, portionLabel: 'kleine Handvoll', kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9, unitGrams: { handful: 25 } },
  { name: 'Chiasamen', aliases: ['chiasamen', 'chia samen', 'chia'], portionGrams: 10, portionLabel: '1 Esslöffel', kcal: 486, protein: 17, carbs: 42, fat: 31, unitGrams: { tablespoon: 12, teaspoon: 4 } },
  { name: 'Leinsamen', aliases: ['leinsamen', 'leinsaat'], portionGrams: 10, portionLabel: '1 Esslöffel', kcal: 534, protein: 18, carbs: 29, fat: 42, unitGrams: { tablespoon: 10, teaspoon: 3 } },
  { name: 'Walnüsse', aliases: ['walnüssen', 'walnüße', 'walnüsse', 'walnuesse', 'walnuss'], portionGrams: 25, portionLabel: 'kleine Handvoll', kcal: 654, protein: 15, carbs: 14, fat: 65, unitGrams: { handful: 25 } },
  { name: 'Cashews', aliases: ['cashews', 'cashewkerne', 'cashew'], portionGrams: 25, portionLabel: 'kleine Handvoll', kcal: 553, protein: 18, carbs: 30, fat: 44, unitGrams: { handful: 25 } },
  { name: 'Whey-Protein', aliases: ['whey protein', 'whey', 'proteinpulver', 'eiweißpulver', 'eiweisspulver'], portionGrams: 30, portionLabel: '1 Messlöffel', kcal: 400, protein: 80, carbs: 8, fat: 6, unitGrams: { scoop: 30 } },
  { name: 'Proteinshake', aliases: ['proteinshake', 'eiweißshake', 'eiweissshake'], portionGrams: 300, portionLabel: '1 Shake', kcal: 75, protein: 10, carbs: 5, fat: 1.5, density: 1.02 },
  { name: 'Proteinriegel', aliases: ['proteinriegel', 'protein bar'], portionGrams: 55, portionLabel: '1 Riegel', kcal: 350, protein: 30, carbs: 35, fat: 12 },
  { name: 'Schokolade', aliases: ['schokolade', 'vollmilchschokolade', 'zartbitterschokolade'], portionGrams: 25, portionLabel: 'ein paar Stücke', kcal: 540, protein: 7, carbs: 59, fat: 31, unitGrams: { slice: 5 } },
  { name: 'Chips', aliases: ['chips', 'kartoffelchips'], portionGrams: 30, portionLabel: 'kleine Schüssel', kcal: 535, protein: 6, carbs: 50, fat: 34 },
  { name: 'Keks', aliases: ['kekse', 'keks', 'plätzchen', 'plaetzchen'], portionGrams: 15, portionLabel: '1 Keks', kcal: 480, protein: 6, carbs: 68, fat: 21 },
  { name: 'Erdnüsse', aliases: ['erdnüssen', 'erdnüsse', 'erdnuesse', 'erdnuss'], portionGrams: 25, portionLabel: 'kleine Handvoll', kcal: 567, protein: 26, carbs: 16, fat: 49, unitGrams: { handful: 25 } },

  // Common ingredients and everyday foods added for broader free-text coverage
  { name: 'Beeren (gemischt)', aliases: ['beeren', 'waldbeeren', 'beerenmix', 'beerenmischung'], portionGrams: 100, portionLabel: 'kleine Handvoll', kcal: 50, protein: 1, carbs: 10, fat: 0.5 },
  { name: 'Obst (gemischt)', aliases: ['obst', 'früchte', 'fruechte', 'obstsalat'], portionGrams: 120, portionLabel: 'kleine Portion', kcal: 55, protein: 0.7, carbs: 13, fat: 0.3 },
  { name: 'Gemüse (gemischt)', aliases: ['gemüse', 'gemuese', 'gemüsemix', 'gemuesemix'], portionGrams: 150, portionLabel: 'übliche Beilagenportion', kcal: 35, protein: 2, carbs: 6, fat: 0.4 },
  { name: 'Linsen (gekocht)', aliases: ['linsen', 'linse'], portionGrams: 150, portionLabel: 'übliche Portion, gekocht', kcal: 116, protein: 9, carbs: 20, fat: 0.4 },
  { name: 'Kichererbsen', aliases: ['kichererbsen', 'kichererbse'], portionGrams: 100, portionLabel: 'kleine Portion, abgetropft', kcal: 164, protein: 8.9, carbs: 27.4, fat: 2.6 },
  { name: 'Kidneybohnen', aliases: ['kidneybohnen', 'kidneybohne', 'rote bohnen'], portionGrams: 100, portionLabel: 'kleine Portion, abgetropft', kcal: 127, protein: 8.7, carbs: 22.8, fat: 0.5 },
  { name: 'Bohnen', aliases: ['bohnen', 'bohne', 'grüne bohnen', 'gruene bohnen'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 31, protein: 1.8, carbs: 7, fat: 0.2 },
  { name: 'Linsen-Bolognese', aliases: ['linsenbolognese'], portionGrams: 150, portionLabel: 'kleine Kelle', kcal: 115, protein: 6, carbs: 17, fat: 2.5 },
  { name: 'Edamame', aliases: ['edamame', 'edamamebohnen'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 121, protein: 12, carbs: 9, fat: 5 },
  { name: 'Bolognese-Soße', aliases: ['bolognese', 'bolognesesauce', 'bolognesesoße', 'bolognesesosse'], portionGrams: 150, portionLabel: 'kleine Kelle', kcal: 120, protein: 7, carbs: 8, fat: 6 },
  { name: 'Currysauce', aliases: ['currysauce', 'currysoße', 'currysosse', 'currysauce'], portionGrams: 100, portionLabel: 'kleine Kelle', kcal: 130, protein: 3, carbs: 12, fat: 8 },
  { name: 'Hummus', aliases: ['hummus'], portionGrams: 30, portionLabel: '2 Esslöffel', kcal: 240, protein: 8, carbs: 14, fat: 17, unitGrams: { tablespoon: 15 } },
  { name: 'Falafel', aliases: ['falafel'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 330, protein: 13, carbs: 32, fat: 17 },
  { name: 'Gnocchi', aliases: ['gnocchi'], portionGrams: 180, portionLabel: 'übliche Portion', kcal: 160, protein: 4, carbs: 33, fat: 1 },
  { name: 'Spätzle', aliases: ['spätzle', 'spaetzle'], portionGrams: 180, portionLabel: 'übliche Portion, gekocht', kcal: 150, protein: 5, carbs: 28, fat: 2 },
  { name: 'Kartoffelpüree', aliases: ['kartoffelpüree', 'kartoffelpueree', 'kartoffelbrei', 'püree', 'pueree'], portionGrams: 180, portionLabel: 'übliche Beilagenportion', kcal: 110, protein: 2.5, carbs: 17, fat: 3.5 },
  { name: 'Suppe (gemischt)', aliases: ['suppe', 'suppenportion'], portionGrams: 300, portionLabel: '1 Teller', kcal: 55, protein: 2.5, carbs: 7, fat: 1.5, density: 1.0, unitGrams: { bowl: 300, cup: 250 } },
  { name: 'Tomatensuppe', aliases: ['tomatensuppe'], portionGrams: 300, portionLabel: '1 Teller', kcal: 40, protein: 1.5, carbs: 6, fat: 1, density: 1.0, unitGrams: { bowl: 300 } },
  { name: 'Linsensuppe', aliases: ['linsensuppe'], portionGrams: 300, portionLabel: '1 Teller', kcal: 75, protein: 4, carbs: 11, fat: 1.5, density: 1.0, unitGrams: { bowl: 300 } },
    { name: 'Milchreis', aliases: ['milchreis'], portionGrams: 200, portionLabel: '1 Schale', kcal: 120, protein: 3, carbs: 22, fat: 2.5, unitGrams: { bowl: 200 } },
  { name: 'Pudding', aliases: ['pudding', 'schokopudding', 'vanillepudding'], portionGrams: 150, portionLabel: '1 Schale', kcal: 120, protein: 3, carbs: 20, fat: 3 },
  { name: 'Skyr-Fruchtjoghurt', aliases: ['fruchtskyr', 'skyr erdbeere', 'skyr vanille'], portionGrams: 150, portionLabel: 'kleiner Becher', kcal: 85, protein: 9, carbs: 9, fat: 0.5 },
  { name: 'Brezel', aliases: ['brezeln', 'brezel', 'brezen', 'laugenbrezel'], portionGrams: 85, portionLabel: '1 Brezel', kcal: 310, protein: 9, carbs: 61, fat: 3.5 },
  { name: 'Bagel', aliases: ['bagel', 'bagels'], portionGrams: 95, portionLabel: '1 Bagel', kcal: 270, protein: 10, carbs: 52, fat: 2 },
  { name: 'Marmelade', aliases: ['marmelade', 'konfitüre', 'konfituere'], portionGrams: 20, portionLabel: '1 Esslöffel', kcal: 250, protein: 0.4, carbs: 60, fat: 0.1, unitGrams: { tablespoon: 20, teaspoon: 7 } },
  { name: 'Nutella / Nuss-Nougat-Creme', aliases: ['nutella', 'nuss nougat creme', 'nuss-nougat-creme'], portionGrams: 15, portionLabel: '1 Teelöffel', kcal: 539, protein: 6.3, carbs: 57.5, fat: 31, unitGrams: { tablespoon: 18, teaspoon: 6 } },
  { name: 'Reibekuchen', aliases: ['reibekuchen', 'kartoffelpuffer'], portionGrams: 100, portionLabel: '1 Stück / kleine Portion', kcal: 190, protein: 3, carbs: 25, fat: 8 },
  { name: 'Dönerfleisch', aliases: ['dönerfleisch', 'doenerfleisch'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 220, protein: 20, carbs: 3, fat: 14 },
  { name: 'Sushi', aliases: ['sushi', 'maki', 'nigiri'], portionGrams: 200, portionLabel: 'kleine gemischte Portion', kcal: 150, protein: 6, carbs: 30, fat: 1.5 },
  { name: 'Nüsse (gemischt)', aliases: ['nüsse', 'nuesse', 'nüssen', 'nussmix', 'nussmischung'], portionGrams: 25, portionLabel: 'kleine Handvoll', kcal: 600, protein: 18, carbs: 18, fat: 54, unitGrams: { handful: 25 } },
  { name: 'Edamer', aliases: ['edamer'], portionGrams: 25, portionLabel: '1 Scheibe', kcal: 350, protein: 25, carbs: 0.5, fat: 25, unitGrams: { slice: 25 } },
  { name: 'Fischstäbchen', aliases: ['fischstäbchen', 'fischstaebchen'], portionGrams: 100, portionLabel: '2 Stück', kcal: 220, protein: 12, carbs: 20, fat: 10 },
  { name: 'Schnitzel', aliases: ['schnitzel', 'hähnchenschnitzel', 'haehnchenschnitzel'], portionGrams: 150, portionLabel: '1 mittelgroßes Schnitzel', kcal: 240, protein: 23, carbs: 12, fat: 11 },
  { name: 'Frikadelle', aliases: ['frikadellen', 'frikadelle', 'bulette', 'fleischpflanzerl'], portionGrams: 100, portionLabel: '1 Frikadelle', kcal: 250, protein: 16, carbs: 8, fat: 17 },
  { name: 'Chicken Nuggets', aliases: ['chicken nuggets', 'hähnchennuggets', 'haehnchennuggets', 'nuggets'], portionGrams: 120, portionLabel: 'kleine Portion', kcal: 265, protein: 15, carbs: 19, fat: 14 },
  { name: 'Croissant', aliases: ['croissant', 'croissants', 'hörnchen', 'hoernchen'], portionGrams: 60, portionLabel: '1 Croissant', kcal: 406, protein: 8, carbs: 45, fat: 21 },
  { name: 'Muffin', aliases: ['muffin', 'muffins'], portionGrams: 80, portionLabel: '1 Muffin', kcal: 380, protein: 6, carbs: 50, fat: 17 },
  { name: 'Pfannkuchen', aliases: ['pfannkuchen', 'pfannkuchens', 'palatschinken', 'pancake', 'pancakes'], portionGrams: 100, portionLabel: '1 mittelgroßer Pfannkuchen', kcal: 220, protein: 6, carbs: 28, fat: 9 },
  { name: 'Orangensaft', aliases: ['orangensaft', 'o-saft'], portionGrams: 200, portionLabel: '1 Glas', kcal: 45, protein: 0.7, carbs: 10, fat: 0.2, density: 1.04, unitGrams: { cup: 200 } },
  { name: 'Apfelsaft', aliases: ['apfelsaft'], portionGrams: 200, portionLabel: '1 Glas', kcal: 46, protein: 0.1, carbs: 11, fat: 0.1, density: 1.04, unitGrams: { cup: 200 } },
  { name: 'Apfelschorle', aliases: ['apfelschorle'], portionGrams: 250, portionLabel: '1 Glas', kcal: 25, protein: 0, carbs: 6, fat: 0, density: 1.01, unitGrams: { cup: 250 } },
  { name: 'Cola', aliases: ['cola', 'pepsi'], portionGrams: 250, portionLabel: '1 Glas', kcal: 42, protein: 0, carbs: 10.6, fat: 0, density: 1.04, unitGrams: { cup: 250 } },
  { name: 'Cola Zero / Light', aliases: ['coca cola zero', 'coca-cola zero', 'cola zero', 'zero cola', 'coke zero', 'pepsi max', 'cola light', 'coke light'], portionGrams: 250, portionLabel: '1 Glas', kcal: 0.3, protein: 0, carbs: 0, fat: 0, density: 1.04, unitGrams: { cup: 250 } },
  { name: 'Kaffee (schwarz)', aliases: ['kaffee', 'schwarzer kaffee', 'americano'], portionGrams: 200, portionLabel: '1 Tasse', kcal: 2, protein: 0.1, carbs: 0, fat: 0, density: 1, unitGrams: { cup: 200 } },
  { name: 'Espresso', aliases: ['espresso'], portionGrams: 30, portionLabel: '1 Espresso', kcal: 2, protein: 0.1, carbs: 0, fat: 0, density: 1, unitGrams: { cup: 30 } },
  { name: 'Tee (ungesüßt)', aliases: ['schwarzer tee', 'grüner tee', 'gruener tee', 'früchtetee', 'fruechtetee', 'kräutertee', 'kraeutertee', 'tee'], portionGrams: 200, portionLabel: '1 Tasse', kcal: 1, protein: 0, carbs: 0.2, fat: 0, density: 1, unitGrams: { cup: 200 } },
  { name: 'Cappuccino', aliases: ['cappuccino', 'capuccino'], portionGrams: 180, portionLabel: '1 Tasse', kcal: 45, protein: 2.5, carbs: 4, fat: 2, density: 1.02, unitGrams: { cup: 180 } },
  { name: 'Latte Macchiato', aliases: ['latte macchiato', 'latte'], portionGrams: 250, portionLabel: '1 Glas', kcal: 55, protein: 3, carbs: 5, fat: 2.5, density: 1.02, unitGrams: { cup: 250 } },
  { name: 'Kakao', aliases: ['kakao', 'heiße schokolade', 'heisse schokolade'], portionGrams: 200, portionLabel: '1 Tasse', kcal: 80, protein: 3.5, carbs: 11, fat: 2.5, density: 1.03, unitGrams: { cup: 200 } },
  { name: 'Eistee', aliases: ['eistee'], portionGrams: 250, portionLabel: '1 Glas', kcal: 25, protein: 0, carbs: 6, fat: 0, density: 1.02, unitGrams: { cup: 250 } },
  { name: 'Limonade', aliases: ['limonade', 'fanta', 'sprite'], portionGrams: 250, portionLabel: '1 Glas', kcal: 40, protein: 0, carbs: 10, fat: 0, density: 1.04, unitGrams: { cup: 250 } },
  { name: 'Rinderhackfleisch', aliases: ['rinderhack', 'rinderhackfleisch', 'hack vom rind'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 250, protein: 20, carbs: 0, fat: 19 },
  { name: 'Hähnchenbrustfilet', aliases: ['hähnchenbrustfilet', 'haehnchenbrustfilet', 'hähnchenfilet', 'haehnchenfilet'], portionGrams: 150, portionLabel: '1 Filetportion', kcal: 165, protein: 31, carbs: 0, fat: 3.6 },
  { name: 'Räuchertofu', aliases: ['räuchertofu', 'raeuchertofu'], portionGrams: 125, portionLabel: 'übliche Portion', kcal: 175, protein: 18, carbs: 2, fat: 12 },
  { name: 'Feldsalat', aliases: ['feldsalat'], portionGrams: 50, portionLabel: 'kleine Handvoll', kcal: 21, protein: 2, carbs: 3, fat: 0.4 },
  { name: 'Rucola', aliases: ['rucola', 'rauke'], portionGrams: 30, portionLabel: 'kleine Handvoll', kcal: 25, protein: 2.6, carbs: 3.7, fat: 0.7 },
  { name: 'Apfelmus', aliases: ['apfelmus', 'apfelkompott'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 75, protein: 0.2, carbs: 18, fat: 0.1 },
  { name: 'Bananenbrot', aliases: ['bananenbrot', 'banana bread'], portionGrams: 70, portionLabel: '1 Scheibe', kcal: 320, protein: 5, carbs: 50, fat: 11 },
  { name: 'Fischbrötchen', aliases: ['fischbrötchen', 'fischbroetchen', 'matjesbrötchen', 'matjesbroetchen'], portionGrams: 180, portionLabel: '1 belegtes Brötchen', kcal: 220, protein: 12, carbs: 28, fat: 7 },
  { name: 'Maultaschen', aliases: ['maultaschen', 'maultasche'], portionGrams: 200, portionLabel: 'übliche Portion', kcal: 210, protein: 9, carbs: 25, fat: 8 },
  { name: 'Ravioli', aliases: ['ravioli'], portionGrams: 200, portionLabel: 'übliche Portion', kcal: 170, protein: 6, carbs: 27, fat: 4 },
  { name: 'Tortellini', aliases: ['tortellini', 'tortellino'], portionGrams: 200, portionLabel: 'übliche Portion', kcal: 250, protein: 10, carbs: 32, fat: 9 },
  { name: 'Ramen', aliases: ['ramen', 'ramen noodles'], portionGrams: 450, portionLabel: '1 Schüssel', kcal: 90, protein: 4, carbs: 12, fat: 3 },
  { name: 'Burrito', aliases: ['burrito', 'burritos'], portionGrams: 300, portionLabel: '1 Burrito', kcal: 190, protein: 8, carbs: 25, fat: 7 },
  { name: 'Tacos', aliases: ['tacos', 'taco'], portionGrams: 180, portionLabel: '2 kleine Tacos', kcal: 210, protein: 9, carbs: 23, fat: 9 },
  { name: 'Gyros', aliases: ['gyros', 'gyrosfleisch'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 230, protein: 20, carbs: 2, fat: 16 },
  { name: 'Shakshuka', aliases: ['shakshuka'], portionGrams: 300, portionLabel: '1 Portion', kcal: 100, protein: 6, carbs: 8, fat: 5 },
  { name: 'Zaziki', aliases: ['zaziki', 'tzatziki', 'tsatsiki'], portionGrams: 40, portionLabel: 'kleine Portion', kcal: 120, protein: 4, carbs: 4, fat: 9 },

  // Additional frequently reported foods and prepared dishes
  { name: 'Räucherlachs', aliases: ['räucherlachs', 'raeucherlachs', 'geräucherter lachs', 'geraeucherter lachs', 'stremellachs'], portionGrams: 50, portionLabel: 'kleine Portion', kcal: 117, protein: 18.3, carbs: 0, fat: 4.3 },
  { name: 'Forelle', aliases: ['forelle', 'forellenfilet'], portionGrams: 150, portionLabel: '1 Filet', kcal: 148, protein: 20.7, carbs: 0, fat: 6.6 },
  { name: 'Sardinen', aliases: ['sardinen', 'sardine'], portionGrams: 90, portionLabel: 'kleine Dose / Portion', kcal: 208, protein: 24.6, carbs: 0, fat: 11.5 },
  { name: 'Bratwurst', aliases: ['bratwurst', 'bratwürste', 'bratwuerste', 'rostbratwurst'], portionGrams: 100, portionLabel: '1 Bratwurst', kcal: 280, protein: 13, carbs: 1, fat: 25 },
  { name: 'Bockwurst', aliases: ['bockwurst', 'bockwürste', 'bockwuerste'], portionGrams: 100, portionLabel: '1 Bockwurst', kcal: 280, protein: 12, carbs: 2, fat: 25 },
  { name: 'Leberkäse', aliases: ['leberkäse', 'leberkaese', 'fleischkäse', 'fleischkaese'], portionGrams: 100, portionLabel: '1 Scheibe', kcal: 280, protein: 12, carbs: 2, fat: 25 },
  { name: 'Currywurst', aliases: ['currywurst', 'curry wurst'], portionGrams: 250, portionLabel: '1 Portion ohne Pommes', kcal: 220, protein: 10, carbs: 8, fat: 16 },
  { name: 'Lasagne', aliases: ['lasagne', 'lasagna'], portionGrams: 300, portionLabel: '1 übliche Portion', kcal: 150, protein: 8, carbs: 14, fat: 7 },
  { name: 'Burger', aliases: ['burger', 'hamburger', 'cheeseburger'], portionGrams: 240, portionLabel: '1 Burger', kcal: 250, protein: 13, carbs: 24, fat: 11 },
  { name: 'Käsebrötchen', aliases: ['käsebrötchen', 'kaesebroetchen', 'käse brotchen', 'kaese broetchen'], portionGrams: 110, portionLabel: '1 belegtes Brötchen', kcal: 300, protein: 12, carbs: 43, fat: 9 },
  { name: 'Laugenstange', aliases: ['laugenstange', 'laugenstangen'], portionGrams: 90, portionLabel: '1 Laugenstange', kcal: 300, protein: 9, carbs: 57, fat: 3 },
  { name: 'Laugenbrötchen', aliases: ['laugenbrötchen', 'laugenbroetchen', 'laugensemmel'], portionGrams: 65, portionLabel: '1 Laugenbrötchen', kcal: 280, protein: 9, carbs: 54, fat: 2 },
  { name: 'Kartoffelsalat', aliases: ['kartoffelsalat'], portionGrams: 150, portionLabel: 'kleine Beilagenportion', kcal: 140, protein: 2.5, carbs: 16, fat: 7 },
  { name: 'Nudelsalat', aliases: ['nudelsalat', 'pasta salat'], portionGrams: 150, portionLabel: 'kleine Beilagenportion', kcal: 190, protein: 5, carbs: 25, fat: 8 },
  { name: 'Kartoffelgratin', aliases: ['kartoffelgratin', 'gratin dauphinois'], portionGrams: 180, portionLabel: 'übliche Beilagenportion', kcal: 130, protein: 3, carbs: 15, fat: 6 },
  { name: 'Bratkartoffeln', aliases: ['bratkartoffeln', 'bratkartoffel'], portionGrams: 180, portionLabel: 'übliche Beilagenportion', kcal: 160, protein: 2.5, carbs: 25, fat: 5 },
  { name: 'Knoblauchsoße', aliases: ['knoblauchsoße', 'knoblauchsosse', 'knoblauchsauce', 'knoblauch sauce'], portionGrams: 30, portionLabel: 'kleine Portion', kcal: 250, protein: 3, carbs: 5, fat: 24 },
  { name: 'Rote Bete', aliases: ['rote bete', 'rote beete', 'rotebeten', 'rotebeete'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 43, protein: 1.6, carbs: 10, fat: 0.2 },
  { name: 'Aubergine', aliases: ['aubergine', 'auberginen'], portionGrams: 100, portionLabel: 'kleine Portion', kcal: 25, protein: 1, carbs: 6, fat: 0.2 },
  { name: 'Rosenkohl', aliases: ['rosenkohl'], portionGrams: 150, portionLabel: 'übliche Beilagenportion', kcal: 43, protein: 3.4, carbs: 9, fat: 0.3 },
  { name: 'Spargel', aliases: ['spargel', 'spargelstangen'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 20, protein: 2.2, carbs: 3.9, fat: 0.1 },
  { name: 'Kürbis', aliases: ['kürbis', 'kuerbis', 'hokaido', 'hokkaido'], portionGrams: 150, portionLabel: 'übliche Portion', kcal: 26, protein: 1, carbs: 6.5, fat: 0.1 },
  { name: 'Knäckebrot', aliases: ['knäckebrot', 'knackebrot'], portionGrams: 12, portionLabel: '1 Scheibe', kcal: 350, protein: 10, carbs: 65, fat: 2 },
  { name: 'Reiswaffel mit Schokolade', aliases: ['schoko reiswaffel', 'reiswaffel schokolade'], portionGrams: 20, portionLabel: '1 Stück', kcal: 480, protein: 6, carbs: 70, fat: 18 },
];

const STOP_WORDS = new Set((`
  ich du er sie es wir ihr hatte habe hatten gegessen getrunken esse trinke heute gerade eben gab gabs war waren bin bist sind seid später spaeter sowie
  zum zur beim vom von mit und dazu noch plus etwas ein eine einen einem einer eines der die das den dem des
  auf in im an am aus für fuer als nach vor über ueber unter ohne dazu danach davor danach
  frisch frische frischer frisches natur normal bio light zero fettarm mager proteinreich
  ungefähr ungefaehr ca circa etwa circa mal x stück stueck stücke stuecke stk portion portionen
  gramm gram milliliter liter kilo kilogramm g kg ml l el esslöffel essloeffel tl teelöffel teeloeffel
  scheibe scheiben becher glas gläser glaeser handvoll tasse schüssel schuessel dose packung messlöffel messloeffel scoop
  gekocht gekochte gekochter gekochtes gekocht gebraten gebratene gebratener gebratenes gegrillt gegrillte
  gedünstet geduenstet roh rohe roher rohe paniert panierte paniertes klein kleine kleiner kleines
  mittel mittelgroß mittelgrosse mittelgroße mittelgroßer mittelgrossen gross groß große grosse grosser
  großartig warm kalt kalte kalter kalt kaltgestellt hausgemacht selbstgemacht selbstgemachte selbstgemachter
  portion frühstück fruehstueck mittagessen abendessen snack morgen mittags abends bowl
  zwei drei vier fünf fuenf sechs sieben acht neun zehn paar
  lecker bisschen wenig mehr ungefähr ungefaehr ca.
  salz pfeffer gewürz gewürze gewuerz gewuerze kräuter kraeuter oregano basilikum zimt currygewürz currygewuerz
  wasser mineralwasser sprudel leitungswasser
  vanille vanilla schoko schokogeschmack schokoladegeschmack erdbeergeschmack bananengeschmack geschmack aromatisiert
  abgetropft abgetropfte abgetropfter abgetropftes entwässert entwaessert ohne schale essbar
  ofenpfanne pfanne topf teller schale schälchen schaelchen gerieben geriebener
  zum beispiel namens marke hausmarke original high highprotein belegt belegte belegter belegtes belegten belegen
  arla ehrmann müller mueller milbona alpro oatly weihenstephan lidl aldi ja rewe
  rote roter roten rot grüne gruene grüner gruener grünen gruenen gelbe gelber gelben gelb
  weiße weisse weiß weiss schwarzer schwarze schwarzen schwarz braune brauner braunen braun
  frischem frische frischen frischer frischgemacht aufgeschnitten aufschnitt gewürzt gewuerzt
  reif reife reifer reifes reifen roh rohe roher rohes roten rote roter grüne gruenen gruenes grüner
  gelbe gelber gelbes gelben frisch frischeste gedünstete geduenstete gebackene gebackenes
  süßstoff suessstoff stevia süssungsmittel suessungsmittel
  esn layenberger barebells foodspring more nutrition optimum nutrition dm rossmann
  zerkleinert geschnittene geschnitten geschnittenes gewürfelt gewuerfelt gewuerfelte
`).trim().split(/\s+/));

const QUANTITY_PATTERN = String.raw`(?:ein\s+paar|eine?\s+halbe[nr]?|einen\s+halben|ein\s+halbes|halbe[nr]?|halb(?:e|en|es)?|\d+\s*\/\s*\d+|[½¼¾]|\d+(?:[.,]\d+)?|einen?|eine|einem|einer|zwei|drei|vier|fünf|fuenf|sechs|sieben|acht|neun|zehn|paar)`;
const UNIT_PATTERN = String.raw`(?:kilogramm|milliliter|esslöffel|essloeffel|teelöffel|teeloeffel|messlöffel|messloeffel|löffel|loeffel|gramm|liter|portion(?:en)?|scheiben?|stücke?|stuecke?|stk\.?|becher|gläser|glaeser|glas|handvoll|schüssel|schuessel|schüsseln|schuesseln|teller|schalen?|schale|tassen?|tasse|dose(?:n)?|packung(?:en)?|scoop|(?:kg|ml|g|l|el|tl|x|×)(?![\p{L}]))`;
const EXPLICIT_MASS_UNITS = new Set(['g', 'gramm', 'kg', 'kilogramm', 'ml', 'milliliter', 'l', 'liter']);
const WORD_QUANTITIES: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4,
  fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  paar: 2, 'ein paar': 2, halb: 0.5, halbe: 0.5, halben: 0.5, halbes: 0.5,
  'eine halbe': 0.5, 'einen halben': 0.5, 'ein halbes': 0.5,
};
const SIZE_MULTIPLIERS: Record<string, number> = {
  klein: 0.75, kleine: 0.75, kleiner: 0.75, kleines: 0.75,
  groß: 1.5, grosse: 1.5, große: 1.5, grosser: 1.5, großer: 1.5,
  mittel: 1, mittelgroß: 1, mittelgroße: 1,
};

function escapeRegExp(value: string) {
  return value.split(/[\s-]+/).filter(Boolean).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]+');
}

function aliasVariants(alias: string): string[] {
  const variants = new Set([alias]);
  variants.add(alias.replace(/ß/giu, 'ss').replace(/ä/giu, 'ae').replace(/ö/giu, 'oe').replace(/ü/giu, 'ue'));
  variants.add(alias.replace(/ß/giu, 'ss').replace(/ä/giu, 'a').replace(/ö/giu, 'o').replace(/ü/giu, 'u'));
  return [...variants];
}

function parseQuantity(raw: string | undefined): number | null {
  if (!raw) return null;
  const normalized = raw.toLocaleLowerCase('de-DE').replace(/\s+/g, ' ').trim();
  if (WORD_QUANTITIES[normalized] != null) return WORD_QUANTITIES[normalized];
  if (normalized === '½') return 0.5;
  if (normalized === '¼') return 0.25;
  if (normalized === '¾') return 0.75;
  if (/^\d+\s*\/\s*\d+$/.test(normalized)) {
    const [numerator, denominator] = normalized.split('/').map(Number);
    return denominator > 0 ? numerator / denominator : null;
  }
  const value = Number(normalized.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function normalizeUnit(unit: string | undefined): string | null {
  if (!unit) return null;
  const value = unit.toLocaleLowerCase('de-DE').replace(/\./g, '');
  const aliases: Record<string, string> = {
    kilogramm: 'kg', gramm: 'g', gram: 'g', milliliter: 'ml', liter: 'l',
    esslöffel: 'el', essloeffel: 'el', teelöffel: 'tl', teeloeffel: 'tl',
    messlöffel: 'scoop', messloeffel: 'scoop', löffel: 'el', loeffel: 'el', stück: 'stk', stueck: 'stk',
    stücke: 'stk', stuecke: 'stk', scheiben: 'scheibe', portionen: 'portion',
    gläser: 'glas', glaeser: 'glas', dosen: 'dose', packungen: 'packung', teller: 'teller', tassen: 'tasse', schale: 'schale', schalen: 'schalen', schüsseln: 'schüssel', schuesseln: 'schuessel',
  };
  return aliases[value] ?? value;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

export function recalculateMealComponent(component: MealEstimateComponent, grams: number): MealEstimateComponent {
  const safeGrams = Number.isFinite(grams) ? Math.max(0, Math.min(3000, grams)) : 0;
  const factor = safeGrams / 100;
  return {
    ...component,
    grams: safeGrams,
    portionDescription: 'manuell angepasst',
    portionWasEstimated: false,
    confidencePercent: Math.min(98, component.confidencePercent + (component.portionWasEstimated ? 5 : 0)),
    kcal: round1(component.kcalPer100g * factor),
    proteinG: round1(component.proteinPer100g * factor),
    carbsG: round1(component.carbsPer100g * factor),
    fatG: round1(component.fatPer100g * factor),
  };
}

export function summarizeMealEstimate(components: MealEstimateComponent[], unmatched: string[] = []): MealEstimate {
  const totalGrams = components.reduce((sum, component) => sum + component.grams, 0);
  const averageConfidence = totalGrams > 0
    ? components.reduce((sum, component) => sum + component.confidencePercent * component.grams, 0) / totalGrams
    : 0;
  const penalty = Math.min(35, unmatched.length * 10);
  const confidencePercent = Math.max(0, Math.min(99, Math.round(averageConfidence - penalty)));
  const confidenceLabel = confidencePercent >= 90
    ? 'Hohe Schätzsicherheit'
    : confidencePercent >= 80
      ? 'Gute Schätzsicherheit'
      : confidencePercent >= 65
        ? 'Grobe Orientierung'
        : 'Unsichere Schätzung';
  return {
    components,
    unmatched,
    confidencePercent,
    confidenceLabel,
    kcal: round1(components.reduce((sum, c) => sum + c.kcal, 0)),
    proteinG: round1(components.reduce((sum, c) => sum + c.proteinG, 0)),
    carbsG: round1(components.reduce((sum, c) => sum + c.carbsG, 0)),
    fatG: round1(components.reduce((sum, c) => sum + c.fatG, 0)),
  };
}

type QuantityMatch = { quantity: number | null; unit: string | null; size: number; start: number; end: number; description?: string };
type Candidate = {
  start: number;
  end: number;
  consumeStart: number;
  consumeEnd: number;
  reference: FoodReference;
  quantity: number | null;
  unit: string | null;
  sizeMultiplier: number;
  aliasLength: number;
  personal: boolean;
};

function getPrefixQuantity(text: string, aliasStart: number): QuantityMatch | null {
  const prefix = text.slice(Math.max(0, aliasStart - 64), aliasStart);
  const expression = new RegExp(
    String.raw`(?:^|[\s,;(+])(?:(?<quantity>${QUANTITY_PATTERN})\s*)?(?:(?<size>klein(?:e|er|es)?|groß(?:e|er|es)?|gross(?:e|er|es)?|mittel(?:groß(?:e)?|gross(?:e)?)?)\s*)?(?:(?<unit>${UNIT_PATTERN})\s*)?(?:(?<sizeAfter>klein(?:e|er|es)?|groß(?:e|er|es)?|gross(?:e|er|es)?|mittel(?:groß(?:e)?|gross(?:e)?)?)\s*)?(?:(?:reif(?:e|er|es|en)?|roh(?:e|er|es)?|frisch(?:e|er|es|en)?|rot(?:e|er|es|en)?|grün(?:e|er|es|en)?|gruen(?:e|er|es|en)?|gelb(?:e|er|es|en)?|gekocht(?:e|er|es)?|gebraten(?:e|er|es)?|gegrillt(?:e|er|es)?)\s*)?$`,
    'iu',
  );
  const match = expression.exec(prefix);
  if (!match?.groups) return null;
  const quantity = parseQuantity(match.groups.quantity);
  const unit = normalizeUnit(match.groups.unit);
  const sizeWord = (match.groups.size ?? match.groups.sizeAfter)?.toLocaleLowerCase('de-DE');
  const size = sizeWord ? (SIZE_MULTIPLIERS[sizeWord] ?? 1) : 1;
  if (quantity == null && !unit && !sizeWord && !match.groups.container) return null;
  const consumed = match[0].length;
  return {
    quantity,
    unit,
    size,
    start: Math.max(0, aliasStart - 64) + prefix.length - consumed,
    end: aliasStart,
    description: [match.groups.size, match.groups.container].filter(Boolean).join(' '),
  };
}

function getSuffixQuantity(text: string, aliasEnd: number): QuantityMatch | null {
  const suffix = text.slice(aliasEnd, aliasEnd + 40);
  const expression = new RegExp(
    String.raw`^\s*[,(:]?\s*(?:(?<xunit>x|×)\s*(?<xquantity>${QUANTITY_PATTERN})|(?<quantity>${QUANTITY_PATTERN})\s*(?<unit>${UNIT_PATTERN}))`,
    'iu',
  );
  const match = expression.exec(suffix);
  if (!match?.groups) return null;
  const quantity = parseQuantity(match.groups.quantity ?? match.groups.xquantity);
  const unit = normalizeUnit(match.groups.unit ?? match.groups.xunit);
  if (quantity == null || !unit) return null;
  return { quantity, unit, size: 1, start: aliasEnd, end: aliasEnd + match[0].length };
}

function gramsForUnit(reference: FoodReference, quantity: number, unit: string | null): { grams: number; description: string; confidence: number } {
  if (unit === 'g') return { grams: quantity, description: 'Menge im Text angegeben', confidence: 96 };
  if (unit === 'kg') return { grams: quantity * 1000, description: 'Kilogrammangabe im Text', confidence: 96 };
  if (unit === 'ml' || unit === 'l') {
    const ml = quantity * (unit === 'l' ? 1000 : 1);
    const grams = ml * (reference.density ?? 1);
    return { grams, description: `Volumenangabe (${quantity} ${unit}); in Gramm umgerechnet`, confidence: 87 };
  }
  const unitMap: Record<string, FoodUnit | undefined> = {
    el: 'tablespoon', tl: 'teaspoon', handvoll: 'handful', tasse: 'cup',
    schüssel: 'bowl', schuessel: 'bowl', teller: 'bowl', schale: 'bowl', schalen: 'bowl', dose: 'can', packung: 'package', scoop: 'scoop',
    scheibe: 'slice', stk: undefined, x: undefined, portion: undefined, becher: 'cup', glas: 'cup', tassen: 'cup',
  };
  const mapped = unit ? unitMap[unit] : undefined;
  const perUnit = mapped ? reference.unitGrams?.[mapped] : undefined;
  if (unit === 'el' || unit === 'tl') {
    const fallback = unit === 'el' ? 15 : 5;
    return { grams: quantity * (perUnit ?? fallback), description: `${quantity} × ${unit === 'el' ? 'Esslöffel' : 'Teelöffel'}`, confidence: 86 };
  }
  if (unit === 'handvoll' || unit === 'tasse' || unit === 'schüssel' || unit === 'schuessel' || unit === 'teller' || unit === 'schale' || unit === 'schalen' || unit === 'dose' || unit === 'packung' || unit === 'scoop' || unit === 'scheibe' || unit === 'becher' || unit === 'glas') {
    const fallback = unit === 'schüssel' || unit === 'schuessel' || unit === 'teller' || unit === 'schale' || unit === 'schalen' ? reference.portionGrams * 1.5 : reference.portionGrams;
    return { grams: quantity * (perUnit ?? fallback), description: `${quantity} × ${unit}`, confidence: 85 };
  }
  return { grams: quantity * reference.portionGrams, description: `${quantity} × ${reference.portionLabel}`, confidence: 88 };
}

/**
 * Parses common German meal descriptions using a ranked local food catalogue.
 * It intentionally returns unresolved food-like terms instead of silently dropping them.
 */
export function estimateMealFromText(input: string, customFoods: FoodProduct[] = []): MealEstimate {
  const text = input.trim();
  if (!text) return summarizeMealEstimate([]);

  const personalReferences: FoodReference[] = customFoods
    .filter(food => food.source === 'custom' || food.isFavorite)
    .map(food => ({
      name: food.name,
      aliases: [...new Set([food.name, ...(food.aliases ?? [])].map(alias => alias.trim()).filter(alias => alias.length > 1))],
      portionGrams: food.portionGrams && food.portionGrams > 0 ? food.portionGrams : 100,
      portionLabel: food.portionGrams && food.portionGrams > 0 ? 'deine gespeicherte Standardportion' : '100-g-Portion laut Produktdaten',
      kcal: food.kcalPer100g, protein: food.proteinPer100g, carbs: food.carbsPer100g, fat: food.fatPer100g,
      baseConfidence: food.dataQuality === 'high' ? 94 : food.dataQuality === 'medium' ? 84 : 72,
    }));
  const allReferences = [...personalReferences, ...FOOD_REFERENCES];

  const candidates: Candidate[] = [];
  for (let refIndex = 0; refIndex < allReferences.length; refIndex++) {
    const reference = allReferences[refIndex];
    const aliases = [...new Set(reference.aliases.flatMap(aliasVariants))].sort((a, b) => b.length - a.length);
    for (const alias of aliases) {
      const expression = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(alias)}(?![\\p{L}\\p{N}])`, 'giu');
      let match: RegExpExecArray | null;
      while ((match = expression.exec(text)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        const prefix = getPrefixQuantity(text, start);
        const suffix = prefix?.quantity == null && !prefix?.unit ? getSuffixQuantity(text, end) : null;
        const hasPrefixAmount = Boolean(prefix && (prefix.quantity != null || prefix.unit));
        const quantityMatch = hasPrefixAmount ? prefix : suffix ? { ...suffix, size: prefix?.size ?? 1, start: prefix?.description ? prefix.start : suffix.start, description: prefix?.description } : prefix;
        candidates.push({
          start,
          end,
          consumeStart: quantityMatch?.start ?? start,
          consumeEnd: quantityMatch?.end ?? end,
          reference,
          quantity: quantityMatch?.quantity ?? null,
          unit: quantityMatch?.unit ?? null,
          sizeMultiplier: quantityMatch?.size ?? 1,
          aliasLength: match[0].length,
          personal: refIndex < personalReferences.length,
        });
      }
    }
  }

  // Longest aliases win; personal foods/favourites win exact ties.
  candidates.sort((a, b) => a.start - b.start || b.aliasLength - a.aliasLength || Number(b.personal) - Number(a.personal));
  const selected: Candidate[] = [];
  for (const candidate of candidates) {
    const overlapping = selected.find(existing => candidate.start < existing.end && candidate.end > existing.start);
    if (overlapping) {
      if (candidate.aliasLength > overlapping.aliasLength || (candidate.aliasLength === overlapping.aliasLength && candidate.personal && !overlapping.personal)) {
        selected.splice(selected.indexOf(overlapping), 1, candidate);
      }
      continue;
    }
    selected.push(candidate);
  }

  // Avoid counting descriptive terms and preparation forms as extra foods.
  const redundantDescriptorIndexes = new Set<number>();
  const hasScrambledEggDish = selected.some(item => item.reference.name === 'Rührei');
  const hasExplicitEggIngredient = selected.some(item => item.reference.name === 'Ei');
  for (let i = 0; i < selected.length; i++) {
    const current = selected[i];
    if (current.reference.name === 'Käse (gemischt)') {
      const previous = selected.slice(0, i).reverse().find(item => current.start - item.end < 24);
      if (previous && /babybel|käse|gouda|cheddar|mozzarella|feta|parmesan/i.test(previous.reference.name)) redundantDescriptorIndexes.add(i);
    }
    // "3 Eier als Rührei" describes one egg portion, not eggs plus a second dish.
    // Keep the explicit egg count because it gives a better portion estimate.
    if (hasScrambledEggDish && hasExplicitEggIngredient && current.reference.name === 'Rührei') {
      const nearbyEgg = selected.find(item => item.reference.name === 'Ei' && Math.abs(item.start - current.start) < 45);
      if (nearbyEgg) redundantDescriptorIndexes.add(i);
    }
  }

  const components: MealEstimateComponent[] = [];
  selected.forEach((candidate, index) => {
    if (redundantDescriptorIndexes.has(index)) return;
    const { reference, quantity, unit, sizeMultiplier } = candidate;
    const amount = quantity ?? 1;
    const amountResult = gramsForUnit(reference, amount, unit);
    const isContainerUnit = ['schüssel', 'schuessel', 'teller', 'schale', 'schalen'].includes(unit ?? '');
    // The fallback for a bowl/plate is already a generous serving; avoid applying "large" twice.
    const effectiveSizeMultiplier = isContainerUnit && reference.unitGrams?.bowl == null && sizeMultiplier > 1
      ? 1
      : sizeMultiplier;
    const grams = Math.max(0, Math.min(3000, amountResult.grams * effectiveSizeMultiplier));
    const factor = grams / 100;
    const estimatedPortion = unit == null || !EXPLICIT_MASS_UNITS.has(unit);
    const baseConfidence = reference.baseConfidence ?? 90;
    const confidencePercent = Math.max(45, Math.min(98, Math.round(Math.min(amountResult.confidence, baseConfidence) - (sizeMultiplier !== 1 ? 3 : 0))));
    const portionDescription = unit
      ? `${amountResult.description}${sizeMultiplier !== 1 ? ' · Größenanpassung' : ''}`
      : quantity != null
        ? `${amount} × ${reference.portionLabel}${sizeMultiplier !== 1 ? ' · Größenanpassung' : ''}`
        : `${reference.portionLabel}${sizeMultiplier !== 1 ? ' · Größenanpassung' : ''}`;
    components.push({
      id: `${reference.name.toLocaleLowerCase('de-DE').replace(/[^a-z0-9]+/g, '-')}-${candidate.start}-${index}`,
      foodName: reference.name,
      grams: round1(grams),
      portionDescription,
      portionWasEstimated: estimatedPortion,
      confidencePercent,
      kcalPer100g: reference.kcal,
      proteinPer100g: reference.protein,
      carbsPer100g: reference.carbs,
      fatPer100g: reference.fat,
      kcal: round1(reference.kcal * factor),
      proteinG: round1(reference.protein * factor),
      carbsG: round1(reference.carbs * factor),
      fatG: round1(reference.fat * factor),
    });
  });

  // Mask known foods and quantities. Keep adjacent unknown words together as product names.
  const remaining = text.split('');
  selected.forEach(candidate => {
    const start = Math.min(candidate.consumeStart, candidate.start);
    const end = Math.max(candidate.consumeEnd, candidate.end);
    for (let i = start; i < end; i++) remaining[i] = ' ';
  });

  const phraseBoundaries = new Set([
    'und', 'oder', 'sowie', 'plus', 'mit', 'ohne', 'danach', 'davor', 'anschließend',
    'anschliessend', 'zusätzlich', 'zusaetzlich', 'außerdem', 'ausserdem', 'statt',
    'anstatt', 'beziehungsweise', 'bzw',
  ]);
  const phrases: string[] = [];
  const cleanedSegments = remaining.join('')
    .replace(/[0-9.,]+/g, ' ')
    .replace(/\b(?:kg|g|ml|l|el|tl|stk|x)\b/giu, ' ')
    .split(/[.!?;,\n\r]+/g);

  for (const segment of cleanedSegments) {
    const tokens = segment.match(/[\p{L}]+(?:[-'][\p{L}]+)*/gu) ?? [];
    let phrase: string[] = [];
    const flushPhrase = () => {
      if (!phrase.length) return;
      const value = phrase.join(' ').toLocaleLowerCase('de-DE').trim();
      if (value && !phrases.includes(value)) phrases.push(value);
      phrase = [];
    };

    for (const rawToken of tokens) {
      const token = rawToken.toLocaleLowerCase('de-DE');
      if (token.length < 2) continue;
      if (phraseBoundaries.has(token)) {
        flushPhrase();
        continue;
      }
      if (STOP_WORDS.has(token)) continue;
      phrase.push(token);
    }
    flushPhrase();
  }

  return summarizeMealEstimate(components, phrases);
}


export type AiMealEstimateResult = {
  components: Array<{
    name: string;
    grams: number;
    portionDescription: string;
    kcalPer100g: number;
    proteinPer100g: number;
    carbsPer100g: number;
    fatPer100g: number;
    confidencePercent: number;
  }>;
  unmatched: string[];
  /** Original local parser terms that the AI confidently resolved as typos/aliases/recognized foods. */
  resolvedUnmatched?: string[];
  renamedDetected?: Array<{ detectedName: string; name: string }>;
};

/** Adds AI discoveries and applies exact-name context corrections to local detections. */
export function mergeAiMealEstimate(local: MealEstimate, ai: AiMealEstimateResult): MealEstimate {
  const normalize = (value: string) => value.toLocaleLowerCase('de-DE')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const renames = (Array.isArray(ai.renamedDetected) ? ai.renamedDetected : [])
    .map(item => ({ detectedName: normalize(String(item.detectedName || '')), name: String(item.name || '').trim() }))
    .filter(item => item.detectedName && item.name);
  const contextCheckedComponents = local.components.map(component => {
    const rename = renames.find(item => normalize(component.foodName) === item.detectedName);
    return rename ? { ...component, foodName: rename.name } : component;
  });
  const known = contextCheckedComponents.map(component => normalize(component.foodName)).filter(Boolean);
  const isDuplicate = (key: string) => known.some(existing => {
    if (existing === key) return true;
    const a = new Set(existing.split(' '));
    const b = new Set(key.split(' '));
    const shorter = a.size <= b.size ? a : b;
    const longer = a.size <= b.size ? b : a;
    // A canonical name may gain a qualifier in the AI result ("Skyr" / "Skyr natur").
    return shorter.size > 0 && [...shorter].every(token => longer.has(token)) && [...shorter].some(token => token.length >= 4);
  });
  const additions: MealEstimateComponent[] = [];
  for (const [index, item] of ai.components.entries()) {
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const grams = Number(item.grams);
    const values = [item.kcalPer100g, item.proteinPer100g, item.carbsPer100g, item.fatPer100g].map(Number);
    const key = normalize(name);
    if (!name || !key || isDuplicate(key) || !Number.isFinite(grams) || grams <= 0 || grams > 3000 || values.some(value => !Number.isFinite(value) || value < 0 || value > 1000)) continue;
    known.push(key);
    const [kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g] = values;
    const factor = grams / 100;
    const confidencePercent = Math.max(35, Math.min(78, Math.round(Number(item.confidencePercent) || 55)));
    additions.push({
      id: `ai-${key.replace(/\s+/g, '-')}-${index}`,
      foodName: name,
      grams: round1(grams),
      portionDescription: `${item.portionDescription || 'KI-geschätzte Portion'} · bitte prüfen`,
      portionWasEstimated: true,
      confidencePercent,
      kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g,
      kcal: round1(kcalPer100g * factor),
      proteinG: round1(proteinPer100g * factor),
      carbsG: round1(carbsPer100g * factor),
      fatG: round1(fatPer100g * factor),
    });
  }
  const addedNames = additions.map(item => normalize(item.foodName));
  const resolvedTerms = (Array.isArray(ai.resolvedUnmatched) ? ai.resolvedUnmatched : []).map(normalize).filter(Boolean);
  const unresolved = (Array.isArray(ai.unmatched) ? ai.unmatched : [])
    .map(item => String(item).trim()).filter(Boolean)
    .filter(item => !addedNames.some(name => name.includes(normalize(item)) || normalize(item).includes(name)));
  const resolvedWords = new Set(resolvedTerms.flatMap(term => term.split(' ')));
  const fallbackUnknown = local.unmatched.filter(item => {
    const normalizedItem = normalize(item);
    const words = normalizedItem.split(' ').filter(Boolean);
    const fullyResolved = resolvedTerms.includes(normalizedItem)
      || (words.length > 0 && words.every(word => resolvedWords.has(word)));
    return !fullyResolved
      && !addedNames.some(name => name.includes(normalizedItem) || normalizedItem.includes(name))
      && !unresolved.some(name => normalize(name) === normalizedItem);
  });
  return summarizeMealEstimate([...contextCheckedComponents, ...additions], [...new Set([...unresolved, ...fallbackUnknown])]);
}
