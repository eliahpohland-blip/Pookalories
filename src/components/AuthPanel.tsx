import { useEffect, useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabase';
import { syncPookalories } from '../lib/cloudSync';

type AuthPanelProps = {
  variant?: 'settings' | 'welcome';
  onGuestContinue?: () => void;
};

export default function AuthPanel({ variant = 'settings', onGuestContinue }: AuthPanelProps) {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    let appUrlListener: { remove: () => Promise<void> } | undefined;

    const completeOAuthCallback = async (url: string, browserCallback: boolean) => {
      const callback = new URL(url);
      const callbackError = callback.searchParams.get('error_description') || callback.searchParams.get('error');
      if (callbackError) throw new Error(callbackError);

      const code = callback.searchParams.get('code');
      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        if (browserCallback) {
          callback.searchParams.delete('code');
          window.history.replaceState({}, document.title, callback.pathname + callback.search + callback.hash);
        }
        if (active) {
          setUser(data.session?.user ?? null);
          setMessage('Google-Anmeldung erfolgreich.');
        }
        return;
      }

      const params = new URLSearchParams(callback.hash.replace(/^#/, ''));
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      if (accessToken && refreshToken) {
        const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (error) throw error;
        if (browserCallback) window.history.replaceState({}, document.title, callback.pathname + callback.search);
        if (active) {
          setUser(data.session?.user ?? null);
          setMessage('Google-Anmeldung erfolgreich.');
        }
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      if (session?.user && event === 'SIGNED_IN') {
        setMessage('Anmeldung erfolgreich. Deine Kontodaten werden geladen …');
      }
      if (event === 'SIGNED_OUT') setMessage('');
    });

    const onCloudError = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      setMessage('Cloud-Synchronisierung fehlgeschlagen: ' + (detail?.message || 'Bitte prüfe Verbindung und Cloud-Einstellungen.'));
    };
    window.addEventListener('pookalories:cloud-sync-error', onCloudError);

    const initializeAuth = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          appUrlListener = await App.addListener('appUrlOpen', async ({ url }) => {
            try {
              await completeOAuthCallback(url, false);
              const { data, error } = await supabase.auth.getSession();
              if (error) throw error;
              if (active) setUser(data.session?.user ?? null);
            } catch (error) {
              if (active) setMessage(error instanceof Error ? error.message : 'Google-Anmeldung fehlgeschlagen.');
            }
          });
        } else {
          const currentUrl = new URL(window.location.href);
          if (currentUrl.searchParams.has('code') || currentUrl.searchParams.has('error') || currentUrl.hash.includes('access_token=')) {
            await completeOAuthCallback(window.location.href, true);
          }
        }

        // getSession returns null when logged out; getUser throws AuthSessionMissingError.
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (active) setUser(data.session?.user ?? null);
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : 'Anmeldung fehlgeschlagen.');
      }
    };
    void initializeAuth();

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener('pookalories:cloud-sync-error', onCloudError);
      if (appUrlListener) void appUrlListener.remove();
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        setUser(data.session ? data.user : null);
        setMessage(data.session
          ? 'Konto erstellt. Deine Kontowerte werden jetzt geladen.'
          : 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in deinem Postfach.');
      } else if (mode === 'reset') {
        const redirectTo = window.location.origin + window.location.pathname;
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (error) throw error;
        setMessage('Wir haben dir einen Link zum Zurücksetzen des Passworts geschickt.');
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setUser(data.user);
        setMessage('Anmeldung erfolgreich. Die Werte deines Cloud-Kontos werden geladen.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Anmeldung fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setBusy(true);
    setMessage('');
    try {
      const redirectTo = Capacitor.isNativePlatform()
        ? 'pookalories://auth/callback'
        : window.location.origin + window.location.pathname;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) throw error;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google-Anmeldung fehlgeschlagen.');
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setMessage('Deine Daten werden vor dem Abmelden synchronisiert …');
    try {
      await syncPookalories();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setUser(null);
      setMessage('Du wurdest abgemeldet. Lokale Kontodaten wurden auf diesem Gerät ausgeblendet.');
    } catch (error) {
      setMessage(error instanceof Error ? 'Abmelden nicht möglich: ' + error.message : 'Abmelden nicht möglich.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="card auth-card">
    <div className="card-header">
      <h2>{variant === 'welcome' ? 'Melde dich an' : 'Dein Pookalories-Konto'}</h2>
      <span>{user ? 'CLOUD AKTIV' : variant === 'welcome' ? 'KONTO & CLOUD' : 'CLOUD-KONTO'}</span>
    </div>
    {user ? <>
      <div className="account-identity">
        <span className="account-avatar">{(user.email?.[0] || 'P').toUpperCase()}</span>
        <div><small>Angemeldet als</small><b>{user.email || 'E-Mail-Konto'}</b></div>
      </div>
      <p className="settings-copy">Dieses Konto ist die Quelle deiner persönlichen Werte. Deine Ziele, Einstellungen und Einträge werden beim Anmelden aus der Cloud geladen und Änderungen automatisch hierhin synchronisiert.</p>
      <button className="secondary-button account-logout" disabled={busy} onClick={() => void logout()}>{busy ? 'Bitte warten …' : 'Abmelden'}</button>
    </> : <>
      <p className="settings-copy">{variant === 'welcome' ? 'Melde dich an oder erstelle ein kostenloses Konto, um deine Einträge sicher zu synchronisieren. Du kannst Pookalories auch ohne Konto ausprobieren.' : 'Melde dich mit deiner E-Mail-Adresse an. Die gespeicherten Werte dieses Kontos ersetzen die lokalen Standardwerte. Änderungen werden anschließend automatisch mit diesem Konto synchronisiert.'}</p>
      <div className="auth-tabs">
        <button className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setMessage(''); }}>Anmelden</button>
        <button className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setMessage(''); }}>Konto erstellen</button>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <label className="number-setting"><span>E-Mail-Adresse</span><input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="name@beispiel.de"/></label>
        {mode !== 'reset' && <label className="number-setting"><span>Passwort</span><input type="password" minLength={8} required autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="Mindestens 8 Zeichen"/></label>}
        <button className="primary-button" disabled={busy}>{busy ? 'Bitte warten …' : mode === 'signup' ? 'Konto erstellen' : mode === 'reset' ? 'Reset-Link senden' : 'Mit E-Mail anmelden'}</button>
      </form>
      <div className="auth-links"><button onClick={() => { setMode(mode === 'reset' ? 'login' : 'reset'); setMessage(''); }}>{mode === 'reset' ? 'Zurück zur Anmeldung' : 'Passwort vergessen?'}</button></div>
      <div className="auth-divider"><span>ODER</span></div>
      <button className="secondary-button google-auth" disabled={busy} onClick={() => void google()}><b>G</b> Mit Google fortfahren</button>
      {variant === 'welcome' && <button type="button" className="guest-continue-button" onClick={onGuestContinue}>Ohne Login fortfahren</button>}
    </>}
    {message && <p className="auth-message" role="status">{message}</p>}
  </section>;
}
