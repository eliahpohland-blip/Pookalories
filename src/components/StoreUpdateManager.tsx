import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from '../lib/supabase';
import appPackage from '../../package.json';

type StoreUpdate = {
  version: string;
  changelog?: string[];
  downloadUrl?: string | null;
  installed_version?: string;
};

const STORE_API = (import.meta.env.VITE_STORE_API_URL || 'https://pookie-store-api-6074.onrender.com').replace(/\/$/, '');
const APP_ID = 'pookalories';

export default function StoreUpdateManager() {
  const [update, setUpdate] = useState<StoreUpdate | null>(null);
  const [busy, setBusy] = useState(false);

  const checkForUpdates = useCallback(async () => {
    if (Capacitor.getPlatform() !== 'android') return;
    try {
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!session?.access_token) return;

      let installedVersion = appPackage.version;
      try {
        const info = await CapacitorApp.getInfo();
        if (info.version) installedVersion = info.version;
      } catch {
        // Keep the package's current stable version as a fallback.
      }

      const headers = { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' };
      const registration = await fetch(`${STORE_API}/api/store/devices/register`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ appId: APP_ID, platform: 'android', installedVersion }),
      });
      if (!registration.ok) return;

      const response = await fetch(`${STORE_API}/api/store/updates`, { headers });
      if (!response.ok) return;
      const payload = await response.json() as { updates?: StoreUpdate[] };
      const latest = payload.updates?.find(item => item.version && item.downloadUrl);
      if (latest && latest.version !== installedVersion) setUpdate(latest);
      else setUpdate(null);
    } catch {
      // The Store is optional until its backend is deployed; never block app startup.
    }
  }, []);

  useEffect(() => {
    void checkForUpdates();
    const { data } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => { void checkForUpdates(); }, 0);
    });
    const onFocus = () => { void checkForUpdates(); };
    window.addEventListener('focus', onFocus);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener('focus', onFocus);
    };
  }, [checkForUpdates]);

  const openDownload = async () => {
    if (!update?.downloadUrl) return;
    setBusy(true);
    try {
      await Browser.open({ url: update.downloadUrl });
    } finally {
      setBusy(false);
    }
  };

  if (!update) return null;

  return (
    <div role="dialog" aria-live="polite" aria-label="Pookalories Update verfügbar" className="store-update-banner">
      <div className="store-update-content">
        <strong>Pookalories {update.version} ist verfügbar</strong>
        <span>{(update.changelog || []).slice(0, 3).join(' · ') || 'Eine neue Version steht bereit.'}</span>
      </div>
      <button type="button" onClick={() => { void openDownload(); }} disabled={busy || !update.downloadUrl}>
        {busy ? 'Öffne …' : 'APK herunterladen'}
      </button>
      <button type="button" className="store-update-dismiss" onClick={() => setUpdate(null)} aria-label="Später erinnern">×</button>
    </div>
  );
}
