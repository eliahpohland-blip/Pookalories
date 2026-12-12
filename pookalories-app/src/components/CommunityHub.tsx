import { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, Check, CheckCircle2, Coins, Gift, Heart, LockKeyhole, ShoppingBag, Shirt, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';
import { db } from '../db';
import { getCommunityState, saveCommunityState } from '../lib/communityState';
import type { CommunityState } from '../types';
import type { DiaryEntry, FoodProduct, WaterEntry, WorkoutSession } from '../types';
import { supabase } from '../lib/supabase';
import Pookie3DView from './Pookie3DView';

type CommunityTask = { id: string; title: string; description: string; done: boolean; category: string };
type CosmeticSlot = 'head' | 'face' | 'outfit' | 'effect';
type ShopItem = { id: string; name: string; description: string; emoji: string; price: number; slot: CosmeticSlot; rewardLevel?: number };

const shopItems: ShopItem[] = [
  { id: 'star-crown', name: 'Sternenkrone', description: 'Ein bisschen Glanz für Pookie.', emoji: '👑', price: 25, slot: 'head' },
  { id: 'mint-bow', name: 'Minz-Schleife', description: 'Ein frischer Mint-Look.', emoji: '🎀', price: 35, slot: 'head' },
  { id: 'flower-crown', name: 'Blumenkranz', description: 'Ein Kranz für sonnige Tage.', emoji: '🌼', price: 50, slot: 'head' },
  { id: 'little-cap', name: 'Pookie-Cap', description: 'Sportlich und gemütlich.', emoji: '🧢', price: 80, slot: 'head' },
  { id: 'rainbow-scarf', name: 'Regenbogenschal', description: 'Bunte Wärme für Pookie.', emoji: '🌈', price: 65, slot: 'outfit' },
  { id: 'berry-hoodie', name: 'Beeren-Hoodie', description: 'Pookies kuscheliger Lieblingshoodie.', emoji: '🧥', price: 110, slot: 'outfit' },
  { id: 'cloud-sweater', name: 'Wolken-Pullover', description: 'Weich, hell und extra flauschig.', emoji: '☁️', price: 135, slot: 'outfit' },
  { id: 'moon-glasses', name: 'Mondbrille', description: 'Ein kleiner Glow für den Blick.', emoji: '🕶️', price: 90, slot: 'face' },
  { id: 'pixel-headphones', name: 'Pixel-Kopfhörer', description: 'Pookies Soundtrack für den Tag.', emoji: '🎧', price: 125, slot: 'face' },
  { id: 'sparkle-aura', name: 'Glitzer-Aura', description: 'Ein sanfter Sternen-Schein.', emoji: '✨', price: 180, slot: 'effect' },
  { id: 'rainbow-wings', name: 'Regenbogenflügel', description: 'Ein farbenfroher Auftritt.', emoji: '🪽', price: 220, slot: 'effect' },
  { id: 'cosmic-crown', name: 'Kosmische Krone', description: 'Level-Belohnung: Pookies Sternenmoment.', emoji: '🌟', price: 0, slot: 'head', rewardLevel: 5 },
  { id: 'starlight-aura', name: 'Sternenstaub-Aura', description: 'Level-Belohnung: ein leuchtender Wirbel.', emoji: '💫', price: 0, slot: 'effect', rewardLevel: 10 },
  { id: 'galaxy-wings', name: 'Galaxie-Flügel', description: 'Level-Belohnung: Pookies großer Auftritt.', emoji: '🌌', price: 0, slot: 'effect', rewardLevel: 15 },
];
const slotLabels: Record<CosmeticSlot, string> = { head: 'Kopf', face: 'Gesicht', outfit: 'Outfit', effect: 'Effekte' };

function localDateKey() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}
function shiftLocalDate(date: string, days: number) {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + days);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}
function stableHash(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export default function CommunityHub({ onOpenDiary, onOpenRecipes, onOpenFriends }: {
  onOpenDiary: () => void; onOpenRecipes: () => void; onOpenFriends: () => void;
}) {
  const [state, setState] = useState<CommunityState>(() => getCommunityState());
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [water, setWater] = useState<WaterEntry[]>([]);
  const [favorites, setFavorites] = useState<FoodProduct[]>([]);
  const [workouts, setWorkouts] = useState<WorkoutSession[]>([]);
  const [steps, setSteps] = useState(0);
  const [activeTab, setActiveTab] = useState<'home' | 'tasks' | 'wardrobe' | 'shop' | 'history'>('home');
  const [shopMessage, setShopMessage] = useState('');
  const [wardrobeFilter, setWardrobeFilter] = useState<CosmeticSlot | 'all'>('all');
  const date = localDateKey();

  async function refreshToday() {
    const [dayEntries, dayWater, savedFoods, dayWorkouts, daySteps] = await Promise.all([
      db.diaryEntries.where('date').equals(date).toArray(),
      db.waterEntries.where('date').equals(date).toArray(),
      db.foods.toArray(),
      db.workoutSessions.where('date').equals(date).toArray(),
      db.stepSummaries.where('date').equals(date).first(),
    ]);
    setEntries(dayEntries);
    setWater(dayWater);
    setFavorites(savedFoods.filter(item => item.isFavorite));
    setWorkouts(dayWorkouts);
    setSteps(daySteps?.steps ?? 0);
    setState(getCommunityState());
  }

  useEffect(() => {
    void refreshToday();
    const reload = () => { void refreshToday(); };
    window.addEventListener('pookalories:data-changed', reload);
    window.addEventListener('pookalories:data-imported', reload);
    return () => {
      window.removeEventListener('pookalories:data-changed', reload);
      window.removeEventListener('pookalories:data-imported', reload);
    };
  }, [date]);

  const actions = state.actions[date] ?? [];
  const mainTasks: CommunityTask[] = [
    { id: 'breakfast', title: 'Frühstück festhalten', description: 'Erfasse dein Frühstück im Tagebuch.', done: entries.some(item => item.meal === 'Frühstück'), category: 'Tagebuch' },
    { id: 'lunch', title: 'Mittagessen festhalten', description: 'Dokumentiere deine Mittagsmahlzeit.', done: entries.some(item => item.meal === 'Mittagessen'), category: 'Tagebuch' },
    { id: 'dinner', title: 'Abendessen festhalten', description: 'Halte dein Abendessen fest.', done: entries.some(item => item.meal === 'Abendessen'), category: 'Tagebuch' },
  ];
  const extraTasks: CommunityTask[] = [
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
  const tasks = useMemo(() => {
    const rotating = [...extraTasks].sort((a, b) => stableHash(date + a.id) - stableHash(date + b.id)).slice(0, 7);
    return [...mainTasks, ...rotating];
  }, [date, entries, water, favorites, workouts, steps, actions]);
  const rawScore = tasks.filter(task => task.done).length;
  const bestScore = Math.max(rawScore, state.dailyScores[date] ?? 0);
  const level = Math.floor(state.xp / 25) + 1;
  const equippedItems = state.equippedItems ?? (state.equippedItem ? { [state.equippedItem === 'rainbow-scarf' ? 'outfit' : 'head']: state.equippedItem } : {});
  const satisfaction = Math.min(100, 25 + bestScore * 7.5);
  const mood = bestScore >= 10 ? 'Überglücklich' : bestScore >= 7 ? 'Rundum zufrieden' : bestScore >= 4 ? 'Neugierig' : 'Entspannt';

  useEffect(() => {
    const current = getCommunityState();
    const previousBest = current.dailyScores[date] ?? 0;
    if (rawScore <= previousBest) return;
    const earned = rawScore - previousBest;
    const perfectBonus = rawScore === 10 && previousBest < 10 ? 5 : 0;
    const next = {
      ...current,
      coins: current.coins + earned + perfectBonus,
      xp: current.xp + earned + perfectBonus,
      dailyScores: { ...current.dailyScores, [date]: rawScore },
    };
    saveCommunityState(next);
    setState(next);
  }, [rawScore, date]);

  useEffect(() => {
    let active = true;
    const publishDailyScore = async () => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user || !active) return;
      const score = Math.max(rawScore, getCommunityState().dailyScores[date] ?? 0);
      if (score <= 0) return;
      const { error } = await supabase.from('daily_scores').upsert({
        user_id: user.id, score_date: date, score, level, mood,
      }, { onConflict: 'user_id,score_date' });
      if (error && !String(error.message).toLowerCase().includes('does not exist')) console.warn('Pookalories community score sync:', error.message);
    };
    void publishDailyScore();
    return () => { active = false; };
  }, [rawScore, date, level, mood]);

  function buy(item: ShopItem) {
    const current = getCommunityState();
    const equipped: Partial<Record<CosmeticSlot, string>> = { ...(current.equippedItems ?? {}) };
    if (!equipped.head && current.equippedItem && current.equippedItem !== 'rainbow-scarf') equipped.head = current.equippedItem;
    if (!equipped.outfit && current.equippedItem === 'rainbow-scarf') equipped.outfit = current.equippedItem;
    const owned = current.ownedItems.includes(item.id);

    if (owned) {
      const wasEquipped = equipped[item.slot] === item.id;
      if (wasEquipped) delete equipped[item.slot];
      else equipped[item.slot] = item.id;
      const next = { ...current, equippedItems: equipped, equippedItem: equipped.head ?? '' };
      saveCommunityState(next); setState(next);
      setShopMessage(wasEquipped ? item.name + ' abgelegt.' : item.name + ' angezogen.');
      return;
    }

    const currentLevel = Math.floor(current.xp / 25) + 1;
    if (item.rewardLevel && currentLevel < item.rewardLevel) {
      setShopMessage('Diese Belohnung wird ab Level ' + item.rewardLevel + ' freigeschaltet.');
      return;
    }
    const price = item.rewardLevel ? 0 : item.price;
    if (current.coins < price) {
      setShopMessage('Dir fehlen noch ' + (price - current.coins) + ' Pookie-Münzen.');
      return;
    }
    const next = {
      ...current,
      coins: current.coins - price,
      ownedItems: [...current.ownedItems, item.id],
      equippedItems: { ...equipped, [item.slot]: item.id },
      equippedItem: item.slot === 'head' ? item.id : (equipped.head ?? ''),
    };
    saveCommunityState(next); setState(next);
    setShopMessage(item.rewardLevel ? item.name + ' als Level-Belohnung erhalten!' : item.name + ' gehört jetzt Pookie!');
  }

  const weekDays = Array.from({ length: 7 }, (_, index) => shiftLocalDate(date, index - 6));
  const monthDays = Array.from({ length: 30 }, (_, index) => shiftLocalDate(date, index - 29));
  const weeklyScores = weekDays.map(day => state.dailyScores[day] ?? 0);
  const monthlyScores = monthDays.map(day => state.dailyScores[day] ?? 0);
  const average = (scores: number[]) => scores.length ? (scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1) : '0.0';

  return <div className="page-content community-page">
    <div className="community-hero card">
      <div className="community-hero-copy">
        <p className="eyebrow">DEIN KLEINER ALLTAGS-BUDDY</p><h2>Hey, ich bin Pookie!</h2>
        <p>Gemeinsam sammeln wir kleine Routinen. Jeder Eintrag zählt – nicht Kalorien sparen, sondern achtsam dokumentieren.</p>
        <div className="community-hero-stats">
          <div><span>Tages-Score</span><b>{bestScore}<small>/10</small></b></div>
          <div><span>Level</span><b>{level}</b></div>
          <div><span>Münzen</span><b><Coins size={15}/>{state.coins}</b></div>
        </div>
      </div>
      <div className="community-mascot-stage"><Pookie3DView equippedItems={equippedItems} compact onTap={() => setActiveTab("wardrobe")}/><div className="community-mascot-mood"><Heart size={13} fill="currentColor"/>{mood}</div>
        <div className="community-satisfaction"><span>Pookies Zufriedenheit</span><div><i style={{ width: satisfaction + '%' }}/></div><b>{Math.round(satisfaction)}%</b></div>
      </div>
    </div>

    <div className="community-tabs">
      <button className={activeTab === 'home' ? 'active' : ''} onClick={() => setActiveTab('home')}><Heart size={15}/> Pookie</button>
      <button className={activeTab === 'tasks' ? 'active' : ''} onClick={() => setActiveTab('tasks')}><CheckCircle2 size={15}/> Tagesaufgaben</button>
      <button className={activeTab === 'wardrobe' ? 'active' : ''} onClick={() => setActiveTab('wardrobe')}><Shirt size={15}/> Wardrobe</button>
      <button className={activeTab === 'shop' ? 'active' : ''} onClick={() => setActiveTab('shop')}><ShoppingBag size={15}/> Shop</button>
      <button className={activeTab === 'history' ? 'active' : ''} onClick={() => setActiveTab('history')}><Trophy size={15}/> Verlauf</button>
    </div>

    {activeTab === 'home' && <>
      <div className="community-two-column">
        <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">HEUTE, GANZ ENTSPANNT</p><h3>Deine kleinen Erfolge</h3></div><span className="community-score-pill">{bestScore}/10</span></div>
          <div className="community-score-track"><i style={{ width: bestScore * 10 + '%' }}/></div>
          <p className="community-soft-note">Du erhältst Punkte für regelmäßiges Tracking und positive Routinen. Es gibt keine Punkte für weniger Essen oder niedrigere Kalorien.</p>
          <div className="community-shortcuts"><button className="secondary-button" onClick={onOpenDiary}><BookOpen size={15}/> Tagebuch öffnen</button><button className="secondary-button" onClick={onOpenRecipes}><Sparkles size={15}/> Rezepte entdecken</button></div>
        </section>
        <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">GEMEINSAM SPIELEN</p><h3>Freunde & Rangliste</h3></div><Users size={20}/></div>
          <p className="community-soft-note">Vergleiche deine täglichen Tracking-Punkte mit Freunden. Geteilt werden nur Score und Pookie-Level – keine Mahlzeiten oder Körperdaten.</p>
          <button className="primary-button" onClick={onOpenFriends}>Freundesbereich öffnen <Users size={15}/></button>
        </section>
      </div>
      <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">DEIN WEG</p><h3>Level {level} · Pookie-Kumpel</h3></div><Award size={20}/></div>
        <div className="community-level-track"><i style={{ width: (state.xp % 25) * 4 + '%' }}/></div>
        <p className="community-soft-note">{25 - (state.xp % 25)} Punkte bis zum nächsten Level. Dein Fortschritt bleibt auch bei einem neuen Tag erhalten.</p>
      </section>
    </>}

    {activeTab === 'tasks' && <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">TÄGLICH NEU GEMISCHT</p><h3>Deine 10 Aufgaben</h3></div><span className="community-score-pill">{bestScore}/10</span></div>
      <p className="community-soft-note">Drei Mahlzeiten-Aufgaben und sieben wechselnde Routinen. Die Aufgaben werden automatisch erfüllt, sobald du sie in Pookalories erledigst.</p>
      <div className="community-task-list">{tasks.map((task, index) => <div className={'community-task ' + (task.done ? 'is-done' : '')} key={task.id}>
        <div className="community-task-number">{task.done ? <Check size={16}/> : String(index + 1).padStart(2, '0')}</div>
        <div className="community-task-copy"><b>{task.title}</b><span>{task.description}</span></div><span className="community-task-category">{task.category}</span>
      </div>)}</div>
    </section>}

    {activeTab === 'wardrobe' && <section className="card community-card pookie-wardrobe-card">
      <div className="community-card-heading"><div><p className="eyebrow">POOKIES KLEIDERSCHRANK</p><h3>Dein Pookie, dein Style</h3></div><span className="shop-balance"><Coins size={15}/>{state.coins}</span></div>
      <p className="community-soft-note">Ziehe Pookie mit der Maus oder deinem Finger, um ihn komplett zu drehen. Du kannst mehrere Cosmetics gleichzeitig kombinieren.</p>
      <div className="pookie-wardrobe-layout">
        <div className="pookie-wardrobe-stage"><Pookie3DView equippedItems={equippedItems}/><span className="pookie-wardrobe-hint">360° · Ziehen zum Drehen</span></div>
        <div className="pookie-wardrobe-inventory">
          <div className="pookie-wardrobe-filters">
            <button className={wardrobeFilter === 'all' ? 'active' : ''} onClick={() => setWardrobeFilter('all')}>Alle</button>
            {(Object.keys(slotLabels) as CosmeticSlot[]).map(slot => <button key={slot} className={wardrobeFilter === slot ? 'active' : ''} onClick={() => setWardrobeFilter(slot)}>{slotLabels[slot]}</button>)}
          </div>
          <div className="pookie-wardrobe-grid">
            {shopItems.filter(item => state.ownedItems.includes(item.id) && (wardrobeFilter === 'all' || item.slot === wardrobeFilter)).map(item => {
              const equipped = equippedItems[item.slot] === item.id;
              return <button type="button" key={item.id} className={'pookie-wardrobe-item' + (equipped ? ' is-equipped' : '')} onClick={() => buy(item)} aria-pressed={equipped}>
                <span>{item.emoji}</span><b>{item.name}</b><small>{equipped ? 'Getragen · Ablegen' : 'An Pookie anziehen'}</small>
              </button>;
            })}
            {!shopItems.some(item => state.ownedItems.includes(item.id) && (wardrobeFilter === 'all' || item.slot === wardrobeFilter)) && <div className="pookie-wardrobe-empty"><Sparkles size={22}/><b>Noch nichts im Schrank</b><span>Im Shop warten neue Looks und Level-Rewards auf dich.</span><button className="primary-button" onClick={() => setActiveTab('shop')}>Zum Shop</button></div>}
          </div>
        </div>
      </div>
      {shopMessage && <p className="community-soft-note" role="status">{shopMessage}</p>}
    </section>}

    {activeTab === 'shop' && <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">POOKIE'S COSMETIC STORE</p><h3>Neue Looks entdecken</h3></div><span className="shop-balance"><Coins size={15}/>{state.coins}</span></div>
      <p className="community-soft-note">Verdiene Münzen mit deinen Tagesaufgaben. Level-Rewards sind kostenlos, sobald du das jeweilige Level erreichst.</p>
      <div className="pookie-shop-feature"><Pookie3DView equippedItems={equippedItems} compact/><div><b>Dein aktueller Look</b><span>Jedes Teil bleibt dauerhaft in deinem Kleiderschrank. Kombiniere Kopf, Gesicht, Outfit und Effekte.</span><button className="secondary-button" onClick={() => setActiveTab('wardrobe')}>Wardrobe öffnen</button></div></div>
      <div className="pookie-shop-grid">{shopItems.map(item => {
        const owned = state.ownedItems.includes(item.id);
        const equipped = equippedItems[item.slot] === item.id;
        const rewardLocked = !!item.rewardLevel && level < item.rewardLevel;
        const canClaimReward = !!item.rewardLevel && !rewardLocked;
        const canAfford = state.coins >= item.price;
        return <article className={'community-shop-item pookie-shop-item' + (equipped ? ' is-equipped' : '') + (rewardLocked ? ' is-locked' : '')} key={item.id}>
          <div className="community-shop-preview">{item.emoji}</div><span className="pookie-shop-slot">{slotLabels[item.slot]}{item.rewardLevel ? ' · Level ' + item.rewardLevel : ''}</span><b>{item.name}</b><p>{item.description}</p>
          <button className={owned ? 'secondary-button' : 'primary-button'} disabled={!owned && (rewardLocked || (!canClaimReward && !canAfford))} onClick={() => buy(item)}>
            {owned ? equipped ? 'Angezogen ✓' : 'Anziehen' : rewardLocked ? <><LockKeyhole size={13}/> Level {item.rewardLevel}</> : canClaimReward ? <><Gift size={14}/> Belohnung abholen</> : <><Coins size={14}/>{item.price} kaufen</>}
          </button>
        </article>;
      })}</div>
      {shopMessage && <p className="community-soft-note" role="status">{shopMessage}</p>}
    </section>}
    {activeTab === 'history' && <div className="community-history-grid">
      <section className="card community-card"><p className="eyebrow">LETZTE 7 TAGE</p><h3>Wochenübersicht</h3><div className="community-history-bars">{weekDays.map((day, index) => <div key={day}><div className="community-history-bar"><i style={{ height: weeklyScores[index] * 10 + '%' }}/></div><b>{weeklyScores[index]}</b><span>{new Intl.DateTimeFormat('de-DE', { weekday: 'short' }).format(new Date(day + 'T12:00:00'))}</span></div>)}</div><p className="community-soft-note">Ø {average(weeklyScores)} von 10 Punkten pro Tag.</p></section>
      <section className="card community-card"><p className="eyebrow">LETZTE 30 TAGE</p><h3>Monatsübersicht</h3><div className="community-month-grid">{monthDays.map(day => <div key={day} title={day + ': ' + (state.dailyScores[day] ?? 0) + '/10'} className={'community-month-cell score-' + Math.min(10, state.dailyScores[day] ?? 0)}/>)}</div><p className="community-soft-note">Ø {average(monthlyScores)} von 10 Punkten pro Tag. Tage ohne Aktivität werden nicht bestraft – sie bleiben einfach leer.</p></section>
    </div>}
  </div>;
}
