import { useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, ChevronUp, Coins, Sparkles } from 'lucide-react';
import { db } from '../db';
import { getCommunityState } from '../lib/communityState';
import { awardDailyQuestProgress, createDailyQuests, type DailyQuestSnapshot } from '../lib/dailyQuests';

function localDateKey() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}

function PookieCelebration() {
  return <svg viewBox="0 0 64 64" aria-hidden="true">
    <path d="M10 34c0-15 9-25 22-25s22 10 22 25c0 14-9 23-22 23S10 48 10 34Z" fill="#A78BFA"/>
    <path d="M14 24c-5-7-8-3-7 2 1 4 5 6 8 6M50 24c5-7 8-3 7 2-1 4-5 6-8 6" fill="#A78BFA"/>
    <ellipse cx="24" cy="32" rx="2.4" ry="3.3" fill="#33264D"/><ellipse cx="40" cy="32" rx="2.4" ry="3.3" fill="#33264D"/>
    <path d="M25 40q7 9 14 0" fill="none" stroke="#33264D" strokeWidth="2.5" strokeLinecap="round"/>
    <circle cx="18" cy="39" r="3" fill="#D9C8FF"/><circle cx="46" cy="39" r="3" fill="#D9C8FF"/>
    <path d="m8 10 2 5 5 2-5 2-2 5-2-5-5-2 5-2zM54 5l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5L52.5 9z" fill="#F6C85F"/>
  </svg>;
}

export default function DailyQuestsWidget() {
  const [date, setDate] = useState(localDateKey);
  const [snapshot, setSnapshot] = useState<DailyQuestSnapshot>({ entries: [], water: [], favorites: [], workouts: [], steps: 0, actions: [] });
  const [loaded, setLoaded] = useState(false);
  const [community, setCommunity] = useState(() => getCommunityState());
  const [expanded, setExpanded] = useState(false);
  const [achievement, setAchievement] = useState<{ coins: number; perfect: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const [entries, water, foods, workouts, step] = await Promise.all([
          db.diaryEntries.where('date').equals(date).toArray(),
          db.waterEntries.where('date').equals(date).toArray(),
          db.foods.toArray(),
          db.workoutSessions.where('date').equals(date).toArray(),
          db.stepSummaries.get(date),
        ]);
        if (!active) return;
        setSnapshot({
          entries, water, favorites: foods.filter(food => food.isFavorite),
          workouts, steps: step?.steps ?? 0,
          actions: getCommunityState().actions[date] ?? [],
        });
        setCommunity(getCommunityState());
        setLoaded(true);
      } catch (error) {
        console.warn('Pookalories daily quests:', error);
      }
    };
    void refresh();
    const onChange = () => { void refresh(); };
    window.addEventListener('pookalories:data-changed', onChange);
    window.addEventListener('pookalories:data-imported', onChange);
    const midnightCheck = window.setInterval(() => {
      const current = localDateKey();
      if (current !== date) { setDate(current); setLoaded(false); }
    }, 15000);
    return () => {
      active = false;
      window.removeEventListener('pookalories:data-changed', onChange);
      window.removeEventListener('pookalories:data-imported', onChange);
      window.clearInterval(midnightCheck);
    };
  }, [date]);

  const tasks = useMemo(() => createDailyQuests(date, snapshot), [date, snapshot]);
  const completed = tasks.filter(task => task.done).length;

  useEffect(() => {
    if (!loaded) return;
    const result = awardDailyQuestProgress(date, completed);
    setCommunity(result.state);
    if (result.awarded > 0) setAchievement({ coins: result.awarded, perfect: result.perfectBonus > 0 });
  }, [loaded, date, completed]);

  useEffect(() => {
    if (!achievement) return;
    const timer = window.setTimeout(() => setAchievement(null), 4600);
    return () => window.clearTimeout(timer);
  }, [achievement]);

  const visibleTasks = expanded ? tasks : tasks.slice(0, 5);
  const bestScore = Math.max(completed, community.dailyScores[date] ?? 0);

  return <>
    <section className="card daily-quests-card" data-pookalories-tour="daily-quests">
      <div className="daily-quests-heading">
        <div><span className="eyebrow">KLEINE SCHRITTE, GROSSE ERFOLGE</span><h2>Deine Daily Quests</h2><p>Erledige kleine Aufgaben in deinem Tempo. Kein Kalorien- oder Gewichts-Druck.</p></div>
        <div className="daily-quests-score"><b>{completed}<small>/10</small></b><span>erledigt</span></div>
      </div>
      <div className="daily-quests-progress" role="progressbar" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={10}><i style={{ width: (completed * 10) + '%' }}/></div>
      <div className="daily-quests-list">
        {visibleTasks.map((task, index) => <div className={'daily-quest-row' + (task.done ? ' is-done' : '')} key={task.id}>
          <span className="daily-quest-check">{task.done ? <Check size={15}/> : String(index + 1).padStart(2, '0')}</span>
          <span className="daily-quest-copy"><b>{task.title}</b><small>{task.description}</small></span>
          <span className="daily-quest-category">{task.category}</span>
          {task.done && <CheckCircle2 className="daily-quest-complete" size={17}/>}
        </div>)}
      </div>
      <button type="button" className="daily-quests-expand" onClick={() => setExpanded(value => !value)}>
        {expanded ? <>Weniger anzeigen <ChevronUp size={15}/></> : <>Alle 10 Aufgaben anzeigen <ChevronDown size={15}/></>}
      </button>
    </section>
    {achievement && <div className="quest-achievement-overlay" role="status" aria-live="polite">
      <div className="quest-achievement-card">
        <div className="quest-achievement-spark quest-spark-one">✦</div><div className="quest-achievement-spark quest-spark-two">✧</div>
        <div className="quest-achievement-mascot"><PookieCelebration/></div>
        <div className="quest-achievement-copy"><span>POOKIE FEIERT MIT DIR</span><b>{achievement.perfect ? 'Alle Quests geschafft!' : 'Quest-Fortschritt!'}</b><small>{achievement.perfect ? 'Du hast heute alle 10 Aufgaben erledigt.' : 'Ein weiterer kleiner Erfolg für heute.'}</small><strong><Coins size={16}/> +{achievement.coins} Pookie-Münzen</strong></div>
        <Sparkles className="quest-achievement-glow" size={22}/>
      </div>
    </div>}
  </>;
}
