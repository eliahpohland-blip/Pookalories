import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { ArrowDownToLine, CheckCircle2, Download, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-react';

const UPDATE_MANIFEST_URL = 'https://pookalories.github.io/Pookalories/ota/latest.json';

type WebRelease = {
  version: string;
  url: string;
  notes?: string;
  mandatory?: boolean;
};

type AndroidRelease = {
  version: string;
  minVersion?: string;
  apkUrl?: string;
  notes?: string;
  mandatory?: boolean;
};

type UpdateManifest = {
  schemaVersion: number;
  generatedAt?: string;
  web?: WebRelease;
  android?: AndroidRelease;
};

type ScreenState = 'checking' | 'idle' | 'available' | 'downloading' | 'ready' | 'error' | 'native';

function compareVersions(left: string, right: string): number {
  const parse = (value: string) => value.split(/[.+-]/).slice(0, 3).map(part => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    if ((a[index] || 0) > (b[index] || 0)) return 1;
    if ((a[index] || 0) < (b[index] || 0)) return -1;
  }
  return 0;
}

export default function LiveUpdateManager() {
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [state, setState] = useState<ScreenState>('checking');
  const [appVersion, setAppVersion] = useState('0.0.0');
  const [currentWebVersion, setCurrentWebVersion] = useState('');
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorDetails, setErrorDetails] = useState('');
  const listenerRef = useRef<{ remove: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      setState('idle');
      return;
    }
    let active = true;

    const checkForUpdates = async () => {
      try {
        const [appInfo, bundleInfo, response] = await Promise.all([
          App.getInfo(),
          CapacitorUpdater.current(),
          fetch(UPDATE_MANIFEST_URL, { cache: 'no-store', headers: { Accept: 'application/json' } }),
        ]);
        if (!active) return;
        setAppVersion(appInfo.version || '0.0.0');
        setCurrentWebVersion(bundleInfo.bundle.version || 'built-in');
        if (!response.ok) throw new Error('Der Update-Server antwortet gerade nicht.');
        const data = await response.json() as UpdateManifest;
        if (data.schemaVersion !== 1) throw new Error('Das Update-Manifest hat ein unbekanntes Format.');
        setManifest(data);

        const native = data.android;
        const nativeIsNewer = Boolean(
          native?.version &&
          native.apkUrl &&
          compareVersions(native.version, appInfo.version || '0.0.0') > 0
        );
        const nativeIsRequired = Boolean(
          native?.minVersion &&
          compareVersions(appInfo.version || '0.0.0', native.minVersion) < 0
        );
        if (nativeIsNewer) {
          setState('native');
          return;
        }

        const web = data.web;
        if (web?.version && web.url && web.version !== (bundleInfo.bundle.version || '')) {
          setState('available');
          return;
        }
        if (nativeIsRequired && native?.apkUrl) {
          setErrorMessage('Diese App-Version wird nicht mehr unterstützt. Bitte aktualisiere Pookalories.');
          setState('native');
          return;
        }
        setState('idle');
      } catch (error) {
        if (!active) return;
        // Update checks are best effort. A temporary outage must never block
        // access to the user's diary or the normal app startup.
        console.warn('Pookalories update check skipped:', error);
        setState('idle');
      }
    };

    void checkForUpdates();
    return () => {
      active = false;
      const listener = listenerRef.current;
      listenerRef.current = null;
      if (listener) void listener.remove().catch(() => undefined);
    };
  }, []);

  const webRelease = manifest?.web;
  const nativeRelease = manifest?.android;
  const isMandatory = (state === 'native' && Boolean(nativeRelease?.mandatory || (nativeRelease?.minVersion && compareVersions(appVersion, nativeRelease.minVersion) < 0))) || (['available', 'downloading', 'error'].includes(state) && Boolean(webRelease?.mandatory));

  async function installWebUpdate() {
    if (!webRelease?.url || !webRelease.version || state === 'downloading') return;
    setErrorMessage('');
    setErrorDetails('');
    setProgress(0);
    setState('downloading');
    try {
      listenerRef.current = await CapacitorUpdater.addListener('download', event => {
        setProgress(Math.max(0, Math.min(100, Math.round(Number(event.percent) || 0))));
      });
      const bundle = await CapacitorUpdater.download({
        url: webRelease.url,
        version: webRelease.version,
      });
      await CapacitorUpdater.set({ id: bundle.id });
      setProgress(100);
      setState('ready');
      await listenerRef.current?.remove().catch(() => undefined);
      listenerRef.current = null;
    } catch (error) {
      await listenerRef.current?.remove().catch(() => undefined);
      listenerRef.current = null;
      const errorText = error instanceof Error ? error.message : String(error ?? 'Unbekannter Fehler');
      const details = {
        appVersion,
        currentWebVersion,
        targetVersion: webRelease.version,
        downloadUrl: webRelease.url,
        platform: Capacitor.getPlatform(),
        pluginVersion: await CapacitorUpdater.getPluginVersion().catch(() => 'unavailable'),
        error: errorText,
        errorProperties: error && typeof error === 'object'
          ? Object.getOwnPropertyNames(error).reduce((result, key) => {
              result[key] = String(error[key]);
              return result;
            }, {})
          : {},
      };
      console.error('Pookalories OTA diagnostic:', details);
      setErrorMessage(errorText);
      setErrorDetails(JSON.stringify(details, null, 2));
      setState('error');
    }
  }

  async function openAndroidUpdate() {
    if (!nativeRelease?.apkUrl) return;
    try {
      await Browser.open({ url: nativeRelease.apkUrl });
    } catch {
      window.open(nativeRelease.apkUrl, '_blank', 'noopener,noreferrer');
    }
  }

  if (!Capacitor.isNativePlatform() || state === 'checking' || state === 'idle') return null;
  if (state === 'ready') {
    return <div className="pookalories-update-backdrop">
      <section className="pookalories-update-dialog" role="status">
        <div className="pookalories-update-icon success"><CheckCircle2 size={29}/></div>
        <span className="pookalories-update-kicker">POOKALORIES UPDATE</span>
        <h2>Update wird gestartet</h2>
        <p>Die neue Version ist installiert. Pookalories startet gleich mit den aktuellen Änderungen.</p>
      </section>
    </div>;
  }

  return <div className="pookalories-update-backdrop">
    <section className="pookalories-update-dialog" role="dialog" aria-modal="true" aria-labelledby="pookalories-update-title">
      <div className="pookalories-update-topline">
        <div className="pookalories-update-brand"><span className="pookalories-update-brand-mark">p.</span><span>Pookalories</span></div>
        {!isMandatory && <button className="pookalories-update-close" type="button" onClick={() => setState('idle')} aria-label="Schließen"><X size={18}/></button>}
      </div>
      <div className="pookalories-update-icon">
        {state === 'native' ? <Smartphone size={30}/> : state === 'error' ? <RefreshCw size={28}/> : <ArrowDownToLine size={30}/>}
      </div>
      <span className="pookalories-update-kicker">{state === 'native' ? 'ANDROID-UPDATE' : 'LIVE UPDATE'}</span>
      <h2 id="pookalories-update-title">
        {state === 'native' ? 'Ein App-Update ist verfügbar' : state === 'error' ? 'Update fehlgeschlagen' : 'Pookalories erhält ein Update'}
      </h2>
      <p>
        {state === 'native'
          ? 'Eine neue Android-Version steht bereit. Der Android-Installer übernimmt die Aktualisierung deiner bestehenden App.'
          : state === 'error'
            ? errorMessage
            : 'Neue Verbesserungen und Funktionen werden direkt in deine App geladen. Du musst keine neue APK installieren.'}
      </p>
      <div className="pookalories-update-version">
        <div><span>Installierte Version</span><b>{state === 'native' ? appVersion : currentWebVersion || appVersion}</b></div>
        <div><span>Neue Version</span><b>{state === 'native' ? nativeRelease?.version : webRelease?.version}</b></div>
      </div>
      {(state === 'native' ? nativeRelease?.notes : webRelease?.notes) && <div className="pookalories-update-notes">
        <b>Was ist neu?</b>
        <p>{state === 'native' ? nativeRelease?.notes : webRelease?.notes}</p>
      </div>}
      {state === 'downloading' && <div className="pookalories-update-progress">
        <div><i style={{ width: progress + '%' }}/></div><span>{progress > 0 ? progress + '%' : 'Download wird vorbereitet …'}</span>
      </div>}
      {state === 'native' ? <button className="pookalories-update-primary" type="button" onClick={() => void openAndroidUpdate()} disabled={!nativeRelease?.apkUrl}>
        <Download size={17}/> Android-Update herunterladen
      </button> : <button className="pookalories-update-primary" type="button" onClick={() => void installWebUpdate()} disabled={state === 'downloading'}>
        {state === 'downloading' ? <><RefreshCw className="update-spin" size={17}/> Wird heruntergeladen …</> : <><Download size={17}/> Jetzt aktualisieren</>}
      </button>}
      {state === 'error' && <>
        <button className="pookalories-update-secondary" type="button" onClick={() => setState('available')}>Erneut versuchen</button>
        <details className="pookalories-update-diagnostics">
          <summary>Technische Fehlerdetails anzeigen</summary>
          <pre>{errorDetails}</pre>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(errorDetails)}>Fehlerdetails kopieren</button>
        </details>
      </>}
      {state !== 'native' && state !== 'error' && <div className="pookalories-update-safe"><ShieldCheck size={14}/> Deine getrackten Daten und dein Konto bleiben erhalten.</div>}
      {state === 'native' && <small className="pookalories-update-installer-note">Nach dem Download bitte im Android-Installationsfenster auf „Aktualisieren“ tippen.</small>}
    </section>
  </div>;
}
