import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, Crown, Plus, RefreshCw, ShieldCheck, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import AuthPanel from './AuthPanel';

type FriendProfile = { user_id: string; friend_code: string; display_name: string };
type Friendship = { id: string; requester_id: string; addressee_id: string; status: 'pending' | 'accepted'; created_at: string };
type ScoreRow = { user_id: string; score_date: string; score: number; level: number };

function todayKey() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => p.find(item => item.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}
function dateOffset(date: string, days: number) {
  const value = new Date(date + 'T12:00:00');
  value.setDate(value.getDate() - days);
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const get = (type: string) => p.find(item => item.type === type)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}
function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint8Array(10);
  crypto.getRandomValues(values);
  return Array.from(values, item => alphabet[item % alphabet.length]).join('');
}

export default function FriendsHub() {
  const [userId, setUserId] = useState('');
  const [myProfile, setMyProfile] = useState<FriendProfile | null>(null);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [profiles, setProfiles] = useState<Record<string, FriendProfile>>({});
  const [scores, setScores] = useState<ScoreRow[]>([]);
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  async function load() {
    setBusy(true); setError('');
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = auth.user;
      if (!user) { setUserId(''); setMyProfile(null); setFriendships([]); setProfiles({}); setScores([]); setAuthChecked(true); return; }
      setUserId(user.id);
      let { data: own, error: ownError } = await supabase.from('community_profiles').select('user_id,friend_code,display_name').eq('user_id', user.id).maybeSingle();
      if (ownError) throw ownError;
      if (!own) {
        const displayName = String(user.user_metadata?.full_name || user.user_metadata?.name || 'Pookie').slice(0, 32);
        const { data: created, error: createError } = await supabase.from('community_profiles').insert({ user_id: user.id, friend_code: makeCode(), display_name: displayName }).select('user_id,friend_code,display_name').single();
        if (createError) throw createError;
        own = created;
      }
      setMyProfile(own as FriendProfile);
      const { data: edges, error: edgeError } = await supabase.from('friendships').select('id,requester_id,addressee_id,status,created_at').or('requester_id.eq.' + user.id + ',addressee_id.eq.' + user.id);
      if (edgeError) throw edgeError;
      const connections = (edges ?? []) as Friendship[];
      setFriendships(connections);
      const friendIds = [...new Set(connections.map(item => item.requester_id === user.id ? item.addressee_id : item.requester_id))];
      const profileIds = [...new Set([user.id, ...friendIds])];
      const { data: people, error: peopleError } = await supabase.from('community_profiles').select('user_id,friend_code,display_name').in('user_id', profileIds);
      if (peopleError) throw peopleError;
      const lookup: Record<string, FriendProfile> = {};
      for (const person of (people ?? []) as FriendProfile[]) lookup[person.user_id] = person;
      setProfiles(lookup);
      const today = todayKey();
      const days = period === 'day' ? 0 : period === 'week' ? 6 : 29;
      const { data: rankings, error: scoreError } = await supabase.from('daily_scores').select('user_id,score_date,score,level').in('user_id', profileIds).gte('score_date', dateOffset(today, days)).lte('score_date', today);
      if (scoreError) throw scoreError;
      setScores((rankings ?? []) as ScoreRow[]);
      setAuthChecked(true);
    } catch (cause) {
      const problem = cause instanceof Error ? cause.message : 'Freunde konnten nicht geladen werden.';
      setError(problem.includes('community_profiles') || problem.includes('friendships') || problem.includes('daily_scores')
        ? 'Die Freundes-Datenbank ist noch nicht eingerichtet. Die Migration supabase/migrations/20261211_community_social.sql muss einmal im Supabase SQL-Editor ausgeführt werden.'
        : problem);
      setAuthChecked(true);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    void load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => { void load(); });
    return () => subscription.unsubscribe();
  }, [period]);

  async function addFriend(event: FormEvent) {
    event.preventDefault();
    if (!userId) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const code = friendCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 10) throw new Error('Ein Freundescode besteht aus 10 Zeichen.');
      const { data: matches, error: targetError } = await supabase.rpc('lookup_community_friend_code', { requested_code: code });
      if (targetError) throw targetError;
      const target = Array.isArray(matches) ? matches[0] : null;
      if (!target) throw new Error('Dieser Freundescode wurde nicht gefunden. Prüfe den Code und achte darauf, dass der andere Nutzer sein Konto bereits einmal geöffnet hat.');
      if (target.user_id === userId) throw new Error('Das ist dein eigener Freundescode.');
      const { data: existing, error: existingError } = await supabase.from('friendships').select('id,status').or('and(requester_id.eq.' + userId + ',addressee_id.eq.' + target.user_id + '),and(requester_id.eq.' + target.user_id + ',addressee_id.eq.' + userId + ')').maybeSingle();
      if (existingError) throw existingError;
      if (existing) throw new Error(existing.status === 'accepted' ? 'Ihr seid bereits befreundet.' : 'Eine Anfrage zwischen euch besteht bereits.');
      const { error: insertError } = await supabase.from('friendships').insert({ requester_id: userId, addressee_id: target.user_id, status: 'pending' });
      if (insertError) throw insertError;
      setFriendCodeInput(''); setMessage('Freundschaftsanfrage an ' + target.display_name + ' gesendet.');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Freund konnte nicht hinzugefügt werden.'); }
    finally { setBusy(false); }
  }

  async function answerRequest(id: string, accept: boolean) {
    setBusy(true); setError('');
    try {
      if (accept) {
        const { data: accepted, error } = await supabase.rpc('accept_community_friend_request', { request_id: id });
        if (error) throw error;
        if (!accepted) throw new Error('Diese Anfrage ist nicht mehr offen oder gehört nicht zu deinem Konto.');
      } else {
        const { error } = await supabase.from('friendships').delete().eq('id', id);
        if (error) throw error;
      }
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Anfrage konnte nicht verarbeitet werden.'); }
    finally { setBusy(false); }
  }

  async function removeFriend(id: string) {
    if (!window.confirm('Möchtest du diese Freundschaft wirklich beenden?')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error } = await supabase.from('friendships').delete().eq('id', id);
      if (error) throw error;
      setMessage('Freundschaft entfernt.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Freundschaft konnte nicht entfernt werden.');
    } finally { setBusy(false); }
  }

  async function copyCode() {
    if (!myProfile) return;
    try { await navigator.clipboard.writeText(myProfile.friend_code); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setError('Code konnte nicht kopiert werden. Bitte markiere ihn und kopiere ihn manuell.'); }
  }

  const rankings = useMemo(() => {
    const totals = new Map<string, { score: number; days: number; best: number }>();
    for (const row of scores) {
      const current = totals.get(row.user_id) ?? { score: 0, days: 0, best: 0 };
      current.score += row.score; current.days += 1; current.best = Math.max(current.best, row.score);
      totals.set(row.user_id, current);
    }
    return [...totals.entries()].map(([id, value]) => ({
      id, name: profiles[id]?.display_name || (id === userId ? 'Du' : 'Freund'),
      score: value.score, days: value.days, best: value.best, average: value.days ? (value.score / value.days).toFixed(1) : '0.0',
    })).sort((a, b) => b.score - a.score || Number(b.average) - Number(a.average));
  }, [scores, profiles, userId]);

  if (!authChecked) return <div className="loading-screen">Freunde werden geladen …</div>;
  if (!userId) return <div className="page-content friends-page"><section className="card friends-login-card"><div className="friends-login-icon"><Users size={30}/></div><h2>Freunde machen Pookalories noch schöner.</h2><p>Für Freundescodes und Ranglisten brauchst du ein persönliches Konto. Deine Ernährungseinträge bleiben privat.</p><AuthPanel variant="settings"/></section></div>;

  return <div className="page-content friends-page">
    <div className="friends-header"><div><p className="eyebrow">GEMEINSAM DRANBLEIBEN</p><h2>Deine Freunde</h2><p>Teilt kleine Erfolge – niemals Mahlzeiten oder Körperdaten.</p></div><button className="outline-action" onClick={() => void load()} disabled={busy}><RefreshCw size={14} className={busy ? 'spin-icon' : ''}/> Aktualisieren</button></div>
    {myProfile && <section className="card friends-code-card"><div><p className="eyebrow">DEIN PERSÖNLICHER FREUNDESCODE</p><h3>{myProfile.friend_code}</h3><p>Teile den Code mit Freunden, damit sie dir eine Anfrage senden können.</p></div><button className="primary-button" onClick={() => void copyCode()}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? 'Kopiert' : 'Code kopieren'}</button></section>}
    <section className="card friends-add-card"><h3><UserPlus size={18}/> Freund hinzufügen</h3><form onSubmit={addFriend}><input required value={friendCodeInput} onChange={event => setFriendCodeInput(event.target.value.toUpperCase())} placeholder="10-stelligen Freundescode eingeben" maxLength={10} aria-label="Freundescode"/><button className="primary-button" type="submit" disabled={busy || friendCodeInput.trim().length !== 10}><Plus size={15}/> Anfrage senden</button></form>{friendCodeInput.trim().length !== 10 && <small className="input-guidance">Bitte gib den vollständigen 10-stelligen Freundescode in das Textfeld ein.</small>}</section>
    {message && <p className="friends-message" role="status">{message}</p>}
    {error && <div className="recipe-error" role="alert">{error}</div>}
    <section className="card friends-list-card"><h3><Users size={18}/> Freundschaftsanfragen</h3>
      {friendships.filter(item => item.status === 'pending' && item.addressee_id === userId).length
        ? friendships.filter(item => item.status === 'pending' && item.addressee_id === userId).map(item => <div className="friend-row" key={item.id}><div><b>{profiles[item.requester_id]?.display_name || 'Neuer Freund'}</b><small>möchte sich mit dir verbinden</small></div><button className="secondary-button" disabled={busy} onClick={() => void answerRequest(item.id, false)}><X size={14}/> Ablehnen</button><button className="primary-button" disabled={busy} onClick={() => void answerRequest(item.id, true)}><Check size={14}/> Annehmen</button></div>)
        : <p className="community-soft-note">Noch keine offenen Anfragen.</p>}
      <h3 className="friends-subheading">Gesendete Anfragen</h3>
      {friendships.filter(item => item.status === 'pending' && item.requester_id === userId).length
        ? friendships.filter(item => item.status === 'pending' && item.requester_id === userId).map(item => <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[item.addressee_id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[item.addressee_id]?.display_name || 'Pookie'}</b><small>Anfrage gesendet · wartet auf Antwort</small></div><button className="secondary-button" disabled={busy} onClick={() => void answerRequest(item.id, false)}><X size={14}/> Zurückziehen</button></div>)
        : <p className="community-soft-note">Du hast keine offenen gesendeten Anfragen.</p>}
      <h3 className="friends-subheading">Deine Freundesliste</h3>
      {friendships.filter(item => item.status === 'accepted').map(item => {
        const id = item.requester_id === userId ? item.addressee_id : item.requester_id;
        return <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[id]?.display_name || 'Freund'}</b><small>Verbunden · Score wird nur mit dir geteilt</small></div><button className="secondary-button friend-remove-button" disabled={busy} onClick={() => void removeFriend(item.id)}><UserMinus size={14}/> Entfernen</button></div>;
      })}
      {!friendships.some(item => item.status === 'accepted') && <p className="community-soft-note">Füge deinen ersten Freund mit einem Code hinzu.</p>}
    </section>
    <section className="card friends-ranking-card"><div className="community-card-heading"><div><p className="eyebrow">SCORE-VERGLEICH</p><h3>Rangliste</h3></div><Crown size={22}/></div>
      <div className="community-tabs friends-period-tabs"><button className={period === 'day' ? 'active' : ''} onClick={() => setPeriod('day')}>Heute</button><button className={period === 'week' ? 'active' : ''} onClick={() => setPeriod('week')}>Woche</button><button className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>Monat</button></div>
      {rankings.length ? <>
        <div className="friends-podium">{rankings.slice(0, 3).map((item, index) => <article className={`friends-podium-card place-${index + 1} ${item.id === userId ? 'is-self' : ''}`} key={item.id}>
          <span className="friends-podium-medal">{index === 0 ? <Crown size={17}/> : '#' + (index + 1)}</span>
          <span className="friends-podium-avatar">{item.name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase()}</span>
          <b>{item.name}{item.id === userId ? ' (Du)' : ''}</b>
          <strong>{item.score}{period === 'day' ? '/10' : ' Pkt.'}</strong>
          <small>{period === 'day' ? 'Bestwert ' + item.best + '/10' : item.days + ' aktive Tage · Ø ' + item.average + '/10'}</small>
        </article>)}</div>
        {rankings.length > 3 && <div className="friends-ranking-list">{rankings.slice(3).map((item, index) => <div className={`friends-rank-row ${item.id === userId ? 'is-self' : ''}`} key={item.id}><span className="friends-rank-number">{index + 4}</span><div><b>{item.name}{item.id === userId ? ' (Du)' : ''}</b><small>{period === 'day' ? 'Bestwert ' + item.best + '/10' : item.days + ' aktive Tage · Ø ' + item.average + '/10'}</small></div><strong>{item.score}{period === 'day' ? '/10' : ' Pkt.'}</strong></div>)}</div>}
      </> : <p className="community-soft-note">Sobald ihr Scores gesammelt habt, erscheinen sie hier.</p>}
    </section>
    <p className="friends-privacy-note"><ShieldCheck size={15}/> Es werden ausschließlich Anzeigename, Freundescode, Maskottchen-Level und Tracking-Score geteilt. Lebensmittel, Kalorien, Gewicht und Tagebucheinträge bleiben privat.</p>
  </div>;
}
