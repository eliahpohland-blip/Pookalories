import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Users } from 'lucide-react';
import MealCaptureTools, { BarcodeScannerButton } from './components/MealCaptureTools';
import CommunityHub from './components/CommunityHub';
import DailyQuestsWidget from './components/DailyQuestsWidget';
import FriendsHub from './components/FriendsHub';
import { markCommunityAction } from './lib/communityState';
import { prepareMealPhoto } from './lib/mealPhoto';
import 'barcode-detector/polyfill';
import AuthPanel from './components/AuthPanel';
import AppTutorial from './components/AppTutorial';
import pookieLogo from '../assets/logo.svg';
import { clearLocalPookaloriesGeminiKey, markPookaloriesTutorialCompleted, restorePookaloriesAccountSettings, savePookaloriesGeminiKey } from './lib/accountSettings';
import { clearLocalPookaloriesAccount, restorePookaloriesAccount, syncPookalories } from './lib/cloudSync';
import { supabase } from './lib/supabase';
import {
  Activity, Apple, ArrowDownToLine, BookOpen, Bot, Camera, ChefHat,
  Check, CheckCircle2, ShieldCheck, ChevronLeft, ChevronRight, CalendarDays, CircleHelp, Clock3, Droplets, Dumbbell, Egg, Footprints, Heart, House,
  Menu, Mic, Moon, Plus, RefreshCw, ScanBarcode, Search, Settings, Sparkles, Star, Sun, Trash2,
  Utensils, Weight, X, type LucideIcon,
} from 'lucide-react';
import { createCustomFood, db, deleteCustomFood as removeCustomFood, exportAllData, getCurrentTrainingPlan, getPreferences, getProfile, getSavedFoods, getTrainingPreferences, importAllData, initializeDatabase, saveCurrentTrainingPlan, savePreferences, saveProfile, saveTrainingPreferences, toggleFoodFavorite } from './db';
import { findOpenFoodFactsBarcode, searchOpenFoodFacts } from './lib/openFoodFacts';
import { apiUrl, getAiApiKey, aiRequestHeaders } from './lib/api';
import { estimateMealFromText, mergeAiMealEstimate, recalculateMealComponent, summarizeMealEstimate, type AiMealEstimateResult } from './lib/mealEstimator';
import { estimateActiveCalories, exerciseCatalog, getActivity } from './lib/exerciseCatalog';
import { readHealthConnectSteps } from './lib/healthConnect';
import type { AppPreferences, ChatMessage, DailyStepSummary, DailyTotals, DiaryEntry, FoodProduct, MealEstimate, MealType, PlannedWorkout, Profile, ThemeMode, DashboardLayout, TrainingPlan, TrainingPreferences, WaterEntry, WeightEntry, WorkoutSession } from './types';

const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
};
const uid = () => crypto.randomUUID();
const dateKey = (date: Date) => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date); const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''; return `${get('year')}-${get('month')}-${get('day')}`; };
const shiftDate = (date: string, days: number) => { const value = new Date(`${date}T12:00:00`); value.setDate(value.getDate() + days); return dateKey(value); };
const startOfWeek = (date: string) => { const value = new Date(`${date}T12:00:00`); value.setDate(value.getDate() - ((value.getDay() + 6) % 7)); return dateKey(value); };
const dayLabel = (date: string) => new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00`));
const fmt = (n: number) => Math.round(n).toLocaleString('de-DE');
const mealTypes: MealType[] = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'];
const initialTotals: DailyTotals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'training' | 'ai' | 'settings' | 'calculator' | 'mascot' | 'friends' | 'meal-detail';
type RecipeIdea = { meal: MealType; title: string; description: string; prepMinutes: number; kcal: number; proteinG: number; carbsG: number; fatG: number; ingredients: string[]; steps: string[]; flexibleTip: string; isVegan?: boolean; featuredVegan?: boolean };
type MealSuggestionLookup = { status: 'loading' | 'done' | 'error'; products: FoodProduct[]; message?: string };
type ExternalExercise = { id: number; name: string; description: string; category: string; muscles: string[]; secondaryMuscles: string[]; equipment: string[]; imageUrl?: string; videoUrl?: string; license: string; licenseUrl?: string; author: string; source: 'wger' };
const fallbackRecipes: RecipeIdea[] = [
  { meal: 'Frühstück', title: 'Skyr-Bananen-Bowl', description: 'Cremiger Skyr mit Haferflocken, Banane und knackigen Nüssen.', prepMinutes: 5, kcal: 455, proteinG: 34, carbsG: 55, fatG: 10, ingredients: ['250 g Skyr natur', '1 Banane', '40 g Haferflocken', '10 g gehackte Mandeln', 'Etwas Zimt'], steps: ['Skyr in eine Schüssel geben.', 'Banane in Scheiben schneiden und darauf verteilen.', 'Haferflocken und Mandeln ergänzen.', 'Mit Zimt abschmecken.'], flexibleTip: 'Tausche die Banane gegen Beeren oder einen Apfel.' },
  { meal: 'Mittagessen', title: 'Hähnchen-Reis-Bowl', description: 'Eine sättigende Bowl mit Gemüse und Joghurt-Kräuter-Dip.', prepMinutes: 25, kcal: 620, proteinG: 43, carbsG: 72, fatG: 16, ingredients: ['150 g Hähnchenbrust', '75 g Reis (roh)', '150 g Paprika und Gurke', '80 g Joghurt natur', '1 TL Olivenöl', 'Kräuter, Salz und Pfeffer'], steps: ['Reis nach Packungsangabe kochen.', 'Hähnchen würzen und in wenig Öl durchbraten.', 'Gemüse klein schneiden.', 'Joghurt mit Kräutern verrühren und alles in einer Bowl anrichten.'], flexibleTip: 'Für eine vegetarische Variante Kichererbsen oder Tofu verwenden.' },
  { meal: 'Abendessen', title: 'Schnelle Gemüse-Bohnen-Pfanne', description: 'Warme Pfanne mit Bohnen, Tomaten und etwas Feta.', prepMinutes: 20, kcal: 510, proteinG: 25, carbsG: 48, fatG: 20, ingredients: ['150 g Kidneybohnen (abgetropft)', '200 g gehackte Tomaten', '1 kleine Zucchini', '½ Zwiebel', '40 g Feta', '1 TL Olivenöl', 'Paprika und Oregano'], steps: ['Zwiebel und Zucchini klein schneiden.', 'Gemüse in Olivenöl kurz anbraten.', 'Tomaten und Bohnen zugeben und 10 Minuten köcheln lassen.', 'Würzen und mit Feta bestreuen.'], flexibleTip: 'Mit Vollkornbrot servieren oder Feta durch eine pflanzliche Alternative ersetzen.' },
  { meal: 'Snack', title: 'Hüttenkäse-Knäckebrot', description: 'Herzhafter Snack mit Hüttenkäse, Tomate und Schnittlauch.', prepMinutes: 5, kcal: 235, proteinG: 20, carbsG: 24, fatG: 7, ingredients: ['150 g Hüttenkäse', '2 Scheiben Knäckebrot', '1 Tomate', 'Schnittlauch', 'Pfeffer'], steps: ['Tomate würfeln.', 'Hüttenkäse mit Tomate und Schnittlauch verrühren.', 'Auf Knäckebrot verteilen und pfeffern.'], flexibleTip: 'Statt Knäckebrot passen auch Vollkorntoast oder Gurkenscheiben.' },
  { meal: 'Frühstück', title: 'Beeren-Quark-Müsli', description: 'Proteinreiches Frühstück mit Quark, Beeren und knusprigem Müsli.', prepMinutes: 6, kcal: 420, proteinG: 31, carbsG: 49, fatG: 11, ingredients: ['200 g Magerquark', '100 g Beeren', '35 g Müsli', '1 TL Honig', 'Etwas Wasser'], steps: ['Quark mit etwas Wasser cremig rühren.', 'Beeren waschen und auf den Quark geben.', 'Müsli und Honig darüber verteilen.'], flexibleTip: 'Mit Skyr oder Sojajoghurt funktioniert die Bowl ebenfalls.' },
  { meal: 'Mittagessen', title: 'Mediterraner Couscous-Salat', description: 'Schneller Couscous mit Gurke, Tomate und Feta.', prepMinutes: 15, kcal: 545, proteinG: 21, carbsG: 75, fatG: 17, ingredients: ['75 g Couscous', '100 g Gurke', '100 g Tomate', '40 g Feta', '1 TL Olivenöl', 'Zitronensaft'], steps: ['Couscous mit heißem Wasser quellen lassen.', 'Gemüse würfeln und Feta zerbröseln.', 'Alles mit Öl und Zitronensaft vermengen.'], flexibleTip: 'Für mehr Protein Kichererbsen ergänzen.' },
  { meal: 'Abendessen', title: 'Ofenlachs mit Kartoffeln', description: 'Ein unkompliziertes Blechgericht mit Lachs und Gemüse.', prepMinutes: 30, kcal: 610, proteinG: 38, carbsG: 58, fatG: 23, ingredients: ['150 g Lachsfilet', '200 g Kartoffeln', '100 g Brokkoli', '1 TL Olivenöl', 'Zitrone', 'Dill'], steps: ['Kartoffeln klein schneiden und 15 Minuten vorbacken.', 'Lachs und Brokkoli dazugeben.', 'Weitere 12–15 Minuten garen und mit Zitrone servieren.'], flexibleTip: 'Brokkoli lässt sich durch grüne Bohnen ersetzen.' },
];
const fallbackVeganRecipes: RecipeIdea[] = [
  { meal: 'Frühstück', title: 'Apfel-Zimt-Porridge', description: 'Warmes Hafer-Porridge mit Apfel und Zimt – mit Wasser oder Pflanzendrink.', prepMinutes: 8, kcal: 390, proteinG: 11, carbsG: 67, fatG: 9, isVegan: true, ingredients: ['60 g Haferflocken', '200 ml Haferdrink oder Wasser', '1 kleiner Apfel', '1 TL Erdnussmus', 'Zimt'], steps: ['Haferflocken mit Haferdrink oder Wasser in einem Topf erwärmen.', 'Apfel würfeln und die Hälfte kurz mitköcheln lassen.', 'Porridge in eine Schüssel geben.', 'Mit restlichem Apfel, Erdnussmus und Zimt toppen.'], flexibleTip: 'Funktioniert auch mit Banane oder Birne.' },
  { meal: 'Mittagessen', title: 'Kichererbsen-Tomaten-Pfanne', description: 'Ein günstiges Vorratsgericht aus Kichererbsen, Tomaten und Reis.', prepMinutes: 18, kcal: 520, proteinG: 18, carbsG: 82, fatG: 11, isVegan: true, ingredients: ['150 g Kichererbsen (Dose, abgetropft)', '200 g gehackte Tomaten', '60 g Reis (roh)', '½ Zwiebel', '1 TL Öl', 'Paprika, Salz und Pfeffer'], steps: ['Reis nach Packungsangabe kochen.', 'Zwiebel würfeln und in wenig Öl glasig anbraten.', 'Tomaten und Kichererbsen zugeben und 10 Minuten köcheln lassen.', 'Würzen und mit dem Reis servieren.'], flexibleTip: 'Statt Reis passen Brot, Couscous oder Kartoffeln.' },
  { meal: 'Abendessen', title: 'Ofenkartoffel mit Kräuter-Hummus', description: 'Knusprige Kartoffeln mit Hummus und frischem Rohkost-Gemüse.', prepMinutes: 30, kcal: 480, proteinG: 14, carbsG: 73, fatG: 14, isVegan: true, ingredients: ['250 g Kartoffeln', '60 g Hummus', '½ Gurke', '1 Karotte', '1 TL Öl', 'Pfeffer und Kräuter'], steps: ['Backofen auf 210 °C Ober-/Unterhitze vorheizen.', 'Kartoffeln in Spalten schneiden, mit Öl vermengen und 25 Minuten backen.', 'Gurke und Karotte in Stifte schneiden.', 'Kartoffeln mit Hummus und Rohkost servieren.'], flexibleTip: 'Die Kartoffeln lassen sich auch in der Heißluftfritteuse zubereiten.' },
  { meal: 'Snack', title: 'Bananen-Erdnuss-Happen', description: 'Ein schneller Snack aus Banane, Erdnussmus und Haferflocken.', prepMinutes: 5, kcal: 260, proteinG: 8, carbsG: 36, fatG: 10, isVegan: true, ingredients: ['1 Banane', '1 EL Erdnussmus', '20 g Haferflocken', 'Etwas Zimt'], steps: ['Banane in dicke Scheiben schneiden.', 'Erdnussmus auf den Scheiben verteilen.', 'Haferflocken und Zimt darüberstreuen.'], flexibleTip: 'Mit Apfelspalten funktioniert es ebenfalls.' },
  { meal: 'Frühstück', title: 'Tofu-Scramble-Toast', description: 'Würziger Tofu mit Tomaten auf knusprigem Vollkorntoast.', prepMinutes: 12, kcal: 430, proteinG: 24, carbsG: 48, fatG: 15, isVegan: true, ingredients: ['120 g Naturtofu', '2 Scheiben Vollkorntoast', '1 Tomate', 'Kurkuma', '1 TL Olivenöl'], steps: ['Tofu mit einer Gabel zerdrücken.', 'Mit Kurkuma würzen und in Öl anbraten.', 'Tomate würfeln und kurz mit erwärmen.', 'Auf Toast servieren.'], flexibleTip: 'Mit Räuchertofu wird es kräftiger.' },
  { meal: 'Mittagessen', title: 'Bunte Bohnen-Reis-Bowl', description: 'Sättigende Bowl mit Kidneybohnen, Reis und knackigem Gemüse.', prepMinutes: 20, kcal: 560, proteinG: 19, carbsG: 91, fatG: 10, isVegan: true, ingredients: ['70 g Reis (roh)', '120 g Kidneybohnen', '100 g Mais', '½ Paprika', 'Limettensaft'], steps: ['Reis nach Packungsangabe kochen.', 'Bohnen und Mais abspülen.', 'Paprika würfeln und alles mit Limettensaft mischen.'], flexibleTip: 'Mit Salsa oder frischen Kräutern abrunden.' },
  { meal: 'Abendessen', title: 'Cremige Pilz-Spinat-Pasta', description: 'Pasta mit Champignons und Spinat in einer pflanzlichen Sauce.', prepMinutes: 20, kcal: 535, proteinG: 19, carbsG: 78, fatG: 14, isVegan: true, ingredients: ['80 g Nudeln', '120 g Champignons', '80 g Blattspinat', '100 ml Hafercuisine', '1 Knoblauchzehe'], steps: ['Nudeln kochen.', 'Pilze und Knoblauch anbraten.', 'Spinat und Hafercuisine zugeben und kurz köcheln.', 'Mit Nudeln vermengen.'], flexibleTip: 'Mit Erbsen wird die Sauce proteinreicher.' },
];
const veganRotationOptions: Record<string, RecipeIdea[]> = {
  Frühstück: [
    fallbackVeganRecipes[0],
    { meal: 'Frühstück', title: 'Bananen-Hafer-Pancakes', description: 'Drei einfache Zutaten, ohne Ei und Milch.', prepMinutes: 12, kcal: 410, proteinG: 12, carbsG: 68, fatG: 10, isVegan: true, ingredients: ['1 reife Banane', '60 g Haferflocken', '100 ml Haferdrink', '½ TL Backpulver', '1 TL Öl für die Pfanne'], steps: ['Banane zerdrücken und mit Haferflocken, Haferdrink und Backpulver verrühren.', 'Teig 3 Minuten quellen lassen.', 'Kleine Pancakes in einer beschichteten Pfanne ausbacken.', 'Mit Obst nach Wahl servieren.'], flexibleTip: 'Ein paar TK-Beeren kurz erwärmen und dazugeben.' },
  ],
  Mittagessen: [
    fallbackVeganRecipes[1],
    { meal: 'Mittagessen', title: 'Rote-Linsen-Topf', description: 'Ein preiswerter Topf mit roten Linsen und Möhren.', prepMinutes: 22, kcal: 495, proteinG: 25, carbsG: 75, fatG: 8, isVegan: true, ingredients: ['70 g rote Linsen (trocken)', '1 Karotte', '200 g gehackte Tomaten', '250 ml Gemüsebrühe', '½ Zwiebel', 'Curry und Pfeffer'], steps: ['Zwiebel und Karotte klein schneiden.', 'Mit den Linsen, Tomaten und Brühe in einen Topf geben.', 'Etwa 15 Minuten köcheln lassen, bis die Linsen weich sind.', 'Mit Curry und Pfeffer abschmecken.'], flexibleTip: 'Mit einem Stück Brot servieren.' },
  ],
  Abendessen: [
    fallbackVeganRecipes[2],
    { meal: 'Abendessen', title: 'Knoblauch-Tomaten-Pasta', description: 'Ein schnelles Feierabendgericht mit Nudeln und Dosentomaten.', prepMinutes: 15, kcal: 535, proteinG: 17, carbsG: 91, fatG: 10, isVegan: true, ingredients: ['80 g Nudeln', '200 g gehackte Tomaten', '1 Knoblauchzehe', '½ Zwiebel', '1 TL Olivenöl', 'Oregano und Pfeffer'], steps: ['Nudeln in Salzwasser kochen.', 'Zwiebel und Knoblauch klein schneiden und in Öl anschwitzen.', 'Tomaten und Oregano zugeben und 8 Minuten köcheln lassen.', 'Mit den Nudeln vermengen und pfeffern.'], flexibleTip: 'Reste von Gemüse können direkt in der Sauce mitgaren.' },
  ],
};
function getDailyVeganFeature(meal: MealType, date: string): RecipeIdea {
  const options = veganRotationOptions[meal] ?? [fallbackVeganRecipes.find(item => item.meal === meal) ?? fallbackVeganRecipes[0]];
  const day = Number(date.slice(-2)) || 1;
  return { ...options[(day - 1) % options.length], featuredVegan: true, isVegan: true };
}
function getRecipeRotation(now: Date) {
  const hour = now.getHours();
  const meal: MealType = hour >= 5 && hour < 11 ? 'Frühstück' : hour >= 11 && hour < 17 ? 'Mittagessen' : 'Abendessen';
  const nextMeal: MealType = meal === 'Frühstück' ? 'Mittagessen' : meal === 'Mittagessen' ? 'Abendessen' : 'Frühstück';
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  if (meal === 'Frühstück') next.setHours(11);
  else if (meal === 'Mittagessen') next.setHours(17);
  else { next.setHours(5); next.setDate(next.getDate() + 1); }
  const seconds = Math.max(0, Math.floor((next.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const countdown = [hours, minutes, rest].map(value => String(value).padStart(2, '0')).join(':');
  return { meal, nextMeal, countdown };
}
const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Activity', training: 'Trainingsplan', ai: 'Pookie AI', settings: 'Einstellungen', calculator: 'Kalorienbedarf', mascot: 'Pookie & Aufgaben', friends: 'Freunde', 'meal-detail': 'Mahlzeit im Überblick' };

function Pookie({ size = 54 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Pookie-Maskottchen">
    <path d="M10 34c0-15 9-25 22-25s22 10 22 25c0 14-9 23-22 23S10 48 10 34Z" fill="#A78BFA"/>
    <path d="M14 24c-5-7-8-3-7 2 1 4 5 6 8 6M50 24c5-7 8-3 7 2-1 4-5 6-8 6" fill="#A78BFA"/>
    <ellipse cx="24" cy="32" rx="2.4" ry="3.3" fill="#33264D"/><ellipse cx="40" cy="32" rx="2.4" ry="3.3" fill="#33264D"/>
    <path d="M27 41q5 5 10 0" fill="none" stroke="#33264D" strokeWidth="2" strokeLinecap="round"/>
    <circle cx="18" cy="39" r="3" fill="#D9C8FF"/><circle cx="46" cy="39" r="3" fill="#D9C8FF"/>
  </svg>;
}

function createPhotoMealEstimate(data: AiMealEstimateResult): MealEstimate {
  const components = (Array.isArray(data.components) ? data.components : []).slice(0, 15).flatMap((item, index) => {
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const grams = Number(item.grams);
    const values = [item.kcalPer100g, item.proteinPer100g, item.carbsPer100g, item.fatPer100g].map(Number);
    if (!name || !Number.isFinite(grams) || grams <= 0 || grams > 3000 || values.some(value => !Number.isFinite(value) || value < 0 || value > 1000)) return [];
    const [kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g] = values;
    const factor = grams / 100;
    const confidencePercent = Math.max(35, Math.min(78, Math.round(Number(item.confidencePercent) || 55)));
    return [{
      id: 'photo-ai-' + uid() + '-' + index,
      foodName: name,
      grams: Math.round(grams * 10) / 10,
      portionDescription: (item.portionDescription || 'KI-geschätzte Portion') + ' · bitte prüfen',
      portionWasEstimated: true,
      confidencePercent,
      kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g,
      kcal: Math.round(kcalPer100g * factor * 10) / 10,
      proteinG: Math.round(proteinPer100g * factor * 10) / 10,
      carbsG: Math.round(carbsPer100g * factor * 10) / 10,
      fatG: Math.round(fatPer100g * factor * 10) / 10,
    }];
  });
  return summarizeMealEstimate(components, Array.isArray(data.unmatched) ? data.unmatched.map(item => String(item).trim()).filter(Boolean).slice(0, 15) : []);
}

function App() {
  // Wake the free Render instance while the user is entering the app.
  // This avoids making the first diary lookup pay the cold-start delay.
  useEffect(() => {
    void fetch(apiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(90_000),
    }).catch(() => undefined);
  }, []);
  const [ready, setReady] = useState(false);
  const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated' | 'gemini-create' | 'gemini-key' | 'tutorial' | 'account-setup-error'>('checking');
  const [tutorialCompleted, setTutorialCompleted] = useState(false);
  const [accountSetupError, setAccountSetupError] = useState('');
  const accountGateRequest = useRef(0);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [geminiKeyError, setGeminiKeyError] = useState('');
  const [page, setPage] = useState<Page>('dashboard');
  const [selectedDate, setSelectedDate] = useState(today());
  useEffect(() => { if (page === 'diary' && selectedDate === today()) markCommunityAction(today(), 'diary-viewed'); }, [page, selectedDate]);
  const [trackedDates, setTrackedDates] = useState<string[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayout>('balanced');
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [waterEntries, setWaterEntries] = useState<WaterEntry[]>([]);
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [foods, setFoods] = useState<FoodProduct[]>([]);
  const [savedFoods, setSavedFoods] = useState<FoodProduct[]>([]);
  const [searchText, setSearchText] = useState('');
  const [barcode, setBarcode] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedFood, setSelectedFood] = useState<FoodProduct | null>(null);
  const [grams, setGrams] = useState('100');
  const [meal, setMeal] = useState<MealType>('Frühstück');
  const [selectedMeal, setSelectedMeal] = useState<MealType>('Frühstück');
  useEffect(() => { setSelectedMeal(meal); }, [meal]);
  const [mealDescription, setMealDescription] = useState('');
  const [mealEstimate, setMealEstimate] = useState<MealEstimate | null>(null);
  const [mealAiAnalyzing, setMealAiAnalyzing] = useState(false);
  const [mealAiMessage, setMealAiMessage] = useState('');
  const [mealSuggestionLookups, setMealSuggestionLookups] = useState<Record<string, MealSuggestionLookup>>({});
  const [mealPhotoPreview, setMealPhotoPreview] = useState('');
  const [toast, setToast] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [pendingCaptureAction, setPendingCaptureAction] = useState<'photo' | 'voice' | 'barcode' | null>(null);
  const [recipeIdeas, setRecipeIdeas] = useState<RecipeIdea[]>([]);
  const [recipeLoading, setRecipeLoading] = useState(false);
  const [recipeError, setRecipeError] = useState('');
  const [expandedRecipes, setExpandedRecipes] = useState<string[]>([]);
  const [veganOnly, setVeganOnly] = useState(() => { try { return localStorage.getItem('pookalories.vegan-only') === 'true'; } catch { return false; } });
  const [clockNow, setClockNow] = useState(() => new Date());
  const [trainingPreferences, setTrainingPreferences] = useState<TrainingPreferences | null>(null);
  const [trainingPlan, setTrainingPlan] = useState<TrainingPlan | null>(null);
  const [trainingLoading, setTrainingLoading] = useState(false);
  const [trainingError, setTrainingError] = useState('');
  const [workoutsForDay, setWorkoutsForDay] = useState<WorkoutSession[]>([]);
  const [stepsForDay, setStepsForDay] = useState<DailyStepSummary | null>(null);
  const [healthSyncing, setHealthSyncing] = useState(false);
  const [recentEntryId, setRecentEntryId] = useState<string | null>(null);
  const [fitnessSearch, setFitnessSearch] = useState('');
  const [fitnessExercises, setFitnessExercises] = useState<ExternalExercise[]>([]);
  const [fitnessSearching, setFitnessSearching] = useState(false);
  const [fitnessSearchError, setFitnessSearchError] = useState('');
  const mealAnalysisRequest = useRef(0);

  async function prepareAccountEntry() {
    const requestId = ++accountGateRequest.current;
    setEntryMode('checking');
    setAccountSetupError('');
    try {
      const { data: authData, error: authError } = await supabase.auth.getSession();
      if (authError) throw authError;
      const userId = authData.session?.user?.id;
      if (!userId) {
        if (requestId === accountGateRequest.current) {
          setTutorialCompleted(false);
          setEntryMode('welcome');
        }
        return;
      }

      // Restore account settings before local diary data is switched. This
      // safely migrates a legacy device key only when it belongs to this user.
      await restorePookaloriesAccountSettings();
      if (requestId !== accountGateRequest.current) return;
      await restorePookaloriesAccount();
      if (requestId !== accountGateRequest.current) return;
      const settings = await restorePookaloriesAccountSettings();
      if (!settings || settings.userId !== userId || requestId !== accountGateRequest.current) return;

      const { data: currentSession, error: currentSessionError } = await supabase.auth.getSession();
      if (currentSessionError) throw currentSessionError;
      if (currentSession.session?.user?.id !== userId) return;

      setTutorialCompleted(settings.tutorialCompleted);
      setEntryMode(
        !settings.hasGeminiKey
          ? 'gemini-create'
          : settings.tutorialCompleted
            ? 'authenticated'
            : 'tutorial',
      );
    } catch (error) {
      if (requestId === accountGateRequest.current) {
        setAccountSetupError(error instanceof Error ? error.message : 'Deine Kontoeinstellungen konnten nicht geladen werden.');
        setEntryMode('account-setup-error');
      }
    }
  }

  const totals = useMemo(() => entries.reduce((acc, e) => ({
    kcal: acc.kcal + e.kcal, proteinG: acc.proteinG + e.proteinG,
    carbsG: acc.carbsG + e.carbsG, fatG: acc.fatG + e.fatG,
  }), initialTotals), [entries]);
  const waterToday = waterEntries.reduce((sum, e) => sum + e.amountMl, 0);
  const visibleRecipeIdeas = recipeIdeas.length ? recipeIdeas : (veganOnly ? fallbackVeganRecipes : fallbackRecipes);
  const rotation = getRecipeRotation(clockNow);
  const veganFeature = getDailyVeganFeature(rotation.meal, today());
  const recipesForPage = [veganFeature, ...visibleRecipeIdeas.filter(item => item.title !== veganFeature.title && (!veganOnly || item.isVegan))].slice(0, 7);

  async function refreshSavedFoods() {
    setSavedFoods(await getSavedFoods());
  }

  async function refreshHistory() {
    const [diary, water, weights, workouts, steps] = await Promise.all([
      db.diaryEntries.toArray(),
      db.waterEntries.toArray(),
      db.weightEntries.toArray(),
      db.workoutSessions.toArray(),
      db.stepSummaries.toArray(),
    ]);
    const dates = [
      ...diary.map(item => item.date),
      ...water.map(item => item.date),
      ...weights.map(item => item.date),
      ...workouts.map(item => item.date),
      ...steps.map(item => item.date),
    ];
    setTrackedDates([...new Set(dates)].sort());
  }

  async function refreshDaily(date = selectedDate) {
    const [dayEntries, dayWater, allWeights, messages, dayWorkouts, daySteps] = await Promise.all([
      db.diaryEntries.where('date').equals(date).sortBy('createdAt'),
      db.waterEntries.where('date').equals(date).sortBy('createdAt'),
      db.weightEntries.orderBy('date').reverse().toArray(),
      db.chatMessages.orderBy('createdAt').toArray(),
      db.workoutSessions.where('date').equals(date).sortBy('completedAt'),
      db.stepSummaries.get(date),
    ]);
    setEntries(dayEntries); setWaterEntries(dayWater); setWeights(allWeights); setChatMessages(messages); setWorkoutsForDay(dayWorkouts); setStepsForDay(daySteps ?? null);
  }

  useEffect(() => {
    (async () => {
      await initializeDatabase();
      await prepareAccountEntry();
      const [p, pref, trainingPrefs, savedPlan] = await Promise.all([getProfile(), getPreferences(), getTrainingPreferences(), getCurrentTrainingPlan()]);
      setProfile(p); setTheme(pref.theme); setDashboardLayout(pref.dashboardLayout ?? 'balanced'); setTrainingPreferences(trainingPrefs); setTrainingPlan(savedPlan ?? null);
      await Promise.all([refreshDaily(today()), refreshSavedFoods(), refreshHistory()]);
      setReady(true);
    })().catch(() => showToast('Die lokale Datenbank konnte nicht geladen werden.'));
  }, []);


  useEffect(() => {
    if (ready) { void refreshDaily(selectedDate); void refreshHistory(); }
  }, [selectedDate, ready]);

  useEffect(() => {
    let previousDate = today();
    const checkDate = () => {
      const currentDate = today();
      if (currentDate !== previousDate) { previousDate = currentDate; setSelectedDate(currentDate); setRecipeIdeas([]); setRecipeError(''); }
    };
    const timer = window.setInterval(checkDate, 15000);
    const visibility = () => { if (document.visibilityState === 'visible') checkDate(); };
    document.addEventListener('visibilitychange', visibility);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { const timer = window.setInterval(() => setClockNow(new Date()), 1000); return () => window.clearInterval(timer); }, []);

  useEffect(() => {
    let saveTimer: number | undefined;
    const reportCloudError = (error: unknown) => {
      const message = error instanceof Error ? error.message : 'Bitte prüfe deine Verbindung und die Cloud-Einstellungen.';
      window.dispatchEvent(new CustomEvent('pookalories:cloud-sync-error', { detail: { message } }));
      setToast(`Cloud-Synchronisierung fehlgeschlagen: ${message}`);
    };
    const scheduleSave = () => {
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => { void syncPookalories().catch(reportCloudError); }, 850);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode('checking');
        window.setTimeout(() => { void prepareAccountEntry(); }, 0);
      }
      if (event === 'SIGNED_OUT') {
        accountGateRequest.current += 1;
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        clearLocalPookaloriesGeminiKey();
        setTutorialCompleted(false);
        setEntryMode('welcome');
        window.setTimeout(() => { void clearLocalPookaloriesAccount().catch(reportCloudError); }, 0);
      }
    });
    const onCloudError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      setToast(`Cloud-Synchronisierung fehlgeschlagen: ${detail?.message || 'Bitte prüfe deine Verbindung.'}`);
    };
    window.addEventListener('pookalories:data-changed', scheduleSave);
    window.addEventListener('pookalories:cloud-sync-error', onCloudError);
    return () => {
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      window.removeEventListener('pookalories:data-changed', scheduleSave);
      window.removeEventListener('pookalories:cloud-sync-error', onCloudError);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
  const reloadAfterCloudImport = async () => {
    const [nextProfile, nextPreferences, nextTrainingPreferences, nextTrainingPlan] = await Promise.all([getProfile(), getPreferences(), getTrainingPreferences(), getCurrentTrainingPlan()]);
    setProfile(nextProfile); setTheme(nextPreferences.theme); setDashboardLayout(nextPreferences.dashboardLayout ?? 'balanced'); setTrainingPreferences(nextTrainingPreferences); setTrainingPlan(nextTrainingPlan ?? null);
    await Promise.all([refreshDaily(selectedDate), refreshSavedFoods(), refreshHistory()]);
  };
  window.addEventListener('pookalories:data-imported', reloadAfterCloudImport);
  return () => window.removeEventListener('pookalories:data-imported', reloadAfterCloudImport);
}, []);


  useEffect(() => {
    let lastBack = 0;
    const listener = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (mobileMenuOpen) { setMobileMenuOpen(false); return; }
      if (page !== 'dashboard') { setPage('dashboard'); return; }
      const now = Date.now();
      if (now - lastBack < 2200) { void CapacitorApp.exitApp(); return; }
      lastBack = now;
      showToast('Zum Beenden noch einmal zurückwischen.');
    });
    return () => { void listener.then(handle => handle.remove()); };
  }, [page, mobileMenuOpen]);

  useEffect(() => { const open=()=>setPage('calculator'); window.addEventListener('pookalories:open-calculator',open); return ()=>window.removeEventListener('pookalories:open-calculator',open); }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(''), 2600); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (ready && profile && !recipeIdeas.length && !recipeLoading && !recipeError) void loadRecipeIdeas(); }, [ready, profile, savedFoods, veganOnly]);
  function showToast(message: string) { setToast(message); }

  async function changeTheme(next: ThemeMode) {
    setTheme(next);
    const pref: AppPreferences = { id: 'local', theme: next, dashboardLayout };
    await savePreferences(pref);
  }
  async function changeDashboardLayout(next: DashboardLayout) {
    setDashboardLayout(next);
    await savePreferences({ id: 'local', theme, dashboardLayout: next });
    showToast('Dashboard-Layout gespeichert.');
  }
  async function updateProfile(patch: Partial<Profile>) {
    if (!profile) return;
    const next = { ...profile, ...patch, updatedAt: new Date().toISOString() };
    setProfile(next); await saveProfile(next);
  }
  async function addWater(amountMl: number) {
    if (!Number.isFinite(amountMl) || amountMl < 1 || amountMl > 2000) { showToast('Bitte eine Menge zwischen 1 und 2.000 ml eingeben.'); return; }
    await db.waterEntries.add({ id: uid(), date: selectedDate, amountMl, createdAt: new Date().toISOString() });
    await refreshDaily(selectedDate); await refreshHistory(); showToast(`${amountMl} ml Wasser eingetragen.`);
  }
  async function deleteEntry(id: string) {
    await db.diaryEntries.delete(id); await refreshDaily(selectedDate); await refreshHistory(); showToast('Eintrag entfernt.');
  }
  async function toggleFavorite(food: FoodProduct) {
    const wasFavorite = savedFoods.some(saved => {
      if (food.source === 'open-food-facts') return Boolean(saved.isFavorite) && ((food.sourceId && saved.sourceId === food.sourceId) || (food.barcode && saved.barcode === food.barcode) || (saved.source === food.source && saved.name.toLocaleLowerCase('de-DE') === food.name.toLocaleLowerCase('de-DE') && saved.brand === food.brand));
      return saved.source === 'custom' && saved.id === food.id && Boolean(saved.isFavorite);
    });
    await toggleFoodFavorite(food);
    await refreshSavedFoods();
    showToast(wasFavorite ? 'Aus Favoriten entfernt.' : 'Zu Favoriten hinzugefügt.');
  }
  async function addCustomFood(food: Omit<FoodProduct, 'id' | 'source' | 'updatedAt'>) {
    await createCustomFood(food);
    await refreshSavedFoods();
    showToast('Eigenes Lebensmittel gespeichert.');
  }
  async function deleteOwnFood(food: FoodProduct) {
    if (food.id == null) return;
    await removeCustomFood(food.id);
    await refreshSavedFoods();
    showToast('Eigenes Lebensmittel gelöscht.');
  }
  async function saveGeminiKeyForAccount(key: string) {
    await savePookaloriesGeminiKey(key);
    setRecipeIdeas([]);
    setRecipeError('');
    if (key.trim()) void loadRecipeIdeas(true);
  }

  async function finishAppTutorial() {
    try {
      await markPookaloriesTutorialCompleted();
      setTutorialCompleted(true);
    } catch (error) {
      setToast('Die Einführung konnte nicht mit deinem Konto synchronisiert werden. ' + (error instanceof Error ? error.message : 'Bitte prüfe deine Verbindung.'));
    }
    setPage('dashboard');
    setEntryMode('authenticated');
  }

  async function loadRecipeIdeas(force = false) {
    if (recipeLoading || (!force && recipeIdeas.length > 0)) return;
    const cacheKey = 'pookalories-recipe-ideas-' + today() + '-' + (veganOnly ? 'vegan' : 'all');
    if (!force) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as RecipeIdea[];
          if (Array.isArray(parsed) && parsed.length === 7 && mealTypes.every(type => parsed.some(item => item.meal === type))) { setRecipeIdeas(parsed); return; }
        }
      } catch { /* Beschädigter Cache wird ignoriert und neu geladen. */ }
    }
    if (!getAiApiKey()) {
      setRecipeIdeas(veganOnly ? fallbackVeganRecipes : fallbackRecipes);
      setRecipeError('Pookie zeigt dir sieben Basisrezepte. Mit einem Gemini-Key kannst du zusätzlich persönliche Rezeptideen generieren.');
      return;
    }
    setRecipeLoading(true); setRecipeError('');
    try {
      const response = await fetch(apiUrl('/api/ai/recipe-ideas'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...aiRequestHeaders() },
        body: JSON.stringify({
          calorieGoal: profile?.calorieGoal ?? 2000,
          proteinGoalG: profile?.proteinGoalG ?? 100,
          preferences: savedFoods.filter(food => food.isFavorite).slice(0, 8).map(food => food.name),
          veganOnly,
        }),
        signal: AbortSignal.timeout(65000),
      });
      const data = await response.json() as { recipes?: RecipeIdea[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'Rezeptideen sind gerade nicht verfügbar.');
      const validMeals = new Set<MealType>(mealTypes);
      const valid = Array.isArray(data.recipes) ? data.recipes.filter(item =>
        validMeals.has(item.meal) && typeof item.title === 'string' && item.title.trim().length > 0 &&
        typeof item.description === 'string' && item.description.trim().length > 0 &&
        typeof item.flexibleTip === 'string' && item.flexibleTip.trim().length > 0 &&
        Number.isFinite(item.prepMinutes) && item.prepMinutes > 0 &&
        (['kcal', 'proteinG', 'carbsG', 'fatG'] as const).every(key => Number.isFinite(Number(item[key])) && Number(item[key]) >= 0) &&
        Array.isArray(item.ingredients) && item.ingredients.length >= 2 && item.ingredients.every(value => typeof value === 'string' && value.trim().length > 0) &&
        Array.isArray(item.steps) && item.steps.length >= 2 && item.steps.every(value => typeof value === 'string' && value.trim().length > 0) &&
        typeof item.isVegan === 'boolean' && (!veganOnly || item.isVegan)
      ).slice(0, 7) : [];
      if (valid.length !== 7 || !mealTypes.every(type => valid.some(item => item.meal === type))) throw new Error('Die KI hat keine sieben vollständigen Rezeptideen geliefert. Bitte erneut versuchen.');
      setRecipeIdeas(valid);
      try { localStorage.setItem(cacheKey, JSON.stringify(valid)); } catch { /* Rezeptideen bleiben im React-State verfügbar. */ }
    } catch (error) {
      setRecipeIdeas(current => current.length ? current : (veganOnly ? fallbackVeganRecipes : fallbackRecipes));
      setRecipeError(`${error instanceof Error ? error.message : 'Rezeptideen konnten nicht geladen werden.'} Sieben Basisrezepte bleiben verfügbar.`);
    } finally { setRecipeLoading(false); }
  }
  function useRecipeIdea(recipe: RecipeIdea) {
    setMeal(recipe.meal);
    setMealDescription(`${recipe.title}: ${recipe.ingredients.join(', ')}`);
    setMealEstimate(null); setMealAiMessage('Rezept übernommen. Pookie kann die Zutaten jetzt für dein Tagebuch analysieren.');
    setPage('diary');
  }

  async function runFoodSearch() {
    const query = searchText.trim().replace(/\s+/g, ' ');
    if (query.length < 2) { setSearchError('Bitte mindestens zwei Zeichen eingeben.'); return; }
  
    const normalizedQuery = query.toLocaleLowerCase('de-DE');
    const localMatches = savedFoods.filter(food =>
      (food.name + ' ' + (food.brand ?? '')).toLocaleLowerCase('de-DE').includes(normalizedQuery)
    ).slice(0, 8);
  
    // Show personal foods immediately while Open Food Facts loads or Render wakes up.
    setFoods(localMatches);
    setSearching(true);
    setSearchError('');
    try {
      const remoteFoods = await searchOpenFoodFacts(query);
      const seen = new Set<string>();
      const combined = [...localMatches, ...remoteFoods].filter(food => {
        const key = (food.sourceId ?? food.barcode ?? food.name.toLocaleLowerCase('de-DE')) + '|' + (food.brand ?? '');
        if (seen.has(key.toLocaleLowerCase('de-DE'))) return false;
        seen.add(key.toLocaleLowerCase('de-DE'));
        return true;
      });
      setFoods(combined.slice(0, 28));
    } catch (error) {
      setSearchError(localMatches.length
        ? 'Open Food Facts ist gerade nicht erreichbar. Deine gespeicherten Treffer werden trotzdem angezeigt.'
        : error instanceof Error ? error.message : 'Suche fehlgeschlagen.');
    } finally { setSearching(false); }
  }
  async function runBarcodeSearch(value = barcode) {
    const lookup = value.trim();
    setBarcode(lookup);
    if (!/^\d{8,14}$/.test(lookup)) { setSearchError('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben.'); return; }
    setSearching(true); setSearchError('');
    try { const product = await findOpenFoodFactsBarcode(lookup); setSelectedFood(product); setGrams('100'); }
    catch (e) { setSearchError(e instanceof Error ? e.message : 'Barcode nicht gefunden.'); }
    finally { setSearching(false); }
  }
  function handleBarcodeDetected(code: string) {
    setPage('foods');
    setBarcode(code);
    void runBarcodeSearch(code);
  }
  function analyzeMealDescription() {
    const description = mealDescription.trim();
    if (description.length < 2) { showToast('Beschreibe bitte kurz deine Mahlzeit.'); return; }

    // Erst lokal antworten, damit das Tracking nicht auf einen Netzwerkaufruf warten muss.
    const requestId = ++mealAnalysisRequest.current;
    const localEstimate = estimateMealFromText(description, savedFoods.filter(food => food.source === 'custom' || food.isFavorite));
    setMealEstimate(localEstimate);
    setMealSuggestionLookups({});
    if (!localEstimate.components.length && !localEstimate.unmatched.length) {
      setMealAiAnalyzing(false);
      setMealAiMessage('Ich konnte keine Lebensmittel sicher erkennen. Ergänze bitte ein paar Zutaten oder nutze die Produktsuche.');
      showToast('Ich konnte in der Beschreibung keine Lebensmittel erkennen.');
      return;
    }

    if (!getAiApiKey()) {
      setMealAiAnalyzing(false);
      setMealAiMessage(localEstimate.unmatched.length
        ? 'Sofort lokal analysiert. Ohne Gemini-Key kannst du unbekannte Begriffe unten einzeln über Open Food Facts suchen.'
        : 'Lokal analysiert. Für eine zusätzliche Kontextprüfung kannst du deinen Gemini-Key in den Einstellungen hinterlegen.');
      return;
    }

    setMealAiAnalyzing(true);
    setMealAiMessage('Pookie prüft jetzt den vollständigen Satz, Produktnamen und den Zusammenhang aller erkannten Lebensmittel …');
    void (async () => {
      try {
        const response = await fetch(apiUrl('/api/ai/meal-estimate'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...aiRequestHeaders() },
          body: JSON.stringify({
            text: description,
            detected: localEstimate.components.map(item => ({ name: item.foodName, grams: item.grams })),
            unmatched: localEstimate.unmatched,
          }),
          signal: AbortSignal.timeout(18000),
        });
        const data = await response.json() as AiMealEstimateResult & { error?: string };
        if (!response.ok) throw new Error(data.error || 'Die KI-Ergänzung ist gerade nicht verfügbar.');
        if (requestId !== mealAnalysisRequest.current) return;
        const enriched = mergeAiMealEstimate(localEstimate, data);
        setMealEstimate(enriched);
        setMealAiMessage(enriched.unmatched.length
          ? 'Pookie hat die Analyse ergänzt. Bitte prüfe die noch offenen Zutaten und alle geschätzten Mengen.'
          : 'Pookie hat die unbekannten Zutaten geprüft und die Analyse ergänzt. Bitte prüfe die geschätzten Mengen.');
      } catch (error) {
        if (requestId !== mealAnalysisRequest.current) return;
        setMealAiMessage(`${error instanceof Error ? error.message : 'KI-Ergänzung fehlgeschlagen.'} Die sofortige lokale Analyse bleibt erhalten.`);
      } finally {
        if (requestId === mealAnalysisRequest.current) setMealAiAnalyzing(false);
      }
    })();
  }
  async function analyzeMealPhoto(file: File) {
    if (!getAiApiKey()) {
      showToast('Für die KI-Fotoanalyse benötigst du deinen Google-Gemini-Key in den Einstellungen.');
      return;
    }
    const requestId = ++mealAnalysisRequest.current;
    setMealAiAnalyzing(true);
    setMealAiMessage('Foto wird vorbereitet …');
    setMealEstimate(null);
    setMealPhotoPreview('');
    setMealSuggestionLookups({});
    try {
      const photo = await prepareMealPhoto(file);
      if (requestId !== mealAnalysisRequest.current) return;
      setMealPhotoPreview(photo.preview);
      setMealAiMessage('Pookie erkennt die Lebensmittel und schätzt die Portionen …');
      const response = await fetch(apiUrl('/api/ai/meal-photo-estimate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...aiRequestHeaders() },
        body: JSON.stringify({ image: { mimeType: photo.mimeType, data: photo.data }, context: mealDescription.trim() }),
        signal: AbortSignal.timeout(45000),
      });
      const data = await response.json().catch(() => ({})) as AiMealEstimateResult & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Die KI-Fotoanalyse ist gerade nicht verfügbar.');
      if (requestId !== mealAnalysisRequest.current) return;
      const estimate = createPhotoMealEstimate(data);
      setMealEstimate(estimate);
      setMealAiMessage(estimate.components.length
        ? 'Foto analysiert. Bitte prüfe die erkannten Lebensmittel, Mengen und Nährwerte vor dem Speichern.'
        : 'Auf dem Foto konnten keine Lebensmittel sicher erkannt werden. Du kannst eine Beschreibung ergänzen oder ein anderes Foto aufnehmen.');
      if (!mealDescription.trim()) {
        const detectedNames = estimate.components.map(item => item.foodName).join(', ');
        setMealDescription(detectedNames ? 'Fotoanalyse: ' + detectedNames : 'Fotoanalyse der Mahlzeit');
      }
    } catch (error) {
      if (requestId !== mealAnalysisRequest.current) return;
      setMealAiMessage((error instanceof Error ? error.message : 'Die Fotoanalyse ist fehlgeschlagen.') + ' Du kannst die Mahlzeit weiterhin beschreiben.');
    } finally {
      if (requestId === mealAnalysisRequest.current) setMealAiAnalyzing(false);
    }
  }
  async function searchUnknownMealTerm(term: string) {
    if (!mealEstimate?.unmatched.includes(term)) return;
    setMealSuggestionLookups(current => ({ ...current, [term]: { status: 'loading', products: [] } }));
    try {
      const products = await searchOpenFoodFacts(term);
      const normalizedTerm = term.toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const ranked = products
        .map(product => {
          const name = `${product.name} ${product.brand ?? ''}`.toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const score = name.startsWith(normalizedTerm) ? 3 : name.includes(normalizedTerm) ? 2 : 1;
          return { product, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 4)
        .map(item => item.product);
      setMealSuggestionLookups(current => ({ ...current, [term]: { status: 'done', products: ranked, message: ranked.length ? undefined : 'Keine passenden Produkte mit Kalorienangaben gefunden.' } }));
    } catch (error) {
      setMealSuggestionLookups(current => ({ ...current, [term]: { status: 'error', products: [], message: error instanceof Error ? error.message : 'Produktsuche fehlgeschlagen.' } }));
    }
  }
  function useUnknownMealSuggestion(term: string, food: FoodProduct) {
    mealAnalysisRequest.current += 1;
    setMealAiAnalyzing(false);
    setMealEstimate(current => {
      if (!current || !current.unmatched.includes(term)) return current;
      const grams = food.portionGrams && food.portionGrams > 0 ? food.portionGrams : 100;
      const factor = grams / 100;
      const component = {
        id: `off-${food.sourceId ?? food.name}-${uid()}`,
        foodName: food.brand ? `${food.name} · ${food.brand}` : food.name,
        grams,
        portionDescription: `${fmt(grams)} g Startwert aus Open Food Facts – bitte Menge prüfen`,
        portionWasEstimated: true,
        confidencePercent: food.dataQuality === 'high' ? 78 : food.dataQuality === 'medium' ? 72 : 62,
        kcalPer100g: food.kcalPer100g,
        proteinPer100g: food.proteinPer100g,
        carbsPer100g: food.carbsPer100g,
        fatPer100g: food.fatPer100g,
        kcal: food.kcalPer100g * factor,
        proteinG: food.proteinPer100g * factor,
        carbsG: food.carbsPer100g * factor,
        fatG: food.fatPer100g * factor,
      };
      return summarizeMealEstimate([...current.components, component], current.unmatched.filter(item => item !== term));
    });
    setMealSuggestionLookups(current => { const next = { ...current }; delete next[term]; return next; });
    showToast(`${food.name} zur Mahlzeit ergänzt. Bitte die vorgeschlagene Menge prüfen.`);
  }
  function updateEstimatedComponent(id: string, grams: number) {
    // Manual edits take precedence over a still-running background AI refinement.
    mealAnalysisRequest.current += 1;
    setMealAiAnalyzing(false);
    setMealEstimate(current => {
      if (!current) return current;
      const components = current.components.map(component => component.id === id ? recalculateMealComponent(component, grams) : component);
      return summarizeMealEstimate(components, current.unmatched);
    });
  }
  async function addEstimatedMealToDiary() {
    if (!mealEstimate || !mealEstimate.components.length) return;
    if (mealEstimate.unmatched.length) { showToast('Bitte kläre zuerst die nicht erkannten Lebensmittel.'); return; }
    if (mealEstimate.components.some(component => component.grams <= 0)) { showToast('Bitte prüfe die Portionsmengen.'); return; }
    const description = mealDescription.trim() || ('Fotoanalyse: ' + mealEstimate.components.map(component => component.foodName).join(', '));
    const entry: DiaryEntry = {
      id: uid(), date: selectedDate, meal, foodName: description, foodSource: 'custom',
      grams: mealEstimate.components.reduce((sum, component) => sum + component.grams, 0),
      kcal: mealEstimate.kcal, proteinG: mealEstimate.proteinG, carbsG: mealEstimate.carbsG, fatG: mealEstimate.fatG,
      createdAt: new Date().toISOString(), entryType: 'estimated-meal', inputDescription: description,
      confidencePercent: mealEstimate.confidencePercent, confidenceKind: 'portion-estimate',
      confidenceNote: 'Orientierungswert aus Lebensmittelerkennung und typischen Portionsannahmen – keine gemessene Trefferquote.',
      components: mealEstimate.components,
    };
    await db.diaryEntries.add(entry); setRecentEntryId(entry.id); window.setTimeout(() => setRecentEntryId(current => current === entry.id ? null : current), 2200);
    setMealDescription(''); setMealEstimate(null); setMealPhotoPreview('');
    await refreshDaily(selectedDate); await refreshHistory(); setPage('diary'); showToast('Mahlzeit wurde für den ausgewählten Tag gespeichert.');
  }

  async function addFoodToDiary() {
    if (!selectedFood || !profile) return;
    const amount = Number(grams);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 5000) { showToast('Bitte eine Menge zwischen 1 und 5.000 g eingeben.'); return; }
    const factor = amount / 100;
    const entry: DiaryEntry = {
      id: uid(), date: selectedDate, meal, foodName: selectedFood.name, foodSource: selectedFood.source,
      grams: amount, kcal: selectedFood.kcalPer100g * factor, proteinG: selectedFood.proteinPer100g * factor,
      carbsG: selectedFood.carbsPer100g * factor, fatG: selectedFood.fatPer100g * factor, createdAt: new Date().toISOString(),
      entryType: 'single-food', confidencePercent: selectedFood.dataQuality === 'high' ? 95 : selectedFood.dataQuality === 'medium' ? 82 : 65,
      confidenceKind: 'database-quality', confidenceNote: 'Datenqualitätswert anhand der verfügbaren Nährwertfelder in Open Food Facts; keine gemessene Produktgenauigkeit.',
    };
    await db.diaryEntries.add(entry); setRecentEntryId(entry.id); window.setTimeout(() => setRecentEntryId(current => current === entry.id ? null : current), 2200); setSelectedFood(null); await refreshDaily(selectedDate); await refreshHistory(); setPage('diary'); showToast(`Lebensmittel für ${dayLabel(selectedDate)} hinzugefügt.`);
  }
  async function addWeight() {
    const weightKg = Number(weightInput.replace(',', '.'));
    if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) { showToast('Bitte ein Gewicht zwischen 20 und 400 kg eingeben.'); return; }
    await db.weightEntries.add({ id: uid(), date: selectedDate, weightKg, createdAt: new Date().toISOString() });
    setWeightInput(''); await refreshDaily(selectedDate); await refreshHistory(); showToast('Gewicht gespeichert.');
  }
  function defaultTrainingPreferences(): TrainingPreferences {
    return { id: 'local', goal: 'fitness', experience: 'beginner', daysPerWeek: 3, sessionMinutes: 45, equipment: 'bodyweight', bodyWeightKg: 75, updatedAt: new Date().toISOString() };
  }
  async function saveTrainingPrefs(next: TrainingPreferences) {
    setTrainingPreferences(next); await saveTrainingPreferences(next);
  }
  function localTrainingPlan(preferences: TrainingPreferences): TrainingPlan {
    const patterns = preferences.goal === 'endurance'
      ? [['walking-brisk','cycling-moderate','running-jog'], ['rowing-moderate','swimming','walking-brisk'], ['cycling-moderate','running-jog','stairs']]
      : preferences.equipment === 'bodyweight'
        ? [['bodyweight-general','calisthenics-moderate','walking-brisk'], ['bodyweight-vigorous','bodyweight-general','walking-easy'], ['calisthenics-moderate','bodyweight-general','cycling-leisure']]
        : [['strength-general','strength-circuit','walking-brisk'], ['bodyweight-general','strength-general','rowing-moderate'], ['strength-circuit','strength-general','cycling-leisure']];
    const sessions = Array.from({ length: preferences.daysPerWeek }, (_, index) => {
      const ids = patterns[index % patterns.length];
      return { id: uid(), dayNumber: index + 1, title: `${['Ganzkörper A','Ganzkörper B','Ganzkörper C','Aktive Einheit','Ausdauer'][index % 5]}`, focus: preferences.goal === 'endurance' ? 'Ausdauer und Grundlagentraining' : preferences.goal === 'strength' ? 'Kraft und Technik' : preferences.goal === 'muscle' ? 'Muskelaufbau und Ganzkörper' : 'Allgemeine Fitness', durationMinutes: preferences.sessionMinutes, exercises: ids.map((activityId, i) => ({ id: uid(), activityId, name: getActivity(activityId).name, sets: i === 0 ? 3 : 2, reps: i === 2 ? '10–15 Min.' : preferences.experience === 'beginner' ? '8–12' : '10–15', restSeconds: 60 })) } as PlannedWorkout;
    });
    return { id: 'current', generatedAt: new Date().toISOString(), preferences, sessions };
  }
  async function searchFitnessExercises() {
    const query = fitnessSearch.trim().replace(/\s+/g, ' ');
    if (query.length < 2) { setFitnessSearchError('Bitte mindestens zwei Zeichen eingeben.'); return; }
    setFitnessSearching(true); setFitnessSearchError('');
    try {
      const response = await fetch(apiUrl(`/api/fitness/exercises?q=${encodeURIComponent(query)}`), { signal: AbortSignal.timeout(15000) });
      const data = await response.json() as { exercises?: ExternalExercise[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'Die Übungsdatenbank konnte nicht geladen werden.');
      setFitnessExercises(Array.isArray(data.exercises) ? data.exercises : []);
      if (!Array.isArray(data.exercises) || !data.exercises.length) setFitnessSearchError('Keine passenden Übungen gefunden. Probiere einen allgemeineren Begriff.');
    } catch (error) {
      setFitnessSearchError(error instanceof Error ? error.message : 'Die Übungsdatenbank ist gerade nicht erreichbar.');
      setFitnessExercises([]);
    } finally { setFitnessSearching(false); }
  }

  async function generateTrainingPlan(preferencesOverride?: TrainingPreferences) {
    const requestedPreferences = preferencesOverride ?? trainingPreferences;
    if (!requestedPreferences || trainingLoading) return;
    setTrainingLoading(true); setTrainingError('');
    try {
      if (!getAiApiKey()) throw new Error('Kein Gemini-Key hinterlegt. Es wird ein sinnvoller Basisplan für deine Angaben erstellt.');
      const response = await fetch(apiUrl('/api/ai/training-plan'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...aiRequestHeaders() },
        body: JSON.stringify({ preferences: requestedPreferences, activities: exerciseCatalog.map(({ id, name, category, met, description }) => ({ id, name, category, met, description })) }),
        signal: AbortSignal.timeout(25000),
      });
      const data = await response.json() as { sessions?: Array<{ title: string; focus: string; durationMinutes: number; exercises: Array<{ activityId: string; name: string; sets: number; reps: string; restSeconds: number }> }>; error?: string };
      if (!response.ok) throw new Error(data.error || 'Der Trainingsplan konnte nicht erstellt werden.');
      const sessions = Array.isArray(data.sessions) ? data.sessions.slice(0, requestedPreferences.daysPerWeek).map((session, index) => ({
        id: uid(), dayNumber: index + 1, title: String(session.title || `Training ${index + 1}`).slice(0, 80), focus: String(session.focus || 'Ganzkörper').slice(0, 140), durationMinutes: Math.max(15, Math.min(120, Number(session.durationMinutes) || requestedPreferences.sessionMinutes)),
        exercises: (Array.isArray(session.exercises) ? session.exercises : []).slice(0, 8).map(exercise => { const activity = getActivity(exercise.activityId); return { id: uid(), activityId: activity.id, name: String(exercise.name || activity.name).trim().slice(0, 100) || activity.name, sets: Math.max(1, Math.min(6, Number(exercise.sets) || 3)), reps: String(exercise.reps || '8–12').slice(0, 30), restSeconds: Math.max(20, Math.min(180, Number(exercise.restSeconds) || 60)) }; }),
      })) : [];
      if (sessions.length < 1 || sessions.some(session => !session.exercises.length)) throw new Error('Die KI-Antwort war unvollständig. Bitte erneut versuchen.');
      const plan: TrainingPlan = { id: 'current', generatedAt: new Date().toISOString(), preferences: requestedPreferences, sessions };
      setTrainingPlan(plan); await saveCurrentTrainingPlan(plan); showToast('Dein Trainingsplan wurde erstellt.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Trainingsplan konnte nicht erstellt werden.';
      const plan = localTrainingPlan(requestedPreferences);
      setTrainingPlan(plan); await saveCurrentTrainingPlan(plan);
      setTrainingError(`${message} Der Basisplan ist sofort verfügbar und kann später durch einen KI-Plan ersetzt werden.`);
      showToast('Basis-Trainingsplan erstellt.');
    } finally { setTrainingLoading(false); }
  }
  async function completeWorkout(workout: PlannedWorkout) {
    if (!trainingPlan) return;
    const existing = await db.workoutSessions.where('date').equals(selectedDate).filter(item => item.plannedWorkoutId === workout.id).first();
    if (existing) { showToast('Dieses Training ist für den ausgewählten Tag bereits abgehakt.'); return; }
    const met = workout.exercises.reduce((sum, item) => sum + getActivity(item.activityId).met, 0) / Math.max(1, workout.exercises.length);
    const durationMinutes = workout.durationMinutes;
    const session: WorkoutSession = { id: uid(), date: selectedDate, planId: trainingPlan.id, plannedWorkoutId: workout.id, title: workout.title, focus: workout.focus, durationMinutes, met, bodyWeightKg: trainingPlan.preferences.bodyWeightKg, activeKcal: estimateActiveCalories(met, trainingPlan.preferences.bodyWeightKg, durationMinutes), completedAt: new Date().toISOString() };
    await db.workoutSessions.add(session); await refreshDaily(selectedDate); await refreshHistory(); showToast(`Training abgehakt: ca. ${fmt(session.activeKcal)} aktive kcal geschätzt.`);
  }
  async function syncHealthSteps() {
    if (healthSyncing) return;
    setHealthSyncing(true);
    try {
      const result = await readHealthConnectSteps(selectedDate);
      if (!result.available) throw new Error(result.source);
      const summary: DailyStepSummary = { id: selectedDate, date: selectedDate, steps: result.steps, source: result.source, updatedAt: new Date().toISOString() };
      await db.stepSummaries.put(summary); setStepsForDay(summary); await refreshHistory();
      showToast(`${fmt(result.steps)} Schritte aus Health Connect übernommen.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Health Connect konnte nicht gelesen werden.';
      showToast(message);
    } finally { setHealthSyncing(false); }
  }

  async function sendChat() {
    const message = chatInput.trim();
    if (!message || chatBusy) return;
    const userMessage: ChatMessage = { id: uid(), role: 'user', content: message, createdAt: new Date().toISOString() };
    const assistantId = uid();
    await db.chatMessages.add(userMessage);
    setChatMessages(prev => [...prev, userMessage]);
    setChatInput(''); setChatBusy(true);
    let content = '';
    const updateAssistant = (next: string) => setChatMessages(prev => {
      const existing = prev.some(item => item.id === assistantId);
      const message: ChatMessage = { id: assistantId, role: 'assistant', content: next, createdAt: new Date().toISOString() };
      return existing ? prev.map(item => item.id === assistantId ? message : item) : [...prev, message];
    });
    try {
      const response = await fetch(apiUrl('/api/ai/chat-stream'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...aiRequestHeaders() },
        body: JSON.stringify({ message, history: chatMessages.slice(-4).map(item => ({ role: item.role, content: item.content })), context: { calorieGoal: profile?.calorieGoal, eatenKcal: Math.round(totals.kcal), proteinG: Math.round(totals.proteinG), carbsG: Math.round(totals.carbsG), fatG: Math.round(totals.fatG) } }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Pookie AI ist gerade nicht verfügbar.');
      }
      if (!response.body) throw new Error('Der Browser unterstützt die gestreamte Antwort nicht.');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const event = JSON.parse(raw) as { text?: string; error?: string; done?: boolean };
          if (event.error) throw new Error(event.error);
          if (event.text) { content += event.text; updateAssistant(content); }
        }
      }
      if (!content.trim()) throw new Error('Die KI hat keine Antwort zurückgegeben.');
      const assistant: ChatMessage = { id: assistantId, role: 'assistant', content, createdAt: new Date().toISOString() };
      await db.chatMessages.add(assistant);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unbekannter Fehler';
      content = content ? `${content}\n\n[Antwort unterbrochen: ${msg}]` : `Ich bin gerade nicht erreichbar: ${msg}\n\nPrüfe, ob der Pookalories-Server läuft und ein Gemini-Key hinterlegt ist.`;
      const assistant: ChatMessage = { id: assistantId, role: 'assistant', content, createdAt: new Date().toISOString() };
      updateAssistant(content);
      await db.chatMessages.add(assistant);
    } finally { setChatBusy(false); }
  }
  async function exportData() {
    const data = await exportAllData(true); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `pookalories-backup-${today()}.json`; a.click(); URL.revokeObjectURL(url);
  }
  async function importData(file?: File) {
    if (!file) return;
    try { const payload = JSON.parse(await file.text()); await importAllData(payload); const p = await getProfile(); const pref = await getPreferences(); setProfile(p); setTheme(pref.theme); await Promise.all([refreshDaily(selectedDate), refreshSavedFoods(), refreshHistory()]); showToast('Backup erfolgreich importiert.'); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Import fehlgeschlagen.'); }
  }

  function launchQuickAction(action: 'meal' | 'photo' | 'voice' | 'barcode' | 'food') {
    setQuickActionsOpen(false);
    setMeal(selectedMeal);
    if (action === 'meal') {
      setMealDescription('');
      setPage('diary');
      return;
    }
    if (action === 'food') {
      setSearchText('');
      setPage('foods');
      return;
    }
    setPendingCaptureAction(action);
    setPage(action === 'barcode' ? 'foods' : 'diary');
  }

  useEffect(() => {
    if (!pendingCaptureAction) return;
    const targetPage = pendingCaptureAction === 'barcode' ? 'foods' : 'diary';
    if (page !== targetPage) return;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('pookalories:quick-action', { detail: pendingCaptureAction }));
        setPendingCaptureAction(null);
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [page, pendingCaptureAction]);

  const navItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: House }, { id: 'diary', label: 'Tagebuch', icon: BookOpen },
    { id: 'recipes', label: 'Rezeptideen', icon: ChefHat }, { id: 'mascot', label: 'Pookie & Shop', icon: Heart },
    { id: 'friends', label: 'Freunde', icon: Users }, { id: 'foods', label: 'Lebensmittel', icon: Search },
    { id: 'training', label: 'Training', icon: Dumbbell }, { id: 'progress', label: 'Activity', icon: Activity },
  ];
  const secondaryItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'ai', label: 'Pookie AI', icon: Bot }, { id: 'settings', label: 'Einstellungen', icon: Settings },
  ];
  const dateLabel = dayLabel(selectedDate);
  const greeting = new Date().getHours() < 11 ? 'Guten Morgen' : new Date().getHours() < 18 ? 'Hallo' : 'Guten Abend';

  if (!ready || !profile || entryMode === 'checking') return <div className="loading-screen"><Pookie size={72}/><strong>Pookalories wird vorbereitet …</strong></div>;
  if (entryMode === 'welcome') return <div className="entry-screen">
    <div className="entry-brand"><div className="brand-mark"><img src={pookieLogo} alt="" /></div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
    <div className="entry-layout">
      <section className="entry-welcome">
        <div className="entry-mascot"><Pookie size={104}/></div>
        <span className="entry-eyebrow">DEIN ALLTAG. DEIN WOHLBEFINDEN.</span>
        <h1>Schön, dass du da bist.</h1>
        <p>Tracke Mahlzeiten, behalte deine Fortschritte im Blick und finde deinen eigenen Rhythmus – ganz ohne Druck.</p>
        <div className="entry-benefits">
          <div><CheckCircle2 size={17}/><span>Dein Ernährungstagebuch und deine Tagesübersicht</span></div>
          <div><CheckCircle2 size={17}/><span>Rezepte, Training und Fortschritte an einem Ort</span></div>
          <div><CheckCircle2 size={17}/><span>Kostenlos nutzbar – auch ohne Konto</span></div>
        </div>
      </section>
      <div className="entry-auth-panel"><AuthPanel variant="welcome" onGuestContinue={() => setEntryMode('guest')}/></div>
    </div>
    <p className="entry-footnote">Ohne Login bleiben deine Daten auf diesem Gerät. Mit einem Konto kannst du sie zwischen Geräten synchronisieren.</p>
  </div>;

  if (entryMode === 'account-setup-error') return <div className="entry-screen gemini-onboarding-screen">
    <div className="entry-brand"><div className="brand-mark"><img src={pookieLogo} alt="" /></div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
    <section className="card account-setup-error-card">
      <span className="gemini-step-label">KONTO-EINRICHTUNG</span>
      <h1>Ein letzter Datenbank-Schritt fehlt.</h1>
      <p>Damit dein Gemini-Key und der Tutorial-Fortschritt mit deinem Pookalories-Konto synchronisiert werden können, muss einmalig die neue Supabase-Migration ausgeführt werden.</p>
      <p className="account-setup-error-message">{accountSetupError}</p>
      <a className="primary-button" href="https://github.com/pookalories/Pookalories/blob/main/supabase/migrations/20261211_account_settings.sql" target="_blank" rel="noopener noreferrer">SQL-Migration öffnen <span aria-hidden="true">↗</span></a>
      <button type="button" className="secondary-button" onClick={() => void prepareAccountEntry()}>Erneut versuchen</button>
    </section>
  </div>;

  if (entryMode === 'gemini-create') return <div className="entry-screen gemini-onboarding-screen">
    <div className="entry-brand"><div className="brand-mark"><img src={pookieLogo} alt="" /></div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
    <div className="gemini-onboarding-layout">
      <section className="gemini-onboarding-intro">
        <div className="entry-mascot"><Pookie size={96}/></div>
        <span className="entry-eyebrow">SCHRITT 2 VON 3</span>
        <h1>Jetzt holen wir Pookie seinen Gemini-Key.</h1>
        <p>Du brauchst einen persönlichen Google-Gemini-API-Key, damit Pookie Mahlzeiten analysieren, Rezepte erstellen und dir im Alltag helfen kann.</p>
        <div className="gemini-onboarding-benefits">
          <div><CheckCircle2 size={17}/><span>Dein eigener Google-API-Key</span></div>
          <div><CheckCircle2 size={17}/><span>Du behältst die Kontrolle über dein Google-Konto</span></div>
          <div><CheckCircle2 size={17}/><span>Der Key wird lokal auf diesem Gerät gespeichert</span></div>
        </div>
      </section>
      <section className="card gemini-step-card">
        <span className="gemini-step-label">SCHRITT 2 / 3 · GOOGLE AI STUDIO</span>
        <h2>Erstelle deinen API-Key</h2>
        <p>Öffne Google AI Studio und melde dich mit deinem Google-Konto an. Erstelle dort einen API-Key für Gemini.</p>
        <a className="primary-button gemini-ai-studio-link" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">
          <Sparkles size={17}/> Google AI Studio öffnen <span aria-hidden="true">↗</span>
        </a>
        <div className="gemini-step-hint"><b>Danach:</b> Kehre zu Pookalories zurück und tippe unten auf „Weiter zur Key-Eingabe“.</div>
        <button type="button" className="secondary-button" onClick={() => { setGeminiKeyError(''); setEntryMode('gemini-key'); }}>Ich habe meinen Key – weiter zur Eingabe <span aria-hidden="true">→</span></button>
        <small>Google erstellt den Schlüssel. Pookalories kann ihn nicht automatisch aus deinem Google-Login auslesen.</small>
      </section>
    </div>
    <p className="entry-footnote">Dein Pookalories-Konto ist bereits angemeldet. Es fehlt nur noch die Einrichtung von Gemini.</p>
  </div>;

  if (entryMode === 'gemini-key') return <div className="entry-screen gemini-onboarding-screen">
    <div className="entry-brand"><div className="brand-mark"><img src={pookieLogo} alt="" /></div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
    <div className="gemini-onboarding-layout gemini-key-layout">
      <section className="gemini-onboarding-intro">
        <div className="entry-mascot"><Pookie size={96}/></div>
        <span className="entry-eyebrow">SCHRITT 3 VON 3</span>
        <h1>Nur noch deinen Key einfügen.</h1>
        <p>Füge hier den Schlüssel ein, den du gerade in Google AI Studio erstellt hast. Danach ist Pookalories startklar.</p>
        <div className="gemini-onboarding-benefits">
          <div><ShieldCheck size={17}/><span>Das Eingabefeld verdeckt deinen Schlüssel</span></div>
          <div><ShieldCheck size={17}/><span>Der Key bleibt auf diesem Gerät</span></div>
          <div><ShieldCheck size={17}/><span>Du kannst ihn später in den Einstellungen ändern</span></div>
        </div>
      </section>
      <section className="card gemini-step-card">
        <span className="gemini-step-label">SCHRITT 3 / 3 · KEY HINTERLEGEN</span>
        <h2>Dein persönlicher Gemini-Key</h2>
        <p>Füge den kompletten API-Key ein. Er beginnt normalerweise mit <code>AIza</code> oder <code>AQ.</code>.</p>
        <form className="gemini-key-form" onSubmit={async event => {
          event.preventDefault();
          try {
            await saveGeminiKeyForAccount(geminiKeyDraft);
            setGeminiKeyDraft('');
            setGeminiKeyError('');
            setEntryMode(tutorialCompleted ? 'authenticated' : 'tutorial');
          } catch (error) {
            setGeminiKeyError(error instanceof Error ? error.message : 'Der Gemini-Key konnte nicht gespeichert werden.');
          }
        }}>
          <label className="number-setting">
            <span>Google Gemini API-Key</span>
            <input
              type="password"
              name="gemini-api-key"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              value={geminiKeyDraft}
              onChange={event => { setGeminiKeyDraft(event.target.value); setGeminiKeyError(''); }}
              placeholder="AIza… oder AQ.…"
            />
          </label>
          {geminiKeyError && <p className="gemini-key-error" role="alert">{geminiKeyError}</p>}
          <button className="primary-button" type="submit" disabled={!geminiKeyDraft.trim()}>Key speichern und Dashboard öffnen <span aria-hidden="true">→</span></button>
        </form>
        <button type="button" className="secondary-button" onClick={() => { setGeminiKeyError(''); setEntryMode('gemini-create'); }}>Zurück zu Google AI Studio</button>
        <small>Der Schlüssel wird nur in diesem Browser bzw. auf diesem Gerät gespeichert. Er wird nicht in deinem Pookalories-Cloud-Profil abgelegt.</small>
      </section>
    </div>
    <p className="entry-footnote">Dein Schlüssel wird für deine KI-Anfragen verwendet. Du kannst ihn jederzeit unter Einstellungen ersetzen oder löschen.</p>
  </div>;

  return <div className="app-shell">
    <aside data-pookalories-tour="navigation-sidebar" className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><img src={pookieLogo} alt="" /></div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
      <div className="nav-group"><div className="nav-label">WORKSPACE</div>{navItems.map(item => <NavButton key={item.id} active={page === item.id} icon={item.icon} label={item.label} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}/>)}</div>
      <div className="nav-group"><div className="nav-label">ASSISTENT</div>{secondaryItems.map(item => <NavButton key={item.id} active={page === item.id} icon={item.icon} label={item.label} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}/>)}</div>
      <div className="sidebar-bottom"><div className="mascot-note"><Pookie size={48}/><div><b>Hey, Pookie!</b><p>Schön, dass du heute dabei bist.</p></div></div><div className="free-note"><Heart size={13}/> Kostenlos. Ohne Premium-Stufen.</div></div>
    </aside>
    {mobileMenuOpen && <button className="mobile-scrim" aria-label="Menü schließen" onClick={() => setMobileMenuOpen(false)}/>}
    <main className="main-area">
      <div className="layout-spacer layout-spacer-top" aria-hidden="true" />
      <header className="topbar" data-pookalories-tour="header"><div className="heading-wrap"><button className="mobile-menu-button" aria-label="Menü öffnen" onClick={() => setMobileMenuOpen(true)}><Menu size={20}/></button><div><h1>{page === 'dashboard' ? `${greeting} 👋` : pageTitles[page]}</h1><p>{page === 'dashboard' ? `Dein Überblick für ${dateLabel}` : dateLabel}</p></div></div>
        <div className="top-actions"><button className="icon-button" onClick={() => void changeTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Farbschema umschalten">{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button><div className="profile-avatar">P</div></div>
      </header>
      <div className={page === 'settings' ? 'auth-panel-visible' : 'auth-panel-hidden'}><AuthPanel/></div>
      {page === 'dashboard' && <><WeekCalendar selectedDate={selectedDate} trackedDates={trackedDates} onSelect={setSelectedDate} onToday={() => setSelectedDate(today())}/><DailyQuestsWidget/></>}
      {page === 'dashboard' && <Dashboard layout={dashboardLayout} profile={profile} totals={totals} entries={entries} workouts={workoutsForDay} water={waterToday} waterBottles={waterEntries.length} onNavigate={setPage} onAddWater={addWater} onQuickAdd={() => setPage('diary')} onOpenMeal={(mealType) => { setSelectedMeal(mealType); setPage('meal-detail'); }} recipes={visibleRecipeIdeas} recipesLoading={recipeLoading} recipesError={recipeError} onRecipes={() => setPage('recipes')} onUseRecipe={useRecipeIdea}/>}
      {page === 'meal-detail' && <MealDetailPage meal={selectedMeal} selectedDate={selectedDate} entries={entries.filter(entry => entry.meal === selectedMeal)} onBack={() => setPage('dashboard')} onAddDescribed={() => { setMeal(selectedMeal); setMealDescription(''); setPage('diary'); }} onAddFood={() => { setMeal(selectedMeal); setSearchText(''); setPage('foods'); }} onDelete={deleteEntry}/>}
      {page === 'diary' && <DiaryPage selectedDate={selectedDate} recentEntryId={recentEntryId} entries={entries} totals={totals} onDelete={deleteEntry} onAdd={() => setPage('foods')} mealDescription={mealDescription} setMealDescription={value => { mealAnalysisRequest.current += 1; setMealAiAnalyzing(false); setMealDescription(value); setMealEstimate(null); setMealSuggestionLookups({}); setMealAiMessage(''); }} meal={meal} setMeal={setMeal} estimate={mealEstimate} onAnalyze={analyzeMealDescription} analyzing={mealAiAnalyzing} aiMessage={mealAiMessage} onUpdateComponent={updateEstimatedComponent} onSaveEstimatedMeal={addEstimatedMealToDiary} suggestions={mealSuggestionLookups} onSearchUnknown={searchUnknownMealTerm} onUseSuggestion={useUnknownMealSuggestion} photoPreview={mealPhotoPreview} onPhotoSelected={analyzeMealPhoto} onClearPhoto={() => setMealPhotoPreview('')} onBarcodeDetected={handleBarcodeDetected}/>}
      {page === 'mascot' && <CommunityHub onOpenDiary={() => { markCommunityAction(today(), 'diary-viewed'); setPage('diary'); }} onOpenRecipes={() => setPage('recipes')} onOpenFriends={() => setPage('friends')}/>}
      {page === 'friends' && <FriendsHub/>}
      {page === 'recipes' && <RecipesPage recipes={recipesForPage} loading={recipeLoading} error={recipeError} expanded={expandedRecipes} onToggle={id => { markCommunityAction(today(), 'recipe-viewed'); setExpandedRecipes(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]); }} onRefresh={() => { setRecipeIdeas([]); setRecipeError(''); void loadRecipeIdeas(true); }} onUse={useRecipeIdea} veganOnly={veganOnly} onVeganOnlyChange={value => { setVeganOnly(value); try { localStorage.setItem('pookalories.vegan-only', String(value)); } catch { /* session preference remains active */ } setRecipeIdeas([]); setRecipeError(''); }} activeMeal={rotation.meal} nextMeal={rotation.nextMeal} countdown={rotation.countdown}/> }
      {page === 'foods' && <FoodsPage searchText={searchText} setSearchText={setSearchText} foods={foods} savedFoods={savedFoods} searching={searching} error={searchError} barcode={barcode} setBarcode={setBarcode} onSearch={runFoodSearch} onBarcode={runBarcodeSearch} onScanBarcode={handleBarcodeDetected} onSelect={food => { setSelectedFood(food); setGrams('100'); }} onToggleFavorite={toggleFavorite} onCreateCustomFood={addCustomFood} onDeleteCustomFood={deleteOwnFood}/ >}
      {page === 'training' && <TrainingPage selectedDate={selectedDate} preferences={trainingPreferences ?? defaultTrainingPreferences()} plan={trainingPlan} sessions={workoutsForDay} loading={trainingLoading} error={trainingError} onSavePreferences={saveTrainingPrefs} onGenerate={generateTrainingPlan} onComplete={completeWorkout} fitnessSearch={fitnessSearch} setFitnessSearch={setFitnessSearch} fitnessExercises={fitnessExercises} fitnessSearching={fitnessSearching} fitnessSearchError={fitnessSearchError} onSearchFitness={searchFitnessExercises}/> }
      {page === 'progress' && <ProgressPage selectedDate={selectedDate} totals={totals} entries={entries} water={waterToday} weights={weights} weightInput={weightInput} setWeightInput={setWeightInput} onAddWeight={addWeight} steps={stepsForDay} workouts={workoutsForDay} healthSyncing={healthSyncing} onSyncSteps={syncHealthSteps}/> }
      {page === 'ai' && <AiPage messages={chatMessages} input={chatInput} setInput={setChatInput} busy={chatBusy} onSend={sendChat}/>}
      {page === 'calculator' && <CalorieCalculator onBack={() => setPage('settings')} onApply={(targets) => { void updateProfile(targets); setPage('dashboard'); showToast('Deine Tagesziele wurden gespeichert.'); }}/>}
      {page === 'settings' && <SettingsPage profile={profile} onSave={updateProfile} theme={theme} onTheme={changeTheme} onExport={exportData} onImport={importData} aiApiKey={getAiApiKey()} onSaveAiApiKey={saveGeminiKeyForAccount} dashboardLayout={dashboardLayout} onDashboardLayout={changeDashboardLayout}/>}
      <div className="layout-spacer layout-spacer-bottom" aria-hidden="true" />
    </main>
    <nav className="mobile-nav" data-pookalories-tour="navigation-mobile">{[{id:'dashboard' as Page,label:'Home',icon:House},{id:'diary' as Page,label:'Tagebuch',icon:BookOpen},{id:'training' as Page,label:'Training',icon:Dumbbell},{id:'progress' as Page,label:'Activity',icon:Activity},{id:'foods' as Page,label:'Suche',icon:Search}] .map(item => { const Icon = item.icon; return <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => setPage(item.id)}><Icon size={19}/><span>{item.label}</span></button>; })}</nav>
    {quickActionsOpen && <button className="quick-launcher-scrim" aria-label="Schnellmenü schließen" onClick={() => setQuickActionsOpen(false)}/>}
    <div className={'quick-launcher ' + (quickActionsOpen ? 'is-open' : '')}>
      {quickActionsOpen && <div className="quick-launcher-menu" role="menu" aria-label="Schnellaktionen">
        <button type="button" role="menuitem" onClick={() => launchQuickAction('meal')}><Utensils size={17}/><span><b>Mahlzeit tracken</b><small>Beschreibung und Nährwerte</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('photo')}><Camera size={17}/><span><b>Foto aufnehmen</b><small>Essen fotografieren</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('voice')}><Mic size={17}/><span><b>Diktieren</b><small>Mahlzeit ins Mikrofon sprechen</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('barcode')}><ScanBarcode size={17}/><span><b>Barcode scannen</b><small>Produkt direkt erkennen</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('food')}><Search size={17}/><span><b>Lebensmittel suchen</b><small>Produktsuche öffnen</small></span></button>
      </div>}
      <button type="button" className="quick-launcher-toggle" data-pookalories-tour="quick-add" aria-label={quickActionsOpen ? 'Schnellaktionen schließen' : 'Schnellaktionen öffnen'} aria-expanded={quickActionsOpen} onClick={() => setQuickActionsOpen(value => !value)}>{quickActionsOpen ? <X size={23}/> : <Plus size={24}/>}</button>
    </div>
    {selectedFood && <FoodModal food={selectedFood} grams={grams} setGrams={setGrams} meal={meal} setMeal={setMeal} onCancel={() => setSelectedFood(null)} onAdd={addFoodToDiary}/>}
    {entryMode === 'tutorial' && <AppTutorial currentPage={page} onNavigate={nextPage => setPage(nextPage as Page)} onComplete={finishAppTutorial}/>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function NavButton({ active, icon: Icon, label, onClick }: { active: boolean; icon: typeof House; label: string; onClick: () => void }) {
  return <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}><Icon size={18}/><span>{label}</span></button>;
}

function Dashboard({ layout, profile, totals, entries, workouts, water, waterBottles, onNavigate, onAddWater, onQuickAdd, onOpenMeal, recipes, recipesLoading, recipesError, onRecipes, onUseRecipe }: {
  layout: DashboardLayout; profile: Profile; totals: DailyTotals; entries: DiaryEntry[]; workouts: WorkoutSession[]; water: number; waterBottles: number; onNavigate: (p: Page) => void; onAddWater: (amount: number) => void; onQuickAdd: () => void; onOpenMeal: (meal: MealType) => void; recipes: RecipeIdea[]; recipesLoading: boolean; recipesError: string; onRecipes: () => void; onUseRecipe: (recipe: RecipeIdea) => void;
}) {
  const remaining = Math.max(0, profile.calorieGoal - totals.kcal); const percent = Math.min(100, totals.kcal / Math.max(1, profile.calorieGoal) * 100);
  const workoutKcal = workouts.reduce((sum, item) => sum + item.activeKcal, 0);
  const mealIcons = ['☀', '◉', '☾', '♡'];
  const macros = [
    { name: 'Protein', value: totals.proteinG, goal: profile.proteinGoalG, unit: 'g', color: 'var(--purple)' },
    { name: 'Kohlenhydrate', value: totals.carbsG, goal: profile.carbsGoalG, unit: 'g', color: 'var(--orange)' },
    { name: 'Fett', value: totals.fatG, goal: profile.fatGoalG, unit: 'g', color: 'var(--pink)' },
  ];
  return <div className={'dashboard-grid dashboard-layout-' + layout}>
    <div className="dashboard-left">
      <section className="card calorie-card" data-pookalories-tour="calories"><div className="calorie-layout"><div className="calorie-ring"><svg viewBox="0 0 160 160"><circle className="ring-track" cx="80" cy="80" r="70"/><circle className="ring-value" cx="80" cy="80" r="70" style={{ strokeDashoffset: 440 - 440 * percent / 100 }}/></svg><div className="ring-center"><strong>{fmt(remaining)}</strong><span>kcal übrig</span></div></div><div className="calorie-copy"><div className="eyebrow">DEIN TAGESZIEL</div><h2>Du bist auf deinem Weg.</h2><p>Jeder kleine Schritt zählt. Bleib dran!</p><div className="stats-row"><Stat value={fmt(totals.kcal)} label="Gegessen"/><Stat value={fmt(workoutKcal)} label="Aktivität · kcal"/><Stat value={fmt(profile.calorieGoal)} label="Tagesziel"/></div></div></div></section>
      <section className="card"><CardHeader title="Deine Makros" eyebrow="HEUTE"/><div className="macro-grid">{macros.map(m => <div className="macro-card" key={m.name}><span className="macro-label"><i style={{ background: m.color }}/> {m.name}</span><b>{fmt(m.value)} g</b><small>Ziel: {fmt(m.goal)} g</small><div className="progress-track"><div className="progress-fill" style={{ width: `${Math.min(100, m.value / Math.max(m.goal, 1) * 100)}%`, background: m.color }}/></div></div>)}</div></section>
      <section className="card"><CardHeader title="Deine Mahlzeiten" eyebrow={`${entries.length} EINTRÄGE`}/><div className="meal-list">{mealTypes.map((meal, i) => { const items = entries.filter(e => e.meal === meal); const kcal = items.reduce((s,e) => s + e.kcal, 0); return <button type="button" className="meal-row meal-row-button" key={meal} onClick={() => onOpenMeal(meal)} aria-label={meal + " öffnen"}><div className="meal-icon">{mealIcons[i]}</div><div className="meal-info"><b>{meal}</b><span>{items.length ? items.map(e => e.foodName).join(', ') : 'Noch nichts eingetragen'}</span></div><b className="meal-calories">{items.length ? `${fmt(kcal)} kcal` : '–'}</b><ChevronRight size={16} className="meal-row-chevron"/></button>; })}</div><button className="outline-action" onClick={onQuickAdd}><Plus size={16}/> Mahlzeit beschreiben</button></section>
      <section className="card daily-recipe-card"><div className="recipe-section-heading"><div><div className="eyebrow">INSPIRATION FÜR HEUTE</div><h2>Was könnte ich essen?</h2><p>Eine Idee für jede Mahlzeit – ganz ohne langes Überlegen.</p></div><button className="icon-button" onClick={onRecipes} aria-label="Alle Rezeptideen öffnen"><ChevronRight size={18}/></button></div>{recipesLoading && <div className="recipe-loading"><Sparkles size={16}/> Pookie stellt Ideen zusammen …</div>}{recipesError && <div className="recipe-error"><span>{recipesError}</span><button className="text-action" onClick={onRecipes}>Rezeptideen öffnen</button></div>}{recipes.map(recipe => <div className="daily-recipe-row" key={recipe.meal}><div className="daily-recipe-copy"><span>{recipe.meal}</span><b>{recipe.title}</b><small><Clock3 size={12}/> {recipe.prepMinutes} Min. · {fmt(recipe.kcal)} kcal</small></div><button className="recipe-open-button" onClick={() => onUseRecipe(recipe)} aria-label={`${recipe.title} übernehmen`}><ChevronRight size={17}/></button></div>)}<button className="outline-action" onClick={onRecipes}><ChefHat size={16}/> Alle Rezeptideen ansehen</button></section>
    </div>
    <div className="dashboard-right">
      <section className="card"><CardHeader title="Wasser trinken" eyebrow="HYDRATION"/><div className="water-summary"><div><b>{(water/1000).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})} l</b><span>von {(profile.waterGoalMl/1000).toLocaleString('de-DE')} Litern</span></div><Droplets size={28} color="var(--purple)"/></div><div className="water-progress"><div style={{ width: `${Math.min(100, water/profile.waterGoalMl*100)}%` }}/></div><div className="bottle-count">{waterBottles} {waterBottles === 1 ? 'Flasche' : 'Flaschen'} heute erfasst</div><div className="bottle-options">{[500,750,1000,1500].map(amount => <button key={amount} className="bottle-button" onClick={() => onAddWater(amount)}><Droplets size={14}/>{(amount/1000).toLocaleString('de-DE',{maximumFractionDigits:2})} l</button>)}</div></section>
      <section className="card"><CardHeader title="Schnell hinzufügen"/><div className="quick-grid"><QuickAction icon={Plus} label="Mahlzeit beschreiben" onClick={onQuickAdd}/><QuickAction icon={ScanBarcode} label="Barcode" onClick={() => onNavigate('foods')}/><QuickAction icon={Bot} label="Pookie AI" onClick={() => onNavigate('ai')}/><QuickAction icon={Activity} label="Fortschritt" onClick={() => onNavigate('progress')}/></div></section>
      <section className="card pookie-card"><div><CardHeader title="Dein Pookie-Moment"/><p>Du musst nicht perfekt sein. Bleib neugierig, tracke in deinem Tempo und feiere kleine Fortschritte.</p></div><Pookie size={74}/></section>
    </div>
  </div>;
}
function MealDetailPage({ meal, selectedDate, entries, onBack, onAddDescribed, onAddFood, onDelete }: {
  meal: MealType; selectedDate: string; entries: DiaryEntry[];
  onBack: () => void; onAddDescribed: () => void; onAddFood: () => void; onDelete: (id: string) => void;
}) {
  const totals = entries.reduce((sum, entry) => ({
    kcal: sum.kcal + entry.kcal, proteinG: sum.proteinG + entry.proteinG,
    carbsG: sum.carbsG + entry.carbsG, fatG: sum.fatG + entry.fatG,
  }), initialTotals);
  return <div className="page-content meal-detail-page">
    <button className="secondary-button meal-detail-back" onClick={onBack}><ChevronLeft size={16}/> Zurück zum Dashboard</button>
    <section className="card">
      <div className="meal-detail-heading"><div><span className="eyebrow">{dayLabel(selectedDate).toUpperCase()}</span><h2>{meal}</h2><p>{entries.length ? entries.length + (entries.length === 1 ? ' Eintrag' : ' Einträge') + ' in dieser Mahlzeit' : 'Hier kannst du alle Lebensmittel dieser Mahlzeit sammeln.'}</p></div><div className="meal-detail-icon"><Utensils size={22}/></div></div>
      <div className="meal-detail-stats"><div><span>Kalorien</span><b>{fmt(totals.kcal)} kcal</b></div><div><span>Protein</span><b>{fmt(totals.proteinG)} g</b></div><div><span>Kohlenhydrate</span><b>{fmt(totals.carbsG)} g</b></div><div><span>Fett</span><b>{fmt(totals.fatG)} g</b></div></div>
    </section>
    <section className="card"><CardHeader title="Einträge dieser Mahlzeit" eyebrow={entries.length + ' EINTRÄGE'}/>
      {entries.length ? <div className="meal-detail-list">{entries.map(entry => <div className="meal-detail-entry" key={entry.id}><div className="meal-detail-entry-copy"><b>{entry.foodName}</b><span>{fmt(entry.grams)} g · {fmt(entry.kcal)} kcal</span>{entry.components?.length ? <small>{entry.components.map(component => component.foodName + ' ' + fmt(component.grams) + ' g').join(' · ')}</small> : null}</div><button className="icon-quiet" onClick={() => onDelete(entry.id)} aria-label={entry.foodName + ' aus der Mahlzeit entfernen'} title="Eintrag entfernen"><Trash2 size={16}/></button></div>)}</div> : <EmptyState title="Noch nichts eingetragen" text="Füge hier ein Essen hinzu. Du kannst es beschreiben, fotografieren, diktieren oder ein Lebensmittel suchen."/>}
      <div className="meal-detail-actions"><button className="primary-button" onClick={onAddDescribed}><Plus size={16}/> Essen hinzufügen</button><button className="secondary-button" onClick={onAddFood}><Search size={16}/> Lebensmittel suchen</button></div>
    </section>
  </div>;
}

function Stat({ value, label }: { value: string; label: string }) { return <div className="stat"><b>{value}</b><span>{label}</span></div>; }
function CardHeader({ title, eyebrow }: { title: string; eyebrow?: string }) { return <div className="card-header"><h2>{title}</h2>{eyebrow && <span>{eyebrow}</span>}</div>; }
function QuickAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) { return <button className="quick-action" onClick={onClick}><i><Icon size={17}/></i>{label}</button>; }

function WeekCalendar({ selectedDate, trackedDates, onSelect, onToday }: { selectedDate: string; trackedDates: string[]; onSelect: (date: string) => void; onToday: () => void }) {
  const weekStart = startOfWeek(selectedDate);
  const days = Array.from({ length: 7 }, (_, index) => shiftDate(weekStart, index));
  const monthLabel = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(new Date(`${selectedDate}T12:00:00`));
  const tracked = new Set(trackedDates);
  return <section className="week-calendar card" aria-label="Wochenkalender" data-pookalories-tour="week">
    <div className="week-calendar-heading">
      <div><span className="eyebrow">DEINE TRACKING-WOCHE</span><b>{monthLabel}</b></div>
      <div className="week-calendar-actions">
        <button className="icon-quiet" aria-label="Vorherige Woche" onClick={() => onSelect(shiftDate(selectedDate, -7))}><ChevronLeft size={17}/></button>
        <button className="week-today" onClick={onToday}>Heute</button>
        <button className="icon-quiet" aria-label="Nächste Woche" onClick={() => onSelect(shiftDate(selectedDate, 7))}><ChevronRight size={17}/></button>
      </div>
    </div>
    <div className="week-day-strip">{days.map(date => {
      const value = new Date(`${date}T12:00:00`);
      const selected = date === selectedDate;
      const isToday = date === today();
      const hasData = tracked.has(date);
      return <button key={date} type="button" className={`week-day ${selected ? 'selected' : ''} ${isToday ? 'is-today' : ''} ${hasData ? 'has-data' : ''}`} aria-pressed={selected} aria-label={`${dayLabel(date)}${hasData ? ', mit Einträgen' : ''}`} onClick={() => onSelect(date)}>
        <span>{new Intl.DateTimeFormat('de-DE', { weekday: 'short' }).format(value).replace('.', '')}</span>
        <b>{value.getDate()}</b>
        <i aria-hidden="true"/>
      </button>;
    })}</div>
    <p className="week-calendar-hint">{trackedDates.length} Tage mit Einträgen. Markierungen berücksichtigen Mahlzeiten, Wasser, Gewicht, Schritte und Workouts. Wähle ältere Tage aus, um Einträge nachzutragen.</p>
  </section>;
}

function DiaryPage({ selectedDate, recentEntryId, entries, totals, onDelete, onAdd, mealDescription, setMealDescription, meal, setMeal, estimate, onAnalyze, analyzing, aiMessage, onUpdateComponent, onSaveEstimatedMeal, suggestions, onSearchUnknown, onUseSuggestion, photoPreview, onPhotoSelected, onClearPhoto, onBarcodeDetected }: {
  selectedDate: string; recentEntryId: string | null; entries: DiaryEntry[]; totals: DailyTotals; onDelete: (id: string) => void; onAdd: () => void;
  mealDescription: string; setMealDescription: (value: string) => void; meal: MealType; setMeal: (value: MealType) => void;
  estimate: MealEstimate | null; onAnalyze: () => void; analyzing: boolean; aiMessage: string; onUpdateComponent: (id: string, grams: number) => void; onSaveEstimatedMeal: () => void;
  suggestions: Record<string, MealSuggestionLookup>; onSearchUnknown: (term: string) => void; onUseSuggestion: (term: string, food: FoodProduct) => void;
  photoPreview: string; onPhotoSelected: (file: File) => void; onClearPhoto: () => void; onBarcodeDetected: (code: string) => void;
}) {
  return <div className="page-content">
    <p className="page-intro" data-pookalories-tour="diary-intro">Dein Tagesrückblick für {dayLabel(selectedDate)}. Du kannst Mahlzeiten auch nachträglich ergänzen.</p>
    <section className="card daily-recap-card">
      <CardHeader title="Tagesrückblick" eyebrow={selectedDate === today() ? 'HEUTE' : 'RÜCKBLICK'}/>
      <div className="daily-recap-grid">
        <div><span>Kalorien</span><b>{fmt(totals.kcal)} <small>kcal</small></b></div>
        <div><span>Protein</span><b>{fmt(totals.proteinG)} <small>g</small></b></div>
        <div><span>Kohlenhydrate</span><b>{fmt(totals.carbsG)} <small>g</small></b></div>
        <div><span>Fett</span><b>{fmt(totals.fatG)} <small>g</small></b></div>
        <div><span>Einträge</span><b>{entries.length}</b></div>
      </div>
    </section>
    <section className="card meal-estimator-card">
      <CardHeader title="Mahlzeit beschreiben" eyebrow="SCHNELLTRACKING"/>
      <p className="estimator-intro">Beschreibe dein Essen, diktiere es oder fotografiere deinen Teller. Pookie erstellt einen editierbaren Vorschlag für Lebensmittel und Portionsgrößen.</p>
      <MealCaptureTools currentText={mealDescription} onDictatedText={setMealDescription} onPhotoSelected={onPhotoSelected} onBarcodeDetected={onBarcodeDetected}/>
      {photoPreview && <div className="meal-photo-preview"><img src={photoPreview} alt="Ausgewähltes Mahlzeitenfoto"/><div><b>Foto für die Mahlzeitenanalyse</b><span>Das Bild wird nur für die KI-Auswertung verwendet und nicht im Tagebuch gespeichert.</span><button type="button" className="text-action" onClick={onClearPhoto}>Foto entfernen</button></div></div>}
      <textarea className="meal-description-input" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder="Beschreibe dein Essen, z. B. Skyr mit Banane und 2 Babybel …" aria-label="Mahlzeit beschreiben"/>{!mealDescription.trim() && !photoPreview && <small className="input-guidance">Bitte gib eine Essensbeschreibung in das Textfeld ein – oder nutze Foto bzw. Diktat.</small>}
      <div className="estimator-controls">
        <label className="meal-type-select"><span>Mahlzeit</span><select value={meal} onChange={e => setMeal(e.target.value as MealType)}>{mealTypes.map(type => <option key={type}>{type}</option>)}</select></label>
        <button className="primary-button" onClick={onAnalyze} disabled={analyzing || mealDescription.trim().length < 2}><Search size={15}/> {analyzing ? 'Pookie analysiert …' : 'Schnell analysieren'}</button>
      </div>
      {aiMessage && <p className="source-note" role="status">{aiMessage}</p>}
      {estimate && <MealEstimatePreview estimate={estimate} onUpdateComponent={onUpdateComponent} onSave={onSaveEstimatedMeal} suggestions={suggestions} onSearchUnknown={onSearchUnknown} onUseSuggestion={onUseSuggestion}/>}
      <p className="source-note">Lebensmittelwerte sind generische Durchschnittswerte, keine konkreten Markenprodukte. Der Prozentsatz beschreibt die Schätzsicherheit anhand der Erkennung und Portionsannahmen – keine gemessene Trefferquote.</p>
    </section>
    <section className="card"><CardHeader title="Alle Mahlzeiten" eyebrow={`${entries.length} EINTRÄGE · ${fmt(totals.kcal)} KCAL`}/>{entries.length ? <div className="diary-list">{entries.map(e => <div className={`diary-item diary-item-rich ${recentEntryId === e.id ? 'just-added' : ''}`} key={e.id}><div className="meal-icon"><Utensils size={17}/></div><div className="diary-info"><b>{e.foodName}</b><span>{e.meal} · {fmt(e.grams)} g gesamt · {fmt(e.proteinG)} g Protein</span>{e.components?.length ? <small className="component-summary">{e.components.map(c => `${c.foodName} ${fmt(c.grams)} g`).join(' · ')}</small> : null}{e.confidencePercent != null && <small className="confidence-inline">{e.confidenceKind === 'portion-estimate' ? 'Schätzsicherheit' : 'Datenqualität'}: {e.confidencePercent}%</small>}</div><strong>{fmt(e.kcal)} kcal</strong><button className="icon-quiet" aria-label={`${e.foodName} entfernen`} onClick={() => onDelete(e.id)}><Trash2 size={16}/></button></div>)}</div> : <EmptyState title="Für diesen Tag gibt es noch keine Einträge" text="Du kannst ein Essen von gestern oder einem anderen ausgewählten Tag nachtragen."/>}<button className="outline-action" onClick={onAdd}><Plus size={16}/> Einzelnes Lebensmittel suchen</button></section>
  </div>;
}

function MealEstimatePreview({ estimate, onUpdateComponent, onSave, suggestions, onSearchUnknown, onUseSuggestion }: { estimate: MealEstimate; onUpdateComponent: (id: string, grams: number) => void; onSave: () => void; suggestions: Record<string, MealSuggestionLookup>; onSearchUnknown: (term: string) => void; onUseSuggestion: (term: string, food: FoodProduct) => void }) {
  return <div className="meal-estimate-preview">
    <div className="estimate-topline"><div><span className="eyebrow">ERKANNTE BESTANDTEILE</span><h3>{estimate.components.length} Lebensmittel erkannt</h3></div><div className="confidence-pill"><b>{estimate.confidencePercent}%</b><span>Schätzsicherheit</span></div></div>
    {estimate.components.length > 0 ? <div className="estimate-components">{estimate.components.map(component => <div className="estimate-component" key={component.id}>
      <div className="estimate-food-copy"><b>{component.foodName}</b><span>{component.portionDescription} · {component.confidencePercent}% Schätzwert</span></div>
      <label className="estimate-grams"><input type="number" min="1" max="3000" step="5" value={component.grams} onChange={e => onUpdateComponent(component.id, Number(e.target.value))}/><span>g</span></label>
      <strong>{fmt(component.kcal)} kcal</strong>
    </div>)}</div> : <EmptyState title="Noch nichts erkannt" text="Versuche eine andere Beschreibung oder füge das Lebensmittel über die Produktsuche hinzu."/>}
    {estimate.unmatched.length > 0 && <div className="estimate-warning"><b>Noch nicht zugeordnet: {estimate.unmatched.join(', ')}</b><span>Diese Produktnamen oder Zutaten sind noch nicht im lokalen Katalog. Zusammengehörige Wörter werden als ein Suchbegriff behandelt; du kannst den passenden Treffer aus Open Food Facts auswählen. Unaufgelöste Zutaten werden nicht einfach weggelassen.</span>
      <div className="unknown-food-list">{estimate.unmatched.map(term => { const lookup = suggestions[term]; return <div className="unknown-food-item" key={term}><div className="unknown-food-heading"><strong>{term}</strong><button className="text-action" onClick={() => onSearchUnknown(term)} disabled={lookup?.status === 'loading'}>{lookup?.status === 'loading' ? 'Suche läuft …' : 'In Open Food Facts suchen'}</button></div>{lookup?.status === 'loading' && <OffLoadingIndicator label="Open Food Facts sucht nach dieser Zutat …"/>}{lookup?.message && <small>{lookup.message}</small>}{lookup?.products.map(product => <button className="food-suggestion" key={`${product.sourceId ?? product.name}-${product.brand ?? ''}`} onClick={() => onUseSuggestion(term, product)}><span><b>{product.name}</b><small>{product.brand || 'Open Food Facts'} · {product.dataQuality === 'high' ? 'vollständige Makros' : product.dataQuality === 'medium' ? 'teilweise Makros' : 'begrenzte Nährwerte'}</small></span><strong>{fmt(product.kcalPer100g)} kcal / 100 g</strong></button>)}</div>; })}</div>
    </div>}
    {estimate.components.length > 0 && <>
      <div className="estimate-total"><div><span>Geschätzte Mahlzeit</span><b>{fmt(estimate.kcal)} kcal</b></div><div className="estimate-macros"><span>Protein <b>{estimate.proteinG.toFixed(1)} g</b></span><span>Kohlenhydrate <b>{estimate.carbsG.toFixed(1)} g</b></span><span>Fett <b>{estimate.fatG.toFixed(1)} g</b></span></div></div>
      <div className="confidence-meter"><div><span>{estimate.confidenceLabel}</span><b>{estimate.confidencePercent}%</b></div><div className="progress-track"><div className="progress-fill" style={{width: `${estimate.confidencePercent}%`}}/></div></div>
      <button className="primary-button estimate-save" onClick={onSave} disabled={estimate.unmatched.length > 0 || estimate.components.some(component => component.grams <= 0)}><Check size={16}/> Mahlzeit ins Tagebuch übernehmen</button>
    </>}
  </div>;
}
function FoodsPage({ searchText, setSearchText, foods, savedFoods, searching, error, barcode, setBarcode, onSearch, onBarcode, onScanBarcode, onSelect, onToggleFavorite, onCreateCustomFood, onDeleteCustomFood }: {
  searchText: string; setSearchText: (s: string) => void; foods: FoodProduct[]; savedFoods: FoodProduct[]; searching: boolean; error: string;
  barcode: string; setBarcode: (s: string) => void; onSearch: () => void; onBarcode: () => void; onScanBarcode: (code: string) => void; onSelect: (f: FoodProduct) => void;
  onToggleFavorite: (food: FoodProduct) => void; onCreateCustomFood: (food: Omit<FoodProduct, 'id' | 'source' | 'updatedAt'>) => Promise<void>;
  onDeleteCustomFood: (food: FoodProduct) => void;
}) {
  const [tab, setTab] = useState<'search' | 'mine' | 'favorites'>('search');
  const [showCreator, setShowCreator] = useState(false);
  const ownFoods = savedFoods.filter(food => food.source === 'custom');
  const favorites = savedFoods.filter(food => food.isFavorite);
  const isFavorite = (food: FoodProduct) => savedFoods.some(saved => {
    if (food.source === 'open-food-facts') {
      return (food.sourceId && saved.sourceId === food.sourceId) || (food.barcode && saved.barcode === food.barcode) ||
        (saved.source === food.source && saved.name.toLocaleLowerCase('de-DE') === food.name.toLocaleLowerCase('de-DE') && saved.brand === food.brand);
    }
    return saved.source === 'custom' && saved.id === food.id;
  }) && (food.source === 'custom' ? Boolean(savedFoods.find(saved => saved.id === food.id)?.isFavorite) : true);

  const renderFoodRow = (food: FoodProduct, allowDelete = false) => (
    <div className="food-catalog-row" key={`${food.source}-${food.id ?? food.sourceId ?? food.name}`}>
      <button className="food-result" onClick={() => onSelect(food)}>
        <div><b>{food.name}</b><span>{food.brand || (food.source === 'custom' ? 'Eigenes Lebensmittel' : 'Open Food Facts')} · {fmt(food.kcalPer100g)} kcal / 100 g</span></div>
        <ChevronRight size={18}/>
      </button>
      <button className={`favorite-button ${isFavorite(food) ? 'is-favorite' : ''}`} onClick={() => onToggleFavorite(food)} aria-label={isFavorite(food) ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'} title={isFavorite(food) ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}><Star size={17} fill={isFavorite(food) ? 'currentColor' : 'none'}/></button>
      {allowDelete && <button className="favorite-button delete-food-button" onClick={() => onDeleteCustomFood(food)} aria-label="Eigenes Lebensmittel löschen" title="Eigenes Lebensmittel löschen"><Trash2 size={16}/></button>}
    </div>
  );

  return <div className="page-content">
    <p className="page-intro">Finde Produkte in der Open-Food-Facts-Datenbank, verwalte deine eigenen Lebensmittel und speichere Favoriten für später.</p>
    <div className="food-tabs" role="tablist" aria-label="Lebensmittelbereiche">
      <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')}><Search size={15}/> Datenbank</button>
      <button className={tab === 'mine' ? 'active' : ''} onClick={() => setTab('mine')}><Apple size={15}/> Meine Lebensmittel <span>{ownFoods.length}</span></button>
      <button className={tab === 'favorites' ? 'active' : ''} onClick={() => setTab('favorites')}><Star size={15}/> Favoriten <span>{favorites.length}</span></button>
    </div>

    {tab === 'search' && <>
      <section className="card">
        <CardHeader title="Lebensmittel suchen" eyebrow="OPEN FOOD FACTS"/>
        <div className="search-line"><div className="input-with-icon"><Search size={17}/><input value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={e => e.key === 'Enter' && onSearch()} placeholder="z. B. Skyr, Banane, Haferflocken" aria-label="Lebensmittel suchen"/></div><button className="primary-button" onClick={onSearch} disabled={searching}>{searching ? 'Suche …' : 'Suchen'}</button></div>{!searchText.trim() && <small className="input-guidance">Bitte gib einen Lebensmittel- oder Produktnamen in das Textfeld ein.</small>}
        <div className="barcode-line"><div className="input-with-icon"><ScanBarcode size={17}/><input value={barcode} onChange={e => setBarcode(e.target.value)} onKeyDown={e => e.key === 'Enter' && onBarcode()} inputMode="numeric" placeholder="Barcode / EAN eingeben" aria-label="Barcode eingeben"/></div><button className="secondary-button" onClick={onBarcode} disabled={searching}>Barcode suchen</button><BarcodeScannerButton onDetected={onScanBarcode} label="Kamera scannen" className="secondary-button"/></div>{!barcode.trim() && <small className="input-guidance">Bitte gib eine EAN in das Barcode-Textfeld ein oder scanne sie mit der Kamera.</small>}
        <p className="source-note">Produktdaten: Open Food Facts. Nährwerte und Vollständigkeit können je nach Produkt variieren.</p>
        {error && <div className="inline-error">{error}</div>}
        {searching && <OffLoadingIndicator label="Open Food Facts lädt Produktdaten …"/>}
        {foods.length > 0 && <div className="food-results">{foods.map(food => renderFoodRow(food))}</div>}
        {!searching && !error && foods.length === 0 && <div className="food-search-hint"><Search size={18}/><span>Suche nach einem Produkt oder scanne den Barcode. Mit dem Stern speicherst du es als Favorit.</span></div>}
      </section>
      <section className="card info-card"><div className="info-icon"><Heart size={20}/></div><div><b>Deine Favoriten immer griffbereit</b><p>Speichere häufig verwendete Produkte mit dem Stern. Sie bleiben in deinem persönlichen Lebensmittelbereich verfügbar.</p></div></section>
    </>}

    {tab === 'mine' && <section className="card">
      <div className="food-section-heading"><div><CardHeader title="Meine Lebensmittel" eyebrow={`${ownFoods.length} EIGENE PRODUKTE`}/><p className="source-note">Lege Produkte an, die in keiner Datenbank stehen – mit Nährwerten von der Verpackung.</p></div><button className="primary-button" onClick={() => setShowCreator(value => !value)}><Plus size={15}/>{showCreator ? 'Schließen' : 'Eigenes Lebensmittel'}</button></div>
      {showCreator && <CustomFoodForm onCancel={() => setShowCreator(false)} onCreate={async food => { await onCreateCustomFood(food); setShowCreator(false); }}/ >}
      {ownFoods.length > 0 ? <div className="food-results">{ownFoods.map(food => renderFoodRow(food, true))}</div> : !showCreator && <EmptyState title="Noch keine eigenen Lebensmittel" text="Erstelle ein Produkt anhand der Nährwertangaben auf der Verpackung. Du kannst es danach direkt im Tagebuch verwenden."/>}
    </section>}

    {tab === 'favorites' && <section className="card">
      <CardHeader title="Deine Favoriten" eyebrow={`${favorites.length} GESPEICHERT`}/>
      {favorites.length > 0 ? <div className="food-results">{favorites.map(food => renderFoodRow(food, food.source === 'custom'))}</div> : <EmptyState title="Noch keine Favoriten" text="Tippe beim Suchen auf den Stern eines Produkts, damit du es hier jederzeit wiederfindest."/>}
    </section>}
  </div>;
}

function CustomFoodForm({ onCancel, onCreate }: {
  onCancel: () => void;
  onCreate: (food: Omit<FoodProduct, 'id' | 'source' | 'updatedAt'>) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [portion, setPortion] = useState('100');
  const [aliases, setAliases] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = [kcal, protein, carbs, fat].map(value => Number(value.replace(',', '.')));
    const [kcalValue, proteinValue, carbsValue, fatValue] = values;
    if (!name.trim()) { setError('Bitte gib einen Produktnamen ein.'); return; }
    if (!values.every(value => Number.isFinite(value) && value >= 0) || kcalValue <= 0) { setError('Bitte prüfe die Nährwerte. Kalorien müssen größer als 0 sein.'); return; }
    const portionValue = Number(portion.replace(',', '.'));
    if (!Number.isFinite(portionValue) || portionValue <= 0 || portionValue > 3000) { setError('Die Standardportion muss zwischen 1 und 3.000 g liegen.'); return; }
    setSaving(true); setError('');
    try {
      await onCreate({ name: name.trim(), brand: brand.trim() || undefined, kcalPer100g: kcalValue, proteinPer100g: proteinValue, carbsPer100g: carbsValue, fatPer100g: fatValue, portionGrams: portionValue, aliases: aliases.split(',').map(value => value.trim()).filter(Boolean), dataQuality: 'high', isFavorite: false });
    } catch (e) { setError(e instanceof Error ? e.message : 'Das Lebensmittel konnte nicht gespeichert werden.'); }
    finally { setSaving(false); }
  }

  return <form className="custom-food-form" onSubmit={submit}>
    <div className="custom-form-heading"><div><b>Eigenes Lebensmittel erstellen</b><p>Trage die Angaben pro 100 g von der Verpackung ein.</p></div><button type="button" className="icon-quiet" onClick={onCancel} aria-label="Formular schließen"><X size={17}/></button></div>
    <label className="custom-field full">Produktname<input required value={name} onChange={e => setName(e.target.value)} placeholder="z. B. Vanille-Proteinpudding"/></label>
    <label className="custom-field full">Marke (optional)<input value={brand} onChange={e => setBrand(e.target.value)} placeholder="z. B. Eigenmarke"/></label>
    <div className="custom-food-nutrients">
      <label className="custom-field">Kalorien (kcal)<input required type="number" min="0" step="0.1" value={kcal} onChange={e => setKcal(e.target.value)} placeholder="z. B. 76"/></label>
      <label className="custom-field">Protein (g)<input required type="number" min="0" step="0.1" value={protein} onChange={e => setProtein(e.target.value)} placeholder="z. B. 10"/></label>
      <label className="custom-field">Kohlenhydrate (g)<input required type="number" min="0" step="0.1" value={carbs} onChange={e => setCarbs(e.target.value)} placeholder="z. B. 5"/></label>
      <label className="custom-field">Fett (g)<input required type="number" min="0" step="0.1" value={fat} onChange={e => setFat(e.target.value)} placeholder="z. B. 2"/></label>
    </div>
    <label className="custom-field full">Standardportion in Gramm<input type="number" min="1" max="3000" value={portion} onChange={e => setPortion(e.target.value)}/><small>Wird beim Freitext-Tracking als typische Portion verwendet.</small></label>
    <label className="custom-field full">Erkennungsnamen (optional)<input value={aliases} onChange={e => setAliases(e.target.value)} placeholder="z. B. Proteinpudding, Pudding Vanille"/><small>Mehrere Begriffe mit Komma trennen, damit Pookalories das Produkt im Freitext erkennt.</small></label>
    {error && <div className="inline-error">{error}</div>}
    <div className="custom-form-actions"><button type="button" className="secondary-button" onClick={onCancel}>Abbrechen</button><button type="submit" className="primary-button" disabled={saving}><Check size={15}/>{saving ? 'Speichert …' : 'Lebensmittel speichern'}</button></div>
  </form>;
}

function RecipesPage({ recipes, loading, error, expanded, onToggle, onRefresh, onUse, veganOnly, onVeganOnlyChange, activeMeal, nextMeal, countdown }: {
  recipes: RecipeIdea[]; loading: boolean; error: string; expanded: string[];
  onToggle: (id: string) => void; onRefresh: () => void; onUse: (recipe: RecipeIdea) => void;
  veganOnly: boolean; onVeganOnlyChange: (value: boolean) => void;
  activeMeal: MealType; nextMeal: MealType; countdown: string;
}) {
  return <div className="page-content recipes-page">
    <div className="recipe-rotation-banner">
      <div><p className="eyebrow">LIVE-REZEPTROTATION</p><h2>{activeMeal} ist jetzt dran</h2><p>Als Nächstes: {nextMeal}</p></div>
      <div className="recipe-countdown"><Clock3 size={15}/><span>Wechsel in</span><b>{countdown}</b></div>
    </div>
    <div className="recipes-filter-row">
      <label className="vegan-switch"><input type="checkbox" checked={veganOnly} onChange={event => onVeganOnlyChange(event.target.checked)}/><span className="vegan-switch-track"/><b>Nur vegane Rezepte</b></label>
      <button className="primary-button" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? 'spin-icon' : ''}/>{loading ? 'Neue Ideen …' : 'Neue Ideen'}</button>
    </div>
    <p className="recipes-rotation-note">Ein einfaches veganes Haushaltsgericht ist in jeder Tagesrotation dabei. Öffne ein Rezept für genaue Zutatenmengen und die Schritt-für-Schritt-Anleitung.</p>
    {loading && <div className="recipe-loading" role="status"><Sparkles size={16}/> Pookie erstellt sieben passende Ideen. Die Basisrezepte bleiben währenddessen verfügbar …</div>}
    {error && <div className="recipe-error"><span>{error}</span><button className="text-action" onClick={onRefresh}>Erneut versuchen</button></div>}
    <div className="recipe-grid">{recipes.map(recipe => { const isOpen = expanded.includes(recipe.title); return <section className={'card recipe-card' + (recipe.featuredVegan ? ' recipe-vegan-feature' : '')} key={recipe.title}>
      <div className="recipe-card-top"><span className="recipe-meal-tag">{recipe.featuredVegan ? 'VEGANE HAUSHALTS-IDEE' : recipe.meal}</span><span className="recipe-time"><Clock3 size={13}/> {recipe.prepMinutes} Min.</span></div>
      <h3>{recipe.title}</h3><p className="recipe-description">{recipe.description}</p>
      <div className="recipe-macros"><b>{fmt(recipe.kcal)} <small>kcal</small></b><span>{fmt(recipe.proteinG)} g Protein</span><span>{fmt(recipe.carbsG)} g KH</span><span>{fmt(recipe.fatG)} g Fett</span></div>
      <button className="recipe-details-toggle" onClick={() => onToggle(recipe.title)}>{isOpen ? 'Details ausblenden' : 'Zutaten & Zubereitung'} <ChevronRight size={15} className={isOpen ? 'rotate-down' : ''}/></button>
      {isOpen && <div className="recipe-details"><div><b>Zutaten</b><ul>{recipe.ingredients.map((item, index) => <li key={`${recipe.meal}-i-${index}`}>{item}</li>)}</ul></div><div><b>So geht’s</b><ol>{recipe.steps.map((item, index) => <li key={`${recipe.meal}-s-${index}`}>{item}</li>)}</ol></div><p className="recipe-flex-tip"><Sparkles size={14}/>{recipe.flexibleTip}</p></div>}
      <button className="primary-button recipe-use-button" onClick={() => onUse(recipe)}><Plus size={15}/> Als Mahlzeit übernehmen</button>
    </section>; })}</div>
    {!loading && !recipes.length && !error && <section className="card"><EmptyState title="Noch keine Rezeptideen" text="Lass Pookie sieben Vorschläge zusammenstellen."/><button className="primary-button" onClick={onRefresh}>Rezeptideen erstellen</button></section>}
    <p className="source-note">Nährwerte sind KI-basierte Orientierungswerte. Wenn du ein Rezept übernimmst, analysiert Pookie die Zutaten noch einmal für dein Tagebuch. Prüfe Mengen und Zutaten vor dem Speichern.</p>
  </div>;
}

function TrainingPage({ selectedDate, preferences, plan, sessions, loading, error, onSavePreferences, onGenerate, onComplete, fitnessSearch, setFitnessSearch, fitnessExercises, fitnessSearching, fitnessSearchError, onSearchFitness }: {
  selectedDate: string; preferences: TrainingPreferences; plan: TrainingPlan | null; sessions: WorkoutSession[]; loading: boolean; error: string;
  onSavePreferences: (value: TrainingPreferences) => void; onGenerate: (preferences: TrainingPreferences) => void; onComplete: (workout: PlannedWorkout) => void;
  fitnessSearch: string; setFitnessSearch: (value: string) => void; fitnessExercises: ExternalExercise[]; fitnessSearching: boolean; fitnessSearchError: string; onSearchFitness: () => void;
}) {
  const [form, setForm] = useState<TrainingPreferences>(preferences);
  useEffect(() => setForm(preferences), [preferences]);
  const completed = new Set(sessions.map(item => item.plannedWorkoutId).filter(Boolean));
  const set = <K extends keyof TrainingPreferences>(key: K, value: TrainingPreferences[K]) => setForm(current => ({ ...current, [key]: value }));
  return <div className="page-content training-page">
    <p className="page-intro">Ein Trainingsplan passend zu deinem Ziel, deiner Erfahrung, deiner verfügbaren Zeit und deinem Equipment.</p>
    <section className="card training-preferences-card">
      <CardHeader title="Deine Trainingsangaben" eyebrow="PERSONALISIERUNG"/>
      <div className="training-preferences-grid">
        <label className="training-field">Dein Ziel<select value={form.goal} onChange={e => set('goal', e.target.value as TrainingPreferences['goal'])}><option value="fitness">Allgemeine Fitness</option><option value="muscle">Muskelaufbau</option><option value="strength">Kraft aufbauen</option><option value="endurance">Ausdauer verbessern</option></select></label>
        <label className="training-field">Erfahrung<select value={form.experience} onChange={e => set('experience', e.target.value as TrainingPreferences['experience'])}><option value="beginner">Anfänger</option><option value="intermediate">Fortgeschritten</option><option value="advanced">Sehr erfahren</option></select></label>
        <label className="training-field">Trainingstage pro Woche<select value={form.daysPerWeek} onChange={e => set('daysPerWeek', Number(e.target.value))}>{[2,3,4,5,6].map(value => <option key={value} value={value}>{value} Tage</option>)}</select></label>
        <label className="training-field">Dauer pro Einheit<select value={form.sessionMinutes} onChange={e => set('sessionMinutes', Number(e.target.value))}>{[20,30,45,60,75,90].map(value => <option key={value} value={value}>{value} Minuten</option>)}</select></label>
        <label className="training-field">Ausrüstung<select value={form.equipment} onChange={e => set('equipment', e.target.value as TrainingPreferences['equipment'])}><option value="bodyweight">Ohne Geräte</option><option value="dumbbells">Kurzhanteln / zuhause</option><option value="gym">Fitnessstudio</option></select></label>
        <label className="training-field">Körpergewicht für Kalorienschätzung<input type="number" min="30" max="250" value={form.bodyWeightKg} onChange={e => set('bodyWeightKg', Number(e.target.value))}/> <small>kg · wird lokal gespeichert</small></label>
      </div>
      <div className="training-preference-actions"><button className="secondary-button" onClick={() => onSavePreferences({ ...form, updatedAt: new Date().toISOString() })}>Angaben speichern</button><button className="primary-button" onClick={() => { const next = { ...form, updatedAt: new Date().toISOString() }; onSavePreferences(next); onGenerate(next); }} disabled={loading}><Sparkles size={15}/>{loading ? 'Plan wird erstellt …' : 'Trainingsplan generieren'}</button></div>
      {error && <p className="source-note" role="status">{error}</p>}
    </section>
    {plan ? <section className="card"><div className="training-plan-heading"><div><span className="eyebrow">DEIN WOCHENPLAN</span><h2>{plan.sessions.length} Einheiten für dein Ziel</h2><p>Erstellt am {new Date(plan.generatedAt).toLocaleDateString('de-DE')}. Abhaken speichert die Einheit unter {dayLabel(selectedDate)}.</p></div><button className="outline-action" onClick={() => onGenerate({ ...form, updatedAt: new Date().toISOString() })} disabled={loading}><RefreshCw size={14} className={loading ? 'spin-icon' : ''}/> Neu erstellen</button></div>
      <div className="training-session-list">{plan.sessions.map(workout => { const done = completed.has(workout.id); const met = workout.exercises.reduce((sum, item) => sum + getActivity(item.activityId).met, 0) / Math.max(1, workout.exercises.length); const kcal = estimateActiveCalories(met, form.bodyWeightKg, workout.durationMinutes); return <article className={`training-session ${done ? 'completed' : ''}`} key={workout.id}>
        <div className="training-session-top"><div><span>TAG {workout.dayNumber}</span><h3>{workout.title}</h3><p>{workout.focus}</p></div><button type="button" className={`workout-check ${done ? 'done' : ''}`} onClick={() => !done && onComplete(workout)} aria-label={done ? 'Training abgeschlossen' : 'Training als abgeschlossen markieren'} aria-pressed={done}>{done ? <CheckCircle2 size={20}/> : <Check size={19}/>}</button></div>
        <div className="training-session-meta"><span><Clock3 size={13}/> {workout.durationMinutes} Min.</span><span><Dumbbell size={13}/> {workout.exercises.length} Übungen</span><span>≈ {fmt(kcal)} aktive kcal</span></div>
        <div className="planned-exercises">{workout.exercises.map(exercise => <div key={exercise.id}><b>{exercise.name}</b><span>{exercise.sets} Sätze · {exercise.reps} · Pause {exercise.restSeconds}s</span></div>)}</div>
      </article>; })}</div>
      <p className="source-note">Kalorien sind grobe Aktivitäts-Schätzungen aus MET-Werten, Körpergewicht und Dauer. Sie sind keine Messung und können deutlich abweichen. Pausen und tatsächliche Belastung beeinflussen den Verbrauch.</p>
    </section> : <section className="card"><EmptyState title="Noch kein Trainingsplan" text="Wähle deine Angaben und generiere deinen ersten Plan. Ohne Gemini-Key erstellt Pookalories einen sofort nutzbaren Basisplan."/></section>}
    <section className="card fitness-database-card">
      <CardHeader title="Globale Übungsdatenbank" eyebrow="WGER · OPEN API"/>
      <p className="source-note">Suche in einer öffentlichen Übungsbibliothek nach Übungen, Muskelgruppen, Ausrüstung und Beschreibungen. Die Treffer enthalten je nach Eintrag auch Bild- oder Videomaterial.</p>
      <form className="fitness-search-line" onSubmit={event => { event.preventDefault(); onSearchFitness(); }}>
        <input value={fitnessSearch} onChange={event => setFitnessSearch(event.target.value)} placeholder="Übungsnamen eingeben, z. B. Kniebeuge …" aria-label="Übung in der globalen Datenbank suchen"/>
        <button type="submit" className="primary-button" disabled={fitnessSearching || fitnessSearch.trim().length < 2}><Search size={15}/>{fitnessSearching ? 'Suche …' : 'Übungen suchen'}</button>{fitnessSearch.trim().length < 2 && <small className="input-guidance">Bitte gib mindestens zwei Zeichen in das Übungs-Textfeld ein.</small>}
      </form>
      {fitnessSearching && <div className="recipe-loading" role="status"><Sparkles size={15}/> Übungsdatenbank wird durchsucht …</div>}
      {fitnessSearchError && <p className="source-note" role="status">{fitnessSearchError}</p>}
      {fitnessExercises.length > 0 && <div className="external-exercise-grid">{fitnessExercises.map(item => <article className="external-exercise" key={item.id}>
        <div className="external-exercise-heading"><b>{item.name}</b>{item.category && <span>{item.category}</span>}</div>
        {item.description && <p>{item.description}</p>}
        {!!item.muscles.length && <div><small>Muskelgruppen</small><span>{item.muscles.join(', ')}</span></div>}
        {!!item.equipment.length && <div><small>Equipment</small><span>{item.equipment.join(', ')}</span></div>}
        {(item.license || item.author) && <small className="external-exercise-credit">{[item.license, item.author].filter(Boolean).join(' · ')}{item.licenseUrl ? <> · <a href={item.licenseUrl} target="_blank" rel="noreferrer">Lizenz</a></> : null}</small>}
      </article>)}</div>}
      <p className="source-note">Datenquelle: <a href="https://wger.de/" target="_blank" rel="noreferrer">wger</a>. Die Übungen werden als Bewegungsreferenz genutzt; MET-Werte und Kalorienschätzungen stammen getrennt aus dem lokalen Aktivitätskatalog.</p>
    </section>
    <section className="card fitness-database-card"><CardHeader title="Kalorien-Referenzdatenbank" eyebrow={`${exerciseCatalog.length} AKTIVITÄTEN`}/><p className="source-note">Diese lokalen MET-Orientierungswerte basieren auf dem 2024 Adult Compendium of Physical Activities. MET ist ein standardisierter Referenzwert, kein persönlicher Messwert; die Berechnung ist eine Schätzung.</p><div className="fitness-activity-grid">{exerciseCatalog.map(item => <div key={item.id}><b>{item.name}</b><span>{item.category} · {item.met.toFixed(1)} MET</span></div>)}</div></section>
  </div>;
}

function ProgressPage({ selectedDate, totals, entries, water, weights, weightInput, setWeightInput, onAddWeight, steps, workouts, healthSyncing, onSyncSteps }: {
  selectedDate: string; totals: DailyTotals; entries: DiaryEntry[]; water: number; weights: WeightEntry[]; weightInput: string; setWeightInput: (s: string) => void; onAddWeight: () => void;
  steps: DailyStepSummary | null; workouts: WorkoutSession[]; healthSyncing: boolean; onSyncSteps: () => void;
}) {
  const workoutKcal = workouts.reduce((sum, item) => sum + item.activeKcal, 0);
  return <div className="page-content activity-page">
    <p className="page-intro">Deine Bewegung und dein Ernährungstagebuch für {dayLabel(selectedDate)} – Schritte und Workouts werden getrennt ausgewiesen.</p>
    <div className="summary-grid"><SummaryCard icon={Footprints} value={steps ? fmt(steps.steps) : '–'} label="Schritte"/><SummaryCard icon={Dumbbell} value={`${fmt(workoutKcal)} kcal`} label="Workout-Energie (geschätzt)"/><SummaryCard icon={Utensils} value={`${fmt(totals.kcal)} kcal`} label="Heute gegessen"/></div>
    <section className="card health-connect-card">
      <div className="health-connect-heading"><div className="health-connect-icon"><Footprints size={22}/></div><div><span className="eyebrow">NATIVE GESUNDHEITSDATEN</span><h2>Schritte synchronisieren</h2><p>Pookalories liest Schritte über Health Connect auf Android oder Apple Health auf dem iPhone. Kompatible Fitness-Apps und Wearables können ihre Schrittwerte dort bereitstellen.</p></div></div>
      <div className="health-connect-status"><b>{steps ? `${fmt(steps.steps)} Schritte erfasst` : 'Noch keine Schritt-Daten für diesen Tag'}</b><small>{steps ? `Quelle: ${steps.source} · aktualisiert ${new Date(steps.updatedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Deine Daten bleiben auf deinem Gerät und werden nur mit deiner Freigabe gelesen.'}</small></div>
      <button className="primary-button" onClick={onSyncSteps} disabled={healthSyncing}><RefreshCw size={15} className={healthSyncing ? 'spin-icon' : ''}/>{healthSyncing ? 'Synchronisiere …' : steps ? 'Schritte aktualisieren' : 'Mit Gesundheitsplattform verbinden'}</button>
      <p className="source-note">Android: Aktiviere in Samsung Health oder einer anderen kompatiblen Fitness-App die Freigabe an Health Connect. iPhone: Die native Schnittstelle ist für Apple Health vorbereitet; ein iOS-App-Build ist noch nicht eingerichtet. Renpho Health bietet Verknüpfungen zu Gesundheitsdiensten, die verfügbaren Datenarten hängen aber von Renpho und der jeweiligen Plattform ab. Pookalories liest hier ausschließlich Schrittwerte, die tatsächlich dort veröffentlicht werden – es gibt keine direkte Renpho-Konto-API. <a className="privacy-link" href="https://renpho.com/pages/faq-for-renpho-health-app" target="_blank" rel="noreferrer">Renpho-Verknüpfungen</a> · <a className="privacy-link" href="https://pookalories.github.io/Pookalories/health-privacy.html" target="_blank" rel="noreferrer">Datenschutzhinweise</a></p>
    </section>
    <section className="card"><CardHeader title="Abgeschlossene Workouts" eyebrow={`${workouts.length} AKTIVITÄTEN`}/>{workouts.length ? <div className="activity-workout-list">{workouts.map(item => <div className="activity-workout-row" key={item.id}><div className="activity-workout-icon"><CheckCircle2 size={18}/></div><div><b>{item.title}</b><span>{item.focus} · {item.durationMinutes} Min. · MET {item.met.toFixed(1)}</span><small>{new Date(item.completedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</small></div><strong>{fmt(item.activeKcal)} kcal</strong></div>)}</div> : <EmptyState title="Noch kein Workout abgeschlossen" text="Erstelle im Trainings-Tab einen Plan und hake eine Einheit ab. Sie erscheint dann hier in deiner Activity."/>}</section>
    <section className="card"><CardHeader title="Ernährung & Wasser" eyebrow="TAGESÜBERSICHT"/><div className="activity-nutrition-summary"><div><span>Kalorien gegessen</span><b>{fmt(totals.kcal)} kcal</b></div><div><span>Tagebucheinträge</span><b>{entries.length}</b></div><div><span>Wasser</span><b>{fmt(water)} ml</b></div></div></section>
    <section className="card"><CardHeader title="Gewicht dokumentieren" eyebrow="KÖRPERGEWICHT"/><div className="weight-input-line"><div className="input-with-icon"><Weight size={17}/><input value={weightInput} onChange={e => setWeightInput(e.target.value)} type="text" inputMode="decimal" placeholder="Gewicht in kg, z. B. 75,5" aria-label="Körpergewicht in Kilogramm"/></div><span>kg</span><button className="primary-button" onClick={onAddWeight}>Speichern</button></div>{!weightInput.trim() && <small className="input-guidance">Bitte trage dein Gewicht in das Textfeld ein, bevor du speicherst.</small>}{weights.length ? <div className="weight-list">{weights.slice(0,10).map(w => <div key={w.id}><span>{new Date(`${w.date}T12:00:00`).toLocaleDateString('de-DE')}</span><b>{w.weightKg.toLocaleString('de-DE',{maximumFractionDigits:1})} kg</b></div>)}</div> : <EmptyState title="Noch keine Gewichtseinträge" text="Trage dein Gewicht ein, um im Laufe der Zeit deinen Verlauf aufzubauen."/>}</section>
  </div>;
}
function SummaryCard({ icon: Icon, value, label }: { icon: LucideIcon; value: string; label: string }) { return <div className="card summary-card"><i><Icon size={19}/></i><b>{value}</b><span>{label}</span></div>; }
function AiPage({ messages, input, setInput, busy, onSend }: { messages: ChatMessage[]; input: string; setInput: (s: string) => void; busy: boolean; onSend: () => void }) {
  return <div className="page-content ai-page"><p className="page-intro">Stelle Fragen zu Lebensmitteln, Nährwerten und alltagstauglicher Ernährung.</p><section className="card chat-card"><div className="chat-heading"><div className="ai-avatar"><Sparkles size={20}/></div><div><b>Pookie AI</b><span>Dein Ernährungsbegleiter</span></div><span className="coming-pill">API erforderlich</span></div><div className="chat-messages">{messages.length === 0 && <div className="ai-welcome"><Pookie size={86}/><h2>Hey! Ich bin Pookie.</h2><p>Ich kann dir helfen, dein Ernährungstagebuch zu verstehen und Fragen rund um Lebensmittel zu beantworten. Verbinde zuerst den KI-Server, damit ich antworten kann.</p><div className="suggestion-row"><button onClick={() => setInput('Wie kann ich mehr Protein in mein Frühstück einbauen?')}>Protein-Frühstück</button><button onClick={() => setInput('Erkläre mir meine Makronährstoffe.')}>Makros verstehen</button></div></div>}{messages.map(m => <div className={`chat-bubble ${m.role}`} key={m.id}><span>{m.role === 'user' ? 'Du' : 'Pookie'}</span><p>{m.content}</p></div>)}{busy && <div className="chat-bubble assistant"><span>Pookie</span><p>Pookie denkt nach …</p></div>}</div><form className="chat-compose" onSubmit={e => { e.preventDefault(); onSend(); }}><input value={input} onChange={e => setInput(e.target.value)} placeholder="Gib deine Frage an Pookie ein …" aria-label="Nachricht an Pookie"/><button className="primary-button" disabled={!input.trim() || busy}><Sparkles size={16}/> Senden</button>{!input.trim() && <small className="input-guidance">Bitte gib zuerst eine Nachricht in das Textfeld ein.</small>}</form></section><p className="disclaimer"><CircleHelp size={14}/> Pookie AI ist kein medizinischer Dienst und ersetzt keine professionelle Ernährungs- oder Gesundheitsberatung.</p></div>;
}
function CalorieCalculator({ onBack, onApply }: { onBack:()=>void; onApply:(targets:Pick<Profile,'calorieGoal'|'proteinGoalG'|'carbsGoalG'|'fatGoalG'>)=>void }) {
  const [age,setAge]=useState('30'); const [sex,setSex]=useState<'female'|'male'|'other'>('female');
  const [height,setHeight]=useState('170'); const [weight,setWeight]=useState('70');
  const [activity,setActivity]=useState('1.4'); const [goal,setGoal]=useState<'maintain'|'gentle-loss'|'gentle-gain'>('maintain');
  const a=Number(age), h=Number(height), w=Number(weight), factor=Number(activity);
  const valid=Number.isFinite(a)&&a>=18&&a<=100&&h>=130&&h<=230&&w>=35&&w<=300&&Number.isFinite(factor);
  const base=valid ? 10*w+6.25*h-5*a : 0;
  const bmr=sex==='female'?base-161:sex==='male'?base+5:base-78;
  const tdee=bmr*factor;
  const target=Math.round((goal==='gentle-loss'?tdee-Math.min(350,tdee*.12):goal==='gentle-gain'?tdee+150:tdee)/50)*50;
  const protein=Math.round(w*1.4); const fat=Math.round(target*.30/9); const carbs=Math.max(0,Math.round((target-protein*4-fat*9)/4));
  return <div className="page-content"><button className="secondary-button" onClick={onBack}>← Zurück zu Einstellungen</button><section className="card"><CardHeader title="Dein Kalorienbedarf" eyebrow="PERSÖNLICHE SCHÄTZUNG"/><p className="settings-copy">Die Berechnung nutzt Alter, Größe, Gewicht und Aktivität. Sie ist eine Orientierung, keine medizinische Vorgabe.</p><div className="calculator-grid"><label className="number-setting">Alter in Jahren<input type="number" min="18" max="100" value={age} onChange={e=>setAge(e.target.value)}/></label><label className="number-setting">Geschlecht für Formel<select value={sex} onChange={e=>setSex(e.target.value as typeof sex)}><option value="female">Weiblich</option><option value="male">Männlich</option><option value="other">Divers / keine Angabe</option></select></label><label className="number-setting">Größe in cm<input type="number" min="130" max="230" value={height} onChange={e=>setHeight(e.target.value)}/></label><label className="number-setting">Gewicht in kg<input type="number" min="35" max="300" step="0.1" value={weight} onChange={e=>setWeight(e.target.value)}/></label><label className="number-setting">Aktivität<select value={activity} onChange={e=>setActivity(e.target.value)}><option value="1.2">Wenig Bewegung</option><option value="1.4">Leicht aktiv (1–3 Tage/Woche)</option><option value="1.55">Mäßig aktiv (3–5 Tage/Woche)</option><option value="1.725">Sehr aktiv (6–7 Tage/Woche)</option></select></label><label className="number-setting">Ziel<select value={goal} onChange={e=>setGoal(e.target.value as typeof goal)}><option value="maintain">Gewicht halten</option><option value="gentle-loss">Langsam abnehmen</option><option value="gentle-gain">Langsam zunehmen</option></select></label></div></section>{valid ? <section className="card calculator-result"><div className="eyebrow">GESCHÄTZTER TAGESBEDARF</div><strong>{Math.round(target).toLocaleString('de-DE')} kcal</strong><p>Grundumsatz ca. {Math.round(bmr).toLocaleString('de-DE')} kcal · Gesamtbedarf ca. {Math.round(tdee).toLocaleString('de-DE')} kcal</p><div className="calculator-macros"><div><b>{protein} g</b><span>Protein</span></div><div><b>{carbs} g</b><span>Kohlenhydrate</span></div><div><b>{fat} g</b><span>Fett</span></div></div>{sex==='other'&&<p className="source-note">Bei dieser Auswahl wird ein mittlerer Formelwert verwendet; der tatsächliche Bedarf kann abweichen.</p>}<button className="primary-button" onClick={()=>onApply({calorieGoal:target,proteinGoalG:protein,carbsGoalG:carbs,fatGoalG:fat})}>Diese Ziele übernehmen</button></section> : <section className="card"><p>Bitte gib gültige Werte ein. Diese Berechnung ist für Erwachsene ab 18 Jahren ausgelegt.</p></section>}<p className="disclaimer"><CircleHelp size={14}/> Keine Diätvorgaben: Bei Schwangerschaft, Erkrankungen, Essstörung oder Unsicherheit bitte den Bedarf mit qualifiziertem Fachpersonal besprechen. Bei niedrigem errechnetem Bedarf nicht eigenständig weiter reduzieren.</p></div>;
}

function SettingsPage({ profile, onSave, theme, onTheme, onExport, onImport, aiApiKey, onSaveAiApiKey, dashboardLayout, onDashboardLayout }: { profile: Profile; onSave: (patch: Partial<Profile>) => Promise<void>; theme: ThemeMode; onTheme: (t: ThemeMode) => Promise<void>; onExport: () => Promise<void>; onImport: (file?: File) => Promise<void>; aiApiKey: string; onSaveAiApiKey: (key:string)=>Promise<void>; dashboardLayout: DashboardLayout; onDashboardLayout: (layout: DashboardLayout) => void }) {
  const [draft, setDraft] = useState(profile);
  const [editingGoals, setEditingGoals] = useState(false);
  const [editingAiKey, setEditingAiKey] = useState(false);
  const [aiKeyDraft, setAiKeyDraft] = useState(aiApiKey);
  const [aiKeySaving, setAiKeySaving] = useState(false);
  const [goalMessage, setGoalMessage] = useState('');
  const [aiKeyMessage, setAiKeyMessage] = useState(() => { try { return localStorage.getItem('pookalories-ai-key-migration-notice') || ''; } catch { return ''; } });
  useEffect(() => setDraft(profile), [profile]);
  useEffect(() => { if (!editingAiKey) setAiKeyDraft(aiApiKey); }, [aiApiKey, editingAiKey]);
  const update = (key: 'calorieGoal' | 'proteinGoalG' | 'carbsGoalG' | 'fatGoalG' | 'waterGoalMl', val: string) => setDraft(prev => ({ ...prev, [key]: Number(val) }));
  async function saveGoals() {
    try {
      await onSave({ calorieGoal: Math.max(500,draft.calorieGoal), proteinGoalG: Math.max(0,draft.proteinGoalG), carbsGoalG: Math.max(0,draft.carbsGoalG), fatGoalG: Math.max(0,draft.fatGoalG), waterGoalMl: Math.max(250,draft.waterGoalMl) });
      setEditingGoals(false); setGoalMessage('Deine Tagesziele wurden gespeichert.');
    } catch (error) { setGoalMessage(error instanceof Error ? error.message : 'Die Tagesziele konnten nicht gespeichert werden.'); }
  }
  async function saveGeminiKey() {
    setAiKeySaving(true); setAiKeyMessage('');
    try {
      await onSaveAiApiKey(aiKeyDraft);
      setAiKeyMessage('Google-Gemini-Key wurde mit deinem Pookalories-Konto synchronisiert.');
      setEditingAiKey(false);
    } catch (error) { setAiKeyMessage(error instanceof Error ? error.message : 'Der Google-Gemini-Key konnte nicht synchronisiert werden.'); }
    finally { setAiKeySaving(false); }
  }
  return <div className="page-content settings-page">
    <p className="page-intro">Deine Ziele, Darstellung und Datensicherung.</p>
    <section className="card">
      <CardHeader title="Deine Tagesziele"/>
      <div className="settings-grid">
        <NumberSetting label="Kalorienziel" unit="kcal" value={draft.calorieGoal} disabled={!editingGoals} onChange={v => update('calorieGoal',''+v)}/>
        <NumberSetting label="Protein" unit="g" value={draft.proteinGoalG} disabled={!editingGoals} onChange={v => update('proteinGoalG',''+v)}/>
        <NumberSetting label="Kohlenhydrate" unit="g" value={draft.carbsGoalG} disabled={!editingGoals} onChange={v => update('carbsGoalG',''+v)}/>
        <NumberSetting label="Fett" unit="g" value={draft.fatGoalG} disabled={!editingGoals} onChange={v => update('fatGoalG',''+v)}/>
        <NumberSetting label="Wasserziel" unit="ml" value={draft.waterGoalMl} disabled={!editingGoals} onChange={v => update('waterGoalMl',''+v)}/>
      </div>
      {editingGoals ? <div className="settings-edit-actions"><button className="primary-button save-settings" onClick={() => void saveGoals()}><Check size={16}/> Änderungen speichern</button><button className="secondary-button" onClick={() => { setDraft(profile); setEditingGoals(false); setGoalMessage(''); }}>Abbrechen</button></div> : <button className="secondary-button settings-edit-button" onClick={() => { setDraft(profile); setGoalMessage(''); setEditingGoals(true); }}>Bearbeiten</button>}
      {goalMessage && <p className="auth-message" role="status">{goalMessage}</p>}
    </section>
    <section className="card">
      <CardHeader title="Dein persönlicher Google-Gemini-Zugang"/>
      <p className="settings-copy">Pookalories verwendet ausschließlich Google Gemini – keine OpenAI-API. Gemini bietet ein kostenloses API-Kontingent mit Nutzungsgrenzen. Erstelle deinen Key in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>. Dein Key wird mit deinem Pookalories-Konto synchronisiert und auf weiteren angemeldeten Geräten wiederhergestellt. Auf diesem Gerät bleibt zusätzlich eine lokale Kopie für schnelle KI-Anfragen.</p>
      <label className="number-setting api-url-setting"><span>Google Gemini API-Key</span><input type="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="AIza… oder AQ.…" value={aiKeyDraft} disabled={!editingAiKey} onChange={e => setAiKeyDraft(e.target.value)}/></label>
      {editingAiKey ? <div className="settings-edit-actions"><button className="primary-button" disabled={aiKeySaving} onClick={() => void saveGeminiKey()}>{aiKeySaving ? 'Wird synchronisiert …' : 'Änderungen übernehmen'}</button><button className="secondary-button" disabled={aiKeySaving} onClick={() => { setAiKeyDraft(aiApiKey); setEditingAiKey(false); setAiKeyMessage(''); }}>Abbrechen</button></div> : <button className="secondary-button settings-edit-button" onClick={() => { if (window.confirm('Möchtest du deinen Google-Gemini-API-Key WIRKLICH ändern? Die Änderung wirkt sich auf alle Geräte deines Kontos aus.')) { setAiKeyDraft(aiApiKey); setAiKeyMessage(''); setEditingAiKey(true); } }}>Bearbeiten</button>}
      {aiKeyMessage && <p className="auth-message" role="status">{aiKeyMessage}</p>}
      <p className="source-note">Ohne eigenen Key sind Rezeptideen, Mahlzeiten-KI und Pookie AI deaktiviert. Deinen Key kannst du jederzeit löschen, indem du ihn im Bearbeiten-Modus leerst und die Änderung bestätigst.</p>
    </section>
    <section className="card"><CardHeader title="Kalorienbedarf berechnen"/><p className="settings-copy">Lass deinen ungefähren Tagesbedarf und ausgewogene Makroziele berechnen – ohne Crash-Diäten oder unrealistische Versprechen.</p><button className="primary-button" onClick={() => window.dispatchEvent(new Event("pookalories:open-calculator"))}>Bedarf berechnen</button></section>
    <section className="card">
      <CardHeader title="Darstellung"/><p className="settings-copy">Wähle dein Farbschema und das Dashboard-Layout. Die Vorschau zeigt dir den grundsätzlichen Aufbau.</p>
      <div className="theme-options"><button className={theme==='light'?'selected':''} onClick={() => void onTheme('light')}><Sun size={18}/> Hell</button><button className={theme==='dark'?'selected':''} onClick={() => void onTheme('dark')}><Moon size={18}/> Dunkel</button></div>
      <div className="dashboard-layout-options">{([{id:'balanced',label:'Ausgewogen',description:'Kalorien und Mahlzeiten links, Tagesinfos rechts.'},{id:'compact',label:'Kompakt',description:'Alle Karten in einem dichten Raster mit weniger Scrollen.'},{id:'focus',label:'Fokus',description:'Große Hauptkarten und Zusatzinfos in eigenen Reihen.'}] as {id:DashboardLayout;label:string;description:string}[]).map(item=><button type="button" key={item.id} className={'dashboard-layout-choice'+(dashboardLayout===item.id?' selected':'')} aria-pressed={dashboardLayout===item.id} onClick={()=>onDashboardLayout(item.id)}><span className={'layout-preview layout-preview-'+item.id}><i/><i/><i/><i/><i/></span><b>{item.label}</b><small>{item.description}</small><span className="layout-choice-status">{dashboardLayout===item.id?'Ausgewählt':'Layout auswählen'}</span></button>)}</div>
    </section>
    <section className="card"><CardHeader title="Deine Daten"/><p className="settings-copy">Deine Einträge liegen auf diesem Gerät im Browser-Speicher (IndexedDB). Erstelle regelmäßig ein Backup, um Datenverlust bei einem Geräte- oder Browserwechsel zu vermeiden.</p><div className="backup-actions"><button className="secondary-button" onClick={() => void onExport()}><ArrowDownToLine size={16}/> Backup exportieren</button><label className="secondary-button file-label">Backup importieren<input type="file" accept="application/json" onChange={e => void onImport(e.target.files?.[0])}/></label></div><p className="source-note">Deine Einträge werden lokal gespeichert und bei Anmeldung automatisch mit deinem E-Mail-Konto synchronisiert. Beim Wechsel des Kontos werden die Daten des jeweiligen Kontos geladen; lokale Werte eines anderen Kontos werden nicht übernommen.</p></section>
  </div>;
}
function NumberSetting({ label, unit, value, onChange, disabled = false }: { label: string; unit: string; value: number; onChange: (v: number) => void; disabled?: boolean }) { return <label className="number-setting"><span>{label}</span><div><input type="number" min="0" value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))}/><small>{unit}</small></div></label>; }
function FoodModal({ food, grams, setGrams, meal, setMeal, onCancel, onAdd }: { food: FoodProduct; grams: string; setGrams: (s: string) => void; meal: MealType; setMeal: (m: MealType) => void; onCancel: () => void; onAdd: () => void }) {
  const amount = Math.max(0, Number(grams) || 0) / 100;
  const qualityPercent = food.dataQuality === 'high' ? 95 : food.dataQuality === 'medium' ? 82 : 65;
  return <div className="modal-backdrop" onClick={onCancel}><div className="food-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={onCancel} aria-label="Schließen"><X size={18}/></button><div className="eyebrow">LEBENSMITTEL AUSWÄHLEN</div><h2>{food.name}</h2><p>{food.brand || 'Open Food Facts'} · Werte pro 100 g</p><div className="modal-kcal"><b>{fmt(food.kcalPer100g * amount)} kcal</b><span>für diese Menge</span></div><div className="quality-note"><span>Datenqualität der Nährwertangaben</span><b>{qualityPercent}%</b></div><label>Menge in Gramm<input type="number" min="1" max="5000" value={grams} onChange={e => setGrams(e.target.value)}/></label><label>Mahlzeit<select value={meal} onChange={e => setMeal(e.target.value as MealType)}>{mealTypes.map(m => <option key={m}>{m}</option>)}</select></label><div className="modal-macros"><span>Protein <b>{(food.proteinPer100g*amount).toFixed(1)} g</b></span><span>Kohlenhydrate <b>{(food.carbsPer100g*amount).toFixed(1)} g</b></span><span>Fett <b>{(food.fatPer100g*amount).toFixed(1)} g</b></span></div><div className="modal-actions"><button className="secondary-button" onClick={onCancel}>Abbrechen</button><button className="primary-button" onClick={onAdd}><Plus size={16}/> Zum Tagebuch</button></div></div></div>;
}
function OffLoadingIndicator({ label = 'Open Food Facts wird abgefragt …' }: { label?: string }) {
  return <div className="off-loading" role="status" aria-live="polite">
    <div className="off-loading-track" aria-hidden="true"><i /></div>
    <small>{label}</small>
  </div>;
}
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><div><Egg size={23}/></div><b>{title}</b><p>{text}</p></div>; }

export default App;
