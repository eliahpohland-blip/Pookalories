import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity, Apple, ArrowDownToLine, BookOpen, Bot, ChartNoAxesCombined, ChefHat,
  Check, ChevronRight, CircleHelp, Clock3, Droplets, Dumbbell, Egg, Heart, House,
  Menu, Moon, Plus, RefreshCw, ScanBarcode, Search, Settings, Sparkles, Star, Sun, Trash2,
  Utensils, Weight, X, type LucideIcon,
} from 'lucide-react';
import { createCustomFood, db, deleteCustomFood as removeCustomFood, exportAllData, getPreferences, getProfile, getSavedFoods, importAllData, initializeDatabase, savePreferences, saveProfile, toggleFoodFavorite } from './db';
import { findOpenFoodFactsBarcode, searchOpenFoodFacts } from './lib/openFoodFacts';
import { apiUrl, getApiBaseUrl, setApiBaseUrl } from './lib/api';
import { estimateMealFromText, mergeAiMealEstimate, recalculateMealComponent, summarizeMealEstimate, type AiMealEstimateResult } from './lib/mealEstimator';
import type { AppPreferences, ChatMessage, DailyTotals, DiaryEntry, FoodProduct, MealEstimate, MealType, Profile, ThemeMode, WaterEntry, WeightEntry } from './types';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
const uid = () => crypto.randomUUID();
const fmt = (n: number) => Math.round(n).toLocaleString('de-DE');
const mealTypes: MealType[] = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack'];
const initialTotals: DailyTotals = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'ai' | 'settings';
type RecipeIdea = { meal: MealType; title: string; description: string; prepMinutes: number; kcal: number; proteinG: number; carbsG: number; fatG: number; ingredients: string[]; steps: string[]; flexibleTip: string };
type MealSuggestionLookup = { status: 'loading' | 'done' | 'error'; products: FoodProduct[]; message?: string };
const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Fortschritt', ai: 'Pookie AI', settings: 'Einstellungen' };

function Pookie({ size = 54 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Pookie-Maskottchen">
    <path d="M10 34c0-15 9-25 22-25s22 10 22 25c0 14-9 23-22 23S10 48 10 34Z" fill="#A78BFA"/>
    <path d="M14 24c-5-7-8-3-7 2 1 4 5 6 8 6M50 24c5-7 8-3 7 2-1 4-5 6-8 6" fill="#A78BFA"/>
    <ellipse cx="24" cy="32" rx="2.4" ry="3.3" fill="#33264D"/><ellipse cx="40" cy="32" rx="2.4" ry="3.3" fill="#33264D"/>
    <path d="M27 41q5 5 10 0" fill="none" stroke="#33264D" strokeWidth="2" strokeLinecap="round"/>
    <circle cx="18" cy="39" r="3" fill="#D9C8FF"/><circle cx="46" cy="39" r="3" fill="#D9C8FF"/>
  </svg>;
}

function App() {
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<Page>('dashboard');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('light');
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
  const [mealDescription, setMealDescription] = useState('');
  const [mealEstimate, setMealEstimate] = useState<MealEstimate | null>(null);
  const [mealAiAnalyzing, setMealAiAnalyzing] = useState(false);
  const [mealAiMessage, setMealAiMessage] = useState('');
  const [mealSuggestionLookups, setMealSuggestionLookups] = useState<Record<string, MealSuggestionLookup>>({});
  const [toast, setToast] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [recipeIdeas, setRecipeIdeas] = useState<RecipeIdea[]>([]);
  const [recipeLoading, setRecipeLoading] = useState(false);
  const [recipeError, setRecipeError] = useState('');
  const [expandedRecipes, setExpandedRecipes] = useState<string[]>([]);

  const totals = useMemo(() => entries.reduce((acc, e) => ({
    kcal: acc.kcal + e.kcal, proteinG: acc.proteinG + e.proteinG,
    carbsG: acc.carbsG + e.carbsG, fatG: acc.fatG + e.fatG,
  }), initialTotals), [entries]);
  const waterToday = waterEntries.reduce((sum, e) => sum + e.amountMl, 0);

  async function refreshSavedFoods() {
    setSavedFoods(await getSavedFoods());
  }

  async function refreshDaily() {
    const date = today();
    const [dayEntries, dayWater, allWeights, messages] = await Promise.all([
      db.diaryEntries.where('date').equals(date).sortBy('createdAt'),
      db.waterEntries.where('date').equals(date).sortBy('createdAt'),
      db.weightEntries.orderBy('date').reverse().toArray(),
      db.chatMessages.orderBy('createdAt').toArray(),
    ]);
    setEntries(dayEntries); setWaterEntries(dayWater); setWeights(allWeights); setChatMessages(messages);
  }

  useEffect(() => {
    (async () => {
      await initializeDatabase();
      const [p, pref] = await Promise.all([getProfile(), getPreferences()]);
      setProfile(p); setTheme(pref.theme); await Promise.all([refreshDaily(), refreshSavedFoods()]); setReady(true);
    })().catch(() => showToast('Die lokale Datenbank konnte nicht geladen werden.'));
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(''), 2600); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (ready && profile && !recipeIdeas.length && !recipeLoading && !recipeError) void loadRecipeIdeas(); }, [ready, profile, savedFoods]);
  function showToast(message: string) { setToast(message); }

  async function changeTheme(next: ThemeMode) {
    setTheme(next);
    const pref: AppPreferences = { id: 'local', theme: next };
    await savePreferences(pref);
  }
  async function updateProfile(patch: Partial<Profile>) {
    if (!profile) return;
    const next = { ...profile, ...patch, updatedAt: new Date().toISOString() };
    setProfile(next); await saveProfile(next);
  }
  async function addWater(amountMl: number) {
    if (!Number.isFinite(amountMl) || amountMl < 1 || amountMl > 2000) { showToast('Bitte eine Menge zwischen 1 und 2.000 ml eingeben.'); return; }
    await db.waterEntries.add({ id: uid(), date: today(), amountMl, createdAt: new Date().toISOString() });
    await refreshDaily(); showToast(`${amountMl} ml Wasser eingetragen.`);
  }
  async function deleteEntry(id: string) {
    await db.diaryEntries.delete(id); await refreshDaily(); showToast('Eintrag entfernt.');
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
  async function loadRecipeIdeas(force = false) {
    if (recipeLoading || (!force && recipeIdeas.length > 0)) return;
    const cacheKey = `pookalories-recipe-ideas-${today()}`;
    if (!force) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as RecipeIdea[];
          if (Array.isArray(parsed) && parsed.length === 4 && mealTypes.every(type => parsed.some(item => item.meal === type))) { setRecipeIdeas(parsed); return; }
        }
      } catch { /* Beschädigter Cache wird ignoriert und neu geladen. */ }
    }
    setRecipeLoading(true); setRecipeError('');
    try {
      const response = await fetch(apiUrl('/api/ai/recipe-ideas'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          calorieGoal: profile?.calorieGoal ?? 2000,
          proteinGoalG: profile?.proteinGoalG ?? 100,
          preferences: savedFoods.filter(food => food.isFavorite).slice(0, 12).map(food => food.name),
        }),
      });
      const data = await response.json() as { recipes?: RecipeIdea[]; error?: string };
      if (!response.ok) throw new Error(data.error || 'Rezeptideen sind gerade nicht verfügbar.');
      const validMeals = new Set<MealType>(mealTypes);
      const valid = Array.isArray(data.recipes) ? data.recipes.filter(item => validMeals.has(item.meal) && item.title && Array.isArray(item.ingredients) && Array.isArray(item.steps)).slice(0, 4) : [];
      if (valid.length !== 4) throw new Error('Die KI hat nicht für alle Mahlzeiten eine vollständige Idee geliefert. Bitte erneut versuchen.');
      setRecipeIdeas(valid);
      try { localStorage.setItem(cacheKey, JSON.stringify(valid)); } catch { /* Cache ist optional; die Rezeptideen bleiben im React-State verfügbar. */ }
    } catch (error) {
      setRecipeError(error instanceof Error ? error.message : 'Rezeptideen konnten nicht geladen werden.');
    } finally { setRecipeLoading(false); }
  }
  function useRecipeIdea(recipe: RecipeIdea) {
    setMeal(recipe.meal);
    setMealDescription(`${recipe.title}: ${recipe.ingredients.join(', ')}`);
    setMealEstimate(null); setMealAiMessage('Rezept übernommen. Pookie kann die Zutaten jetzt für dein Tagebuch analysieren.');
    setPage('diary');
  }

  async function runFoodSearch() {
    if (searchText.trim().length < 2) { setSearchError('Bitte mindestens zwei Zeichen eingeben.'); return; }
    setSearching(true); setSearchError(''); setFoods([]);
    try { setFoods(await searchOpenFoodFacts(searchText.trim())); }
    catch (e) { setSearchError(e instanceof Error ? e.message : 'Suche fehlgeschlagen.'); }
    finally { setSearching(false); }
  }
  async function runBarcodeSearch() {
    if (!/^\d{8,14}$/.test(barcode.trim())) { setSearchError('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben.'); return; }
    setSearching(true); setSearchError('');
    try { const product = await findOpenFoodFactsBarcode(barcode.trim()); setSelectedFood(product); setGrams('100'); }
    catch (e) { setSearchError(e instanceof Error ? e.message : 'Barcode nicht gefunden.'); }
    finally { setSearching(false); }
  }
  async function analyzeMealDescription() {
    const description = mealDescription.trim();
    if (description.length < 2) { showToast('Beschreibe bitte kurz deine Mahlzeit.'); return; }
    const localEstimate = estimateMealFromText(description, savedFoods.filter(food => food.source === 'custom' || food.isFavorite));
    setMealEstimate(localEstimate);
    setMealSuggestionLookups({});
    setMealAiAnalyzing(true);
    setMealAiMessage('Pookie prüft die Beschreibung und sucht nach weiteren Zutaten …');
    try {
      const response = await fetch(apiUrl('/api/ai/meal-estimate'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: description,
          detected: localEstimate.components.map(component => ({ name: component.foodName, grams: component.grams })),
          unmatched: localEstimate.unmatched,
        }),
      });
      const data = await response.json() as AiMealEstimateResult & { error?: string };
      if (!response.ok) throw new Error(data.error || 'KI-Erkennung gerade nicht verfügbar.');
      const merged = mergeAiMealEstimate(localEstimate, data);
      setMealEstimate(merged);
      setMealAiMessage(merged.unmatched.length
        ? 'KI-Prüfung abgeschlossen. Einige Bestandteile sind weiterhin ungeklärt und müssen vor dem Speichern geprüft werden.'
        : 'KI-Prüfung abgeschlossen. Bitte kontrolliere die automatisch geschätzten Mengen und Nährwerte.');
      if (!merged.components.length) showToast('Ich konnte keine Lebensmittel sicher zuordnen.');
    } catch (error) {
      setMealAiMessage(`${error instanceof Error ? error.message : 'KI-Erkennung nicht verfügbar.'} Die lokale Erkennung bleibt angezeigt.`);
    } finally {
      setMealAiAnalyzing(false);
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
    const entry: DiaryEntry = {
      id: uid(), date: today(), meal, foodName: mealDescription.trim(), foodSource: 'custom',
      grams: mealEstimate.components.reduce((sum, component) => sum + component.grams, 0),
      kcal: mealEstimate.kcal, proteinG: mealEstimate.proteinG, carbsG: mealEstimate.carbsG, fatG: mealEstimate.fatG,
      createdAt: new Date().toISOString(), entryType: 'estimated-meal', inputDescription: mealDescription.trim(),
      confidencePercent: mealEstimate.confidencePercent, confidenceKind: 'portion-estimate',
      confidenceNote: 'Orientierungswert aus Lebensmittelerkennung und typischen Portionsannahmen – keine gemessene Trefferquote.',
      components: mealEstimate.components,
    };
    await db.diaryEntries.add(entry);
    setMealDescription(''); setMealEstimate(null);
    await refreshDaily(); setPage('diary'); showToast('Geschätzte Mahlzeit wurde ins Tagebuch übernommen.');
  }

  async function addFoodToDiary() {
    if (!selectedFood || !profile) return;
    const amount = Number(grams);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 5000) { showToast('Bitte eine Menge zwischen 1 und 5.000 g eingeben.'); return; }
    const factor = amount / 100;
    const entry: DiaryEntry = {
      id: uid(), date: today(), meal, foodName: selectedFood.name, foodSource: selectedFood.source,
      grams: amount, kcal: selectedFood.kcalPer100g * factor, proteinG: selectedFood.proteinPer100g * factor,
      carbsG: selectedFood.carbsPer100g * factor, fatG: selectedFood.fatPer100g * factor, createdAt: new Date().toISOString(),
      entryType: 'single-food', confidencePercent: selectedFood.dataQuality === 'high' ? 95 : selectedFood.dataQuality === 'medium' ? 82 : 65,
      confidenceKind: 'database-quality', confidenceNote: 'Datenqualitätswert anhand der verfügbaren Nährwertfelder in Open Food Facts; keine gemessene Produktgenauigkeit.',
    };
    await db.diaryEntries.add(entry); setSelectedFood(null); await refreshDaily(); setPage('diary'); showToast('Lebensmittel zum Tagebuch hinzugefügt.');
  }
  async function addWeight() {
    const weightKg = Number(weightInput.replace(',', '.'));
    if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) { showToast('Bitte ein Gewicht zwischen 20 und 400 kg eingeben.'); return; }
    await db.weightEntries.add({ id: uid(), date: today(), weightKg, createdAt: new Date().toISOString() });
    setWeightInput(''); await refreshDaily(); showToast('Gewicht gespeichert.');
  }
  async function sendChat() {
    const message = chatInput.trim();
    if (!message || chatBusy) return;
    const userMessage: ChatMessage = { id: uid(), role: 'user', content: message, createdAt: new Date().toISOString() };
    await db.chatMessages.add(userMessage); setChatMessages(prev => [...prev, userMessage]); setChatInput(''); setChatBusy(true);
    try {
      const response = await fetch(apiUrl('/api/ai/chat'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: chatMessages.slice(-8).map(m => ({ role: m.role, content: m.content })), context: { calorieGoal: profile?.calorieGoal, eatenKcal: Math.round(totals.kcal), proteinG: Math.round(totals.proteinG), carbsG: Math.round(totals.carbsG), fatG: Math.round(totals.fatG) } }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Pookie AI ist gerade nicht verfügbar.');
      const assistant: ChatMessage = { id: uid(), role: 'assistant', content: payload.reply, createdAt: new Date().toISOString() };
      await db.chatMessages.add(assistant); setChatMessages(prev => [...prev, assistant]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unbekannter Fehler';
      const assistant: ChatMessage = { id: uid(), role: 'assistant', content: `Ich bin gerade nicht erreichbar: ${msg}\n\nPrüfe, ob der Pookalories-Server läuft und ein API-Schlüssel hinterlegt ist.`, createdAt: new Date().toISOString() };
      await db.chatMessages.add(assistant); setChatMessages(prev => [...prev, assistant]);
    } finally { setChatBusy(false); }
  }
  async function exportData() {
    const data = await exportAllData(); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `pookalories-backup-${today()}.json`; a.click(); URL.revokeObjectURL(url);
  }
  async function importData(file?: File) {
    if (!file) return;
    try { const payload = JSON.parse(await file.text()); await importAllData(payload); const p = await getProfile(); const pref = await getPreferences(); setProfile(p); setTheme(pref.theme); await Promise.all([refreshDaily(), refreshSavedFoods()]); showToast('Backup erfolgreich importiert.'); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Import fehlgeschlagen.'); }
  }

  const navItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: House }, { id: 'diary', label: 'Tagebuch', icon: BookOpen },
    { id: 'recipes', label: 'Rezeptideen', icon: ChefHat }, { id: 'foods', label: 'Lebensmittel', icon: Search }, { id: 'progress', label: 'Fortschritt', icon: ChartNoAxesCombined },
  ];
  const secondaryItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'ai', label: 'Pookie AI', icon: Bot }, { id: 'settings', label: 'Einstellungen', icon: Settings },
  ];
  const dateLabel = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const greeting = new Date().getHours() < 11 ? 'Guten Morgen' : new Date().getHours() < 18 ? 'Hallo' : 'Guten Abend';

  if (!ready || !profile) return <div className="loading-screen"><Pookie size={72}/><strong>Pookalories wird vorbereitet …</strong></div>;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">p.</div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
      <div className="nav-group"><div className="nav-label">WORKSPACE</div>{navItems.map(item => <NavButton key={item.id} active={page === item.id} icon={item.icon} label={item.label} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}/>)}</div>
      <div className="nav-group"><div className="nav-label">ASSISTENT</div>{secondaryItems.map(item => <NavButton key={item.id} active={page === item.id} icon={item.icon} label={item.label} onClick={() => { setPage(item.id); setMobileMenuOpen(false); }}/>)}</div>
      <div className="sidebar-bottom"><div className="mascot-note"><Pookie size={48}/><div><b>Hey, Pookie!</b><p>Schön, dass du heute dabei bist.</p></div></div><div className="free-note"><Heart size={13}/> Kostenlos. Ohne Premium-Stufen.</div></div>
    </aside>
    {mobileMenuOpen && <button className="mobile-scrim" aria-label="Menü schließen" onClick={() => setMobileMenuOpen(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="heading-wrap"><button className="mobile-menu-button" aria-label="Menü öffnen" onClick={() => setMobileMenuOpen(true)}><Menu size={20}/></button><div><h1>{page === 'dashboard' ? `${greeting} 👋` : pageTitles[page]}</h1><p>{page === 'dashboard' ? `Dein Überblick für ${dateLabel}` : dateLabel}</p></div></div>
        <div className="top-actions"><button className="icon-button" onClick={() => void changeTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Farbschema umschalten">{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button><div className="profile-avatar">P</div></div>
      </header>
      {page === 'dashboard' && <Dashboard profile={profile} totals={totals} entries={entries} water={waterToday} onNavigate={setPage} onAddWater={addWater} onQuickAdd={() => setPage('diary')} recipes={recipeIdeas} recipesLoading={recipeLoading} recipesError={recipeError} onRecipes={() => setPage('recipes')} onUseRecipe={useRecipeIdea}/>}
      {page === 'diary' && <DiaryPage entries={entries} totals={totals} onDelete={deleteEntry} onAdd={() => setPage('foods')} mealDescription={mealDescription} setMealDescription={value => { setMealDescription(value); setMealEstimate(null); setMealSuggestionLookups({}); setMealAiMessage(''); }} meal={meal} setMeal={setMeal} estimate={mealEstimate} onAnalyze={analyzeMealDescription} analyzing={mealAiAnalyzing} aiMessage={mealAiMessage} onUpdateComponent={updateEstimatedComponent} onSaveEstimatedMeal={addEstimatedMealToDiary} suggestions={mealSuggestionLookups} onSearchUnknown={searchUnknownMealTerm} onUseSuggestion={useUnknownMealSuggestion}/>}
      {page === 'recipes' && <RecipesPage recipes={recipeIdeas} loading={recipeLoading} error={recipeError} expanded={expandedRecipes} onToggle={id => setExpandedRecipes(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])} onRefresh={() => void loadRecipeIdeas(true)} onUse={useRecipeIdea}/> }
      {page === 'foods' && <FoodsPage searchText={searchText} setSearchText={setSearchText} foods={foods} savedFoods={savedFoods} searching={searching} error={searchError} barcode={barcode} setBarcode={setBarcode} onSearch={runFoodSearch} onBarcode={runBarcodeSearch} onSelect={food => { setSelectedFood(food); setGrams('100'); }} onToggleFavorite={toggleFavorite} onCreateCustomFood={addCustomFood} onDeleteCustomFood={deleteOwnFood}/ >}
      {page === 'progress' && <ProgressPage totals={totals} entries={entries} water={waterToday} weights={weights} weightInput={weightInput} setWeightInput={setWeightInput} onAddWeight={addWeight}/>}
      {page === 'ai' && <AiPage messages={chatMessages} input={chatInput} setInput={setChatInput} busy={chatBusy} onSend={sendChat}/>}
      {page === 'settings' && <SettingsPage profile={profile} onSave={updateProfile} theme={theme} onTheme={changeTheme} onExport={exportData} onImport={importData} apiBaseUrl={getApiBaseUrl()} onSaveApiBaseUrl={setApiBaseUrl}/>}
    </main>
    <nav className="mobile-nav">{[{id:'dashboard' as Page,label:'Home',icon:House},{id:'diary' as Page,label:'Tagebuch',icon:BookOpen},{id:'recipes' as Page,label:'Rezepte',icon:ChefHat},{id:'foods' as Page,label:'Suche',icon:Search},{id:'ai' as Page,label:'KI',icon:Bot}].map(item => { const Icon = item.icon; return <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => setPage(item.id)}><Icon size={19}/><span>{item.label}</span></button>; })}</nav>
    {selectedFood && <FoodModal food={selectedFood} grams={grams} setGrams={setGrams} meal={meal} setMeal={setMeal} onCancel={() => setSelectedFood(null)} onAdd={addFoodToDiary}/>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function NavButton({ active, icon: Icon, label, onClick }: { active: boolean; icon: typeof House; label: string; onClick: () => void }) {
  return <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}><Icon size={18}/><span>{label}</span></button>;
}

function Dashboard({ profile, totals, entries, water, onNavigate, onAddWater, onQuickAdd, recipes, recipesLoading, recipesError, onRecipes, onUseRecipe }: {
  profile: Profile; totals: DailyTotals; entries: DiaryEntry[]; water: number; onNavigate: (p: Page) => void; onAddWater: (amount: number) => void; onQuickAdd: () => void; recipes: RecipeIdea[]; recipesLoading: boolean; recipesError: string; onRecipes: () => void; onUseRecipe: (recipe: RecipeIdea) => void;
}) {
  const remaining = Math.max(0, profile.calorieGoal - totals.kcal); const percent = Math.min(100, totals.kcal / Math.max(1, profile.calorieGoal) * 100);
  const mealIcons = ['☀', '◉', '☾', '♡'];
  const macros = [
    { name: 'Protein', value: totals.proteinG, goal: profile.proteinGoalG, unit: 'g', color: 'var(--purple)' },
    { name: 'Kohlenhydrate', value: totals.carbsG, goal: profile.carbsGoalG, unit: 'g', color: 'var(--orange)' },
    { name: 'Fett', value: totals.fatG, goal: profile.fatGoalG, unit: 'g', color: 'var(--pink)' },
  ];
  return <div className="dashboard-grid">
    <div className="dashboard-left">
      <section className="card calorie-card"><div className="calorie-layout"><div className="calorie-ring"><svg viewBox="0 0 160 160"><circle className="ring-track" cx="80" cy="80" r="70"/><circle className="ring-value" cx="80" cy="80" r="70" style={{ strokeDashoffset: 440 - 440 * percent / 100 }}/></svg><div className="ring-center"><strong>{fmt(remaining)}</strong><span>kcal übrig</span></div></div><div className="calorie-copy"><div className="eyebrow">DEIN TAGESZIEL</div><h2>Du bist auf deinem Weg.</h2><p>Jeder kleine Schritt zählt. Bleib dran!</p><div className="stats-row"><Stat value={fmt(totals.kcal)} label="Gegessen"/><Stat value="0" label="Aktivität"/><Stat value={fmt(profile.calorieGoal)} label="Tagesziel"/></div></div></div></section>
      <section className="card"><CardHeader title="Deine Makros" eyebrow="HEUTE"/><div className="macro-grid">{macros.map(m => <div className="macro-card" key={m.name}><span className="macro-label"><i style={{ background: m.color }}/> {m.name}</span><b>{fmt(m.value)} g</b><small>Ziel: {fmt(m.goal)} g</small><div className="progress-track"><div className="progress-fill" style={{ width: `${Math.min(100, m.value / Math.max(m.goal, 1) * 100)}%`, background: m.color }}/></div></div>)}</div></section>
      <section className="card"><CardHeader title="Deine Mahlzeiten" eyebrow={`${entries.length} EINTRÄGE`}/><div className="meal-list">{mealTypes.map((meal, i) => { const items = entries.filter(e => e.meal === meal); const kcal = items.reduce((s,e) => s + e.kcal, 0); return <div className="meal-row" key={meal}><div className="meal-icon">{mealIcons[i]}</div><div className="meal-info"><b>{meal}</b><span>{items.length ? items.map(e => e.foodName).join(', ') : 'Noch nichts eingetragen'}</span></div><b className="meal-calories">{items.length ? `${fmt(kcal)} kcal` : '–'}</b></div>; })}</div><button className="outline-action" onClick={onQuickAdd}><Plus size={16}/> Mahlzeit beschreiben</button></section>
      <section className="card daily-recipe-card"><div className="recipe-section-heading"><div><div className="eyebrow">INSPIRATION FÜR HEUTE</div><h2>Was könnte ich essen?</h2><p>Eine Idee für jede Mahlzeit – ganz ohne langes Überlegen.</p></div><button className="icon-button" onClick={onRecipes} aria-label="Alle Rezeptideen öffnen"><ChevronRight size={18}/></button></div>{recipesLoading && <div className="recipe-loading"><Sparkles size={16}/> Pookie stellt Ideen zusammen …</div>}{recipesError && !recipes.length && <div className="recipe-error"><span>{recipesError}</span><button className="text-action" onClick={onRecipes}>Rezeptideen öffnen</button></div>}{recipes.map(recipe => <div className="daily-recipe-row" key={recipe.meal}><div className="daily-recipe-copy"><span>{recipe.meal}</span><b>{recipe.title}</b><small><Clock3 size={12}/> {recipe.prepMinutes} Min. · {fmt(recipe.kcal)} kcal</small></div><button className="recipe-open-button" onClick={() => onUseRecipe(recipe)} aria-label={`${recipe.title} übernehmen`}><ChevronRight size={17}/></button></div>)}<button className="outline-action" onClick={onRecipes}><ChefHat size={16}/> Alle Rezeptideen ansehen</button></section>
    </div>
    <div className="dashboard-right">
      <section className="card"><CardHeader title="Wasser trinken" eyebrow="HYDRATION"/><div className="water-summary"><div><b>{(water/1000).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})} l</b><span>von {(profile.waterGoalMl/1000).toLocaleString('de-DE')} Litern</span></div><Droplets size={28} color="var(--purple)"/></div><div className="water-progress"><div style={{ width: `${Math.min(100, water/profile.waterGoalMl*100)}%` }}/></div><div className="water-control"><input aria-label="Wassermenge in Millilitern" type="number" min="1" max="2000" defaultValue="250" id="water-ml"/><span>ml</span><button className="small-primary" onClick={() => { const el = document.getElementById('water-ml') as HTMLInputElement; onAddWater(Number(el.value)); }}>Hinzufügen</button></div></section>
      <section className="card"><CardHeader title="Schnell hinzufügen"/><div className="quick-grid"><QuickAction icon={Plus} label="Mahlzeit beschreiben" onClick={onQuickAdd}/><QuickAction icon={ScanBarcode} label="Barcode" onClick={() => onNavigate('foods')}/><QuickAction icon={Bot} label="Pookie AI" onClick={() => onNavigate('ai')}/><QuickAction icon={Activity} label="Fortschritt" onClick={() => onNavigate('progress')}/></div></section>
      <section className="card pookie-card"><div><CardHeader title="Dein Pookie-Moment"/><p>Du musst nicht perfekt sein. Bleib neugierig, tracke in deinem Tempo und feiere kleine Fortschritte.</p></div><Pookie size={74}/></section>
    </div>
  </div>;
}
function Stat({ value, label }: { value: string; label: string }) { return <div className="stat"><b>{value}</b><span>{label}</span></div>; }
function CardHeader({ title, eyebrow }: { title: string; eyebrow?: string }) { return <div className="card-header"><h2>{title}</h2>{eyebrow && <span>{eyebrow}</span>}</div>; }
function QuickAction({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) { return <button className="quick-action" onClick={onClick}><i><Icon size={17}/></i>{label}</button>; }

function DiaryPage({ entries, totals, onDelete, onAdd, mealDescription, setMealDescription, meal, setMeal, estimate, onAnalyze, analyzing, aiMessage, onUpdateComponent, onSaveEstimatedMeal, suggestions, onSearchUnknown, onUseSuggestion }: {
  entries: DiaryEntry[]; totals: DailyTotals; onDelete: (id: string) => void; onAdd: () => void;
  mealDescription: string; setMealDescription: (value: string) => void; meal: MealType; setMeal: (value: MealType) => void;
  estimate: MealEstimate | null; onAnalyze: () => void; analyzing: boolean; aiMessage: string; onUpdateComponent: (id: string, grams: number) => void; onSaveEstimatedMeal: () => void;
  suggestions: Record<string, MealSuggestionLookup>; onSearchUnknown: (term: string) => void; onUseSuggestion: (term: string, food: FoodProduct) => void;
}) {
  return <div className="page-content">
    <p className="page-intro">Tracke Mahlzeiten mit wenigen Worten oder erfasse einzelne Produkte ganz genau.</p>
    <section className="card meal-estimator-card">
      <CardHeader title="Mahlzeit beschreiben" eyebrow="SCHNELLTRACKING"/>
      <p className="estimator-intro">Schreib einfach auf, was du gegessen hast. Pookalories erkennt bekannte Lebensmittel und schlägt typische Portionsgrößen vor.</p>
      <textarea className="meal-description-input" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder="z. B. Skyr mit Banane und dazu 2x Babybell" aria-label="Mahlzeit beschreiben"/>
      <div className="estimator-controls">
        <label className="meal-type-select"><span>Mahlzeit</span><select value={meal} onChange={e => setMeal(e.target.value as MealType)}>{mealTypes.map(type => <option key={type}>{type}</option>)}</select></label>
        <button className="primary-button" onClick={onAnalyze} disabled={analyzing || mealDescription.trim().length < 2}><Sparkles size={15}/> {analyzing ? 'Pookie analysiert …' : 'Mit Pookie analysieren'}</button>
      </div>
      {aiMessage && <p className="source-note" role="status">{aiMessage}</p>}
      {estimate && <MealEstimatePreview estimate={estimate} onUpdateComponent={onUpdateComponent} onSave={onSaveEstimatedMeal} suggestions={suggestions} onSearchUnknown={onSearchUnknown} onUseSuggestion={onUseSuggestion}/>}
      <p className="source-note">Lebensmittelwerte sind generische Durchschnittswerte, keine konkreten Markenprodukte. Der Prozentsatz beschreibt die Schätzsicherheit anhand der Erkennung und Portionsannahmen – keine gemessene Trefferquote.</p>
    </section>
    <section className="card"><CardHeader title="Dein Tagebuch" eyebrow={`${fmt(totals.kcal)} KCAL`}/>{entries.length ? <div className="diary-list">{entries.map(e => <div className="diary-item diary-item-rich" key={e.id}><div className="meal-icon"><Utensils size={17}/></div><div className="diary-info"><b>{e.foodName}</b><span>{e.meal} · {fmt(e.grams)} g gesamt · {fmt(e.proteinG)} g Protein</span>{e.components?.length ? <small className="component-summary">{e.components.map(c => `${c.foodName} ${fmt(c.grams)} g`).join(' · ')}</small> : null}{e.confidencePercent != null && <small className="confidence-inline">{e.confidenceKind === 'portion-estimate' ? 'Schätzsicherheit' : 'Datenqualität'}: {e.confidencePercent}%</small>}</div><strong>{fmt(e.kcal)} kcal</strong><button className="icon-quiet" aria-label={`${e.foodName} entfernen`} onClick={() => onDelete(e.id)}><Trash2 size={16}/></button></div>)}</div> : <EmptyState title="Dein Tagebuch ist noch leer" text="Beschreibe oben deine Mahlzeit oder füge ein einzelnes Lebensmittel hinzu."/>}<button className="outline-action" onClick={onAdd}><Plus size={16}/> Einzelnes Lebensmittel suchen</button></section>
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
    {estimate.unmatched.length > 0 && <div className="estimate-warning"><b>Noch nicht zugeordnet: {estimate.unmatched.join(', ')}</b><span>Diese Wörter konnten keinem Lebensmittel aus dem Katalog zugeordnet werden. Du kannst Open Food Facts nach passenden Produkten durchsuchen und den richtigen Treffer auswählen. Unaufgelöste Zutaten werden nicht einfach weggelassen.</span>
      <div className="unknown-food-list">{estimate.unmatched.map(term => { const lookup = suggestions[term]; return <div className="unknown-food-item" key={term}><div className="unknown-food-heading"><strong>{term}</strong><button className="text-action" onClick={() => onSearchUnknown(term)} disabled={lookup?.status === 'loading'}>{lookup?.status === 'loading' ? 'Suche läuft …' : 'In Open Food Facts suchen'}</button></div>{lookup?.message && <small>{lookup.message}</small>}{lookup?.products.map(product => <button className="food-suggestion" key={`${product.sourceId ?? product.name}-${product.brand ?? ''}`} onClick={() => onUseSuggestion(term, product)}><span><b>{product.name}</b><small>{product.brand || 'Open Food Facts'} · {product.dataQuality === 'high' ? 'vollständige Makros' : product.dataQuality === 'medium' ? 'teilweise Makros' : 'begrenzte Nährwerte'}</small></span><strong>{fmt(product.kcalPer100g)} kcal / 100 g</strong></button>)}</div>; })}</div>
    </div>}
    {estimate.components.length > 0 && <>
      <div className="estimate-total"><div><span>Geschätzte Mahlzeit</span><b>{fmt(estimate.kcal)} kcal</b></div><div className="estimate-macros"><span>Protein <b>{estimate.proteinG.toFixed(1)} g</b></span><span>Kohlenhydrate <b>{estimate.carbsG.toFixed(1)} g</b></span><span>Fett <b>{estimate.fatG.toFixed(1)} g</b></span></div></div>
      <div className="confidence-meter"><div><span>{estimate.confidenceLabel}</span><b>{estimate.confidencePercent}%</b></div><div className="progress-track"><div className="progress-fill" style={{width: `${estimate.confidencePercent}%`}}/></div></div>
      <button className="primary-button estimate-save" onClick={onSave} disabled={estimate.unmatched.length > 0 || estimate.components.some(component => component.grams <= 0)}><Check size={16}/> Mahlzeit ins Tagebuch übernehmen</button>
    </>}
  </div>;
}
function FoodsPage({ searchText, setSearchText, foods, savedFoods, searching, error, barcode, setBarcode, onSearch, onBarcode, onSelect, onToggleFavorite, onCreateCustomFood, onDeleteCustomFood }: {
  searchText: string; setSearchText: (s: string) => void; foods: FoodProduct[]; savedFoods: FoodProduct[]; searching: boolean; error: string;
  barcode: string; setBarcode: (s: string) => void; onSearch: () => void; onBarcode: () => void; onSelect: (f: FoodProduct) => void;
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
        <div className="search-line"><div className="input-with-icon"><Search size={17}/><input value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={e => e.key === 'Enter' && onSearch()} placeholder="z. B. Skyr, Banane, Haferflocken"/></div><button className="primary-button" onClick={onSearch} disabled={searching}>{searching ? 'Suche …' : 'Suchen'}</button></div>
        <div className="barcode-line"><div className="input-with-icon"><ScanBarcode size={17}/><input value={barcode} onChange={e => setBarcode(e.target.value)} onKeyDown={e => e.key === 'Enter' && onBarcode()} inputMode="numeric" placeholder="Barcode / EAN eingeben"/></div><button className="secondary-button" onClick={onBarcode} disabled={searching}>Barcode suchen</button></div>
        <p className="source-note">Produktdaten: Open Food Facts. Nährwerte und Vollständigkeit können je nach Produkt variieren.</p>
        {error && <div className="inline-error">{error}</div>}
        {searching && <div className="empty">Produkte werden gesucht …</div>}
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

function RecipesPage({ recipes, loading, error, expanded, onToggle, onRefresh, onUse }: { recipes: RecipeIdea[]; loading: boolean; error: string; expanded: string[]; onToggle: (id: string) => void; onRefresh: () => void; onUse: (recipe: RecipeIdea) => void }) {
  return <div className="page-content recipes-page">
    <div className="recipes-intro"><div><p className="eyebrow">POOKIE HAT IDEEN FÜR DICH</p><h2>Keine Ahnung, was du essen sollst?</h2><p>Hier sind vier alltagstaugliche Vorschläge. Du kannst Zutaten austauschen und ein Rezept direkt als Mahlzeit übernehmen.</p></div><button className="primary-button" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? 'spin-icon' : ''}/>{loading ? 'Neue Ideen …' : 'Neue Ideen'}</button></div>
    {loading && !recipes.length && <section className="card recipe-empty-loading"><Pookie size={62}/><b>Pookie denkt sich etwas Leckeres aus …</b><span>Frühstück, Mittagessen, Abendessen und Snack.</span></section>}
    {error && <div className="recipe-error"><span>{error}</span><button className="text-action" onClick={onRefresh}>Erneut versuchen</button></div>}
    <div className="recipe-grid">{recipes.map(recipe => { const isOpen = expanded.includes(recipe.meal); return <section className="card recipe-card" key={recipe.meal}>
      <div className="recipe-card-top"><span className="recipe-meal-tag">{recipe.meal}</span><span className="recipe-time"><Clock3 size={13}/> {recipe.prepMinutes} Min.</span></div>
      <h3>{recipe.title}</h3><p className="recipe-description">{recipe.description}</p>
      <div className="recipe-macros"><b>{fmt(recipe.kcal)} <small>kcal</small></b><span>{fmt(recipe.proteinG)} g Protein</span><span>{fmt(recipe.carbsG)} g KH</span><span>{fmt(recipe.fatG)} g Fett</span></div>
      <button className="recipe-details-toggle" onClick={() => onToggle(recipe.meal)}>{isOpen ? 'Details ausblenden' : 'Zutaten & Zubereitung'} <ChevronRight size={15} className={isOpen ? 'rotate-down' : ''}/></button>
      {isOpen && <div className="recipe-details"><div><b>Zutaten</b><ul>{recipe.ingredients.map((item, index) => <li key={`${recipe.meal}-i-${index}`}>{item}</li>)}</ul></div><div><b>So geht’s</b><ol>{recipe.steps.map((item, index) => <li key={`${recipe.meal}-s-${index}`}>{item}</li>)}</ol></div><p className="recipe-flex-tip"><Sparkles size={14}/>{recipe.flexibleTip}</p></div>}
      <button className="primary-button recipe-use-button" onClick={() => onUse(recipe)}><Plus size={15}/> Als Mahlzeit übernehmen</button>
    </section>; })}</div>
    {!loading && !recipes.length && !error && <section className="card"><EmptyState title="Noch keine Rezeptideen" text="Lass Pookie vier Vorschläge zusammenstellen."/><button className="primary-button" onClick={onRefresh}>Rezeptideen erstellen</button></section>}
    <p className="source-note">Nährwerte sind KI-basierte Orientierungswerte. Wenn du ein Rezept übernimmst, analysiert Pookie die Zutaten noch einmal für dein Tagebuch. Prüfe Mengen und Zutaten vor dem Speichern.</p>
  </div>;
}

function ProgressPage({ totals, entries, water, weights, weightInput, setWeightInput, onAddWeight }: { totals: DailyTotals; entries: DiaryEntry[]; water: number; weights: WeightEntry[]; weightInput: string; setWeightInput: (s: string) => void; onAddWeight: () => void }) {
  return <div className="page-content"><p className="page-intro">Ein erster Überblick über deine Tracking-Aktivität.</p><div className="summary-grid"><SummaryCard icon={Dumbbell} value={`${fmt(totals.kcal)} kcal`} label="Heute gegessen"/><SummaryCard icon={Utensils} value={String(entries.length)} label="Tagebucheinträge"/><SummaryCard icon={Droplets} value={`${fmt(water)} ml`} label="Wasser getrunken"/></div><section className="card"><CardHeader title="Gewicht dokumentieren" eyebrow="KÖRPERGEWICHT"/><div className="weight-input-line"><div className="input-with-icon"><Weight size={17}/><input value={weightInput} onChange={e => setWeightInput(e.target.value)} type="text" inputMode="decimal" placeholder="z. B. 75,5"/></div><span>kg</span><button className="primary-button" onClick={onAddWeight}>Speichern</button></div>{weights.length ? <div className="weight-list">{weights.slice(0,10).map(w => <div key={w.id}><span>{new Date(`${w.date}T12:00:00`).toLocaleDateString('de-DE')}</span><b>{w.weightKg.toLocaleString('de-DE',{maximumFractionDigits:1})} kg</b></div>)}</div> : <EmptyState title="Noch keine Gewichtseinträge" text="Trage dein Gewicht ein, um im Laufe der Zeit deinen Verlauf aufzubauen."/>}</section></div>;
}
function SummaryCard({ icon: Icon, value, label }: { icon: LucideIcon; value: string; label: string }) { return <div className="card summary-card"><i><Icon size={19}/></i><b>{value}</b><span>{label}</span></div>; }
function AiPage({ messages, input, setInput, busy, onSend }: { messages: ChatMessage[]; input: string; setInput: (s: string) => void; busy: boolean; onSend: () => void }) {
  return <div className="page-content ai-page"><p className="page-intro">Stelle Fragen zu Lebensmitteln, Nährwerten und alltagstauglicher Ernährung.</p><section className="card chat-card"><div className="chat-heading"><div className="ai-avatar"><Sparkles size={20}/></div><div><b>Pookie AI</b><span>Dein Ernährungsbegleiter</span></div><span className="coming-pill">API erforderlich</span></div><div className="chat-messages">{messages.length === 0 && <div className="ai-welcome"><Pookie size={86}/><h2>Hey! Ich bin Pookie.</h2><p>Ich kann dir helfen, dein Ernährungstagebuch zu verstehen und Fragen rund um Lebensmittel zu beantworten. Verbinde zuerst den KI-Server, damit ich antworten kann.</p><div className="suggestion-row"><button onClick={() => setInput('Wie kann ich mehr Protein in mein Frühstück einbauen?')}>Protein-Frühstück</button><button onClick={() => setInput('Erkläre mir meine Makronährstoffe.')}>Makros verstehen</button></div></div>}{messages.map(m => <div className={`chat-bubble ${m.role}`} key={m.id}><span>{m.role === 'user' ? 'Du' : 'Pookie'}</span><p>{m.content}</p></div>)}{busy && <div className="chat-bubble assistant"><span>Pookie</span><p>Pookie denkt nach …</p></div>}</div><form className="chat-compose" onSubmit={e => { e.preventDefault(); onSend(); }}><input value={input} onChange={e => setInput(e.target.value)} placeholder="Schreib Pookie eine Nachricht …"/><button className="primary-button" disabled={!input.trim() || busy}><Sparkles size={16}/> Senden</button></form></section><p className="disclaimer"><CircleHelp size={14}/> Pookie AI ist kein medizinischer Dienst und ersetzt keine professionelle Ernährungs- oder Gesundheitsberatung.</p></div>;
}
function SettingsPage({ profile, onSave, theme, onTheme, onExport, onImport, apiBaseUrl, onSaveApiBaseUrl }: { profile: Profile; onSave: (patch: Partial<Profile>) => Promise<void>; theme: ThemeMode; onTheme: (t: ThemeMode) => Promise<void>; onExport: () => Promise<void>; onImport: (file?: File) => Promise<void>; apiBaseUrl: string; onSaveApiBaseUrl: (url: string) => void }) {
  const [draft, setDraft] = useState(profile);
  const [apiDraft, setApiDraft] = useState(apiBaseUrl);
  useEffect(() => setDraft(profile), [profile]);
  useEffect(() => setApiDraft(apiBaseUrl), [apiBaseUrl]);
  const update = (key: 'calorieGoal' | 'proteinGoalG' | 'carbsGoalG' | 'fatGoalG' | 'waterGoalMl', val: string) => setDraft(prev => ({ ...prev, [key]: Number(val) }));
  return <div className="page-content settings-page"><p className="page-intro">Deine Ziele, Darstellung und Datensicherung.</p><section className="card"><CardHeader title="Deine Tagesziele"/><div className="settings-grid"><NumberSetting label="Kalorienziel" unit="kcal" value={draft.calorieGoal} onChange={v => update('calorieGoal',''+v)}/><NumberSetting label="Protein" unit="g" value={draft.proteinGoalG} onChange={v => update('proteinGoalG',''+v)}/><NumberSetting label="Kohlenhydrate" unit="g" value={draft.carbsGoalG} onChange={v => update('carbsGoalG',''+v)}/><NumberSetting label="Fett" unit="g" value={draft.fatGoalG} onChange={v => update('fatGoalG',''+v)}/><NumberSetting label="Wasserziel" unit="ml" value={draft.waterGoalMl} onChange={v => update('waterGoalMl',''+v)}/></div><button className="primary-button save-settings" onClick={() => void onSave({ calorieGoal: Math.max(500,draft.calorieGoal), proteinGoalG: Math.max(0,draft.proteinGoalG), carbsGoalG: Math.max(0,draft.carbsGoalG), fatGoalG: Math.max(0,draft.fatGoalG), waterGoalMl: Math.max(250,draft.waterGoalMl) })}><Check size={16}/> Ziele speichern</button></section><section className="card"><CardHeader title="Online-KI verbinden"/><p className="settings-copy">Für Pookie AI, die automatische Mahlzeitenanalyse und Rezeptideen benötigt die App eine erreichbare Pookalories-Serveradresse. Trage hier die HTTPS-Adresse deines Deployments ein (ohne /api am Ende).</p><label className="number-setting api-url-setting"><span>Serveradresse</span><input type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://pookalories.onrender.com" value={apiDraft} onChange={e => setApiDraft(e.target.value)}/></label><button className="secondary-button save-settings" onClick={() => onSaveApiBaseUrl(apiDraft)}>Serveradresse speichern</button><p className="source-note">Deine Adresse wird nur lokal auf diesem Gerät gespeichert. Der Groq-API-Schlüssel gehört ausschließlich auf den Server, niemals in die App.</p></section><section className="card"><CardHeader title="Darstellung"/><div className="theme-options"><button className={theme==='light'?'selected':''} onClick={() => void onTheme('light')}><Sun size={18}/> Hell</button><button className={theme==='dark'?'selected':''} onClick={() => void onTheme('dark')}><Moon size={18}/> Dunkel</button></div></section><section className="card"><CardHeader title="Deine Daten"/><p className="settings-copy">Deine Einträge liegen auf diesem Gerät im Browser-Speicher (IndexedDB). Erstelle regelmäßig ein Backup, um Datenverlust bei einem Geräte- oder Browserwechsel zu vermeiden.</p><div className="backup-actions"><button className="secondary-button" onClick={() => void onExport()}><ArrowDownToLine size={16}/> Backup exportieren</button><label className="secondary-button file-label">Backup importieren<input type="file" accept="application/json" onChange={e => void onImport(e.target.files?.[0])}/></label></div><p className="source-note">Cloud-Synchronisierung und Benutzerkonten sind noch nicht aktiviert. Die SQL-Grundlage dafür liegt im Projektordner.</p></section></div>;
}
function NumberSetting({ label, unit, value, onChange }: { label: string; unit: string; value: number; onChange: (v: number) => void }) { return <label className="number-setting"><span>{label}</span><div><input type="number" min="0" value={value} onChange={e => onChange(Number(e.target.value))}/><small>{unit}</small></div></label>; }
function FoodModal({ food, grams, setGrams, meal, setMeal, onCancel, onAdd }: { food: FoodProduct; grams: string; setGrams: (s: string) => void; meal: MealType; setMeal: (m: MealType) => void; onCancel: () => void; onAdd: () => void }) {
  const amount = Math.max(0, Number(grams) || 0) / 100;
  const qualityPercent = food.dataQuality === 'high' ? 95 : food.dataQuality === 'medium' ? 82 : 65;
  return <div className="modal-backdrop" onClick={onCancel}><div className="food-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={onCancel} aria-label="Schließen"><X size={18}/></button><div className="eyebrow">LEBENSMITTEL AUSWÄHLEN</div><h2>{food.name}</h2><p>{food.brand || 'Open Food Facts'} · Werte pro 100 g</p><div className="modal-kcal"><b>{fmt(food.kcalPer100g * amount)} kcal</b><span>für diese Menge</span></div><div className="quality-note"><span>Datenqualität der Nährwertangaben</span><b>{qualityPercent}%</b></div><label>Menge in Gramm<input type="number" min="1" max="5000" value={grams} onChange={e => setGrams(e.target.value)}/></label><label>Mahlzeit<select value={meal} onChange={e => setMeal(e.target.value as MealType)}>{mealTypes.map(m => <option key={m}>{m}</option>)}</select></label><div className="modal-macros"><span>Protein <b>{(food.proteinPer100g*amount).toFixed(1)} g</b></span><span>Kohlenhydrate <b>{(food.carbsPer100g*amount).toFixed(1)} g</b></span><span>Fett <b>{(food.fatPer100g*amount).toFixed(1)} g</b></span></div><div className="modal-actions"><button className="secondary-button" onClick={onCancel}>Abbrechen</button><button className="primary-button" onClick={onAdd}><Plus size={16}/> Zum Tagebuch</button></div></div></div>;
}
function EmptyState({ title, text }: { title: string; text: string }) { return <div className="empty-state"><div><Egg size={23}/></div><b>{title}</b><p>{text}</p></div>; }

export default App;
