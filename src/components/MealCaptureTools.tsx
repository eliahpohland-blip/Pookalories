import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { BarcodeFormat, BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { Camera, Mic, MicOff, ScanBarcode, X } from 'lucide-react';

type ListenerHandle = { remove: () => Promise<void> };
type BarcodeScannerButtonProps = {
  onDetected: (code: string) => void;
  label?: string;
  className?: string;
};

type BrowserSpeechResult = { 0: { transcript: string }; isFinal: boolean };
type BrowserSpeechEvent = { resultIndex: number; results: ArrayLike<BrowserSpeechResult> };
type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const productBarcodeFormats = [
  BarcodeFormat.Ean8,
  BarcodeFormat.Ean13,
  BarcodeFormat.UpcA,
  BarcodeFormat.UpcE,
  BarcodeFormat.Code128,
];

function getProductBarcode(barcodes: Array<{ rawValue?: string; displayValue?: string }>): string | undefined {
  return barcodes
    .map(item => String(item.rawValue || item.displayValue || '').trim())
    .find(value => /^\d{8,14}$/.test(value));
}

export function BarcodeScannerButton({ onDetected, label = 'Barcode scannen', className = 'capture-tool-button' }: BarcodeScannerButtonProps) {
  const [webActive, setWebActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const listenerRef = useRef<ListenerHandle | null>(null);
  const finishedRef = useRef(false);

  async function ensureGoogleScannerModule() {
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (available) return;

    setStatus('Google Barcode-Scanner wird einmalig geladen …');
    await new Promise<void>((resolve, reject) => {
      let listener: ListenerHandle | null = null;
      let timeoutId = 0;
      let settled = false;

      const settle = (cause?: Error) => {
        if (settled) return;
        settled = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        if (listener) void listener.remove().catch(() => undefined);
        if (cause) reject(cause);
        else resolve();
      };

      void (async () => {
        try {
          listener = await BarcodeScanner.addListener('googleBarcodeScannerModuleInstallProgress', event => {
            if (event.state === 4) settle();
            else if (event.state === 3 || event.state === 5) {
              settle(new Error('Google Play konnte das Scanner-Modul nicht installieren. Prüfe deine Internetverbindung und versuche es erneut.'));
            } else {
              setStatus('Scanner-Modul wird geladen … ' + Math.round(event.progress || 0) + '%');
            }
          });
          timeoutId = window.setTimeout(
            () => settle(new Error('Das Scanner-Modul wird nicht rechtzeitig geladen. Bitte prüfe Google Play-Dienste und versuche es erneut.')),
            90000,
          );
          await BarcodeScanner.installGoogleBarcodeScannerModule();
        } catch (cause) {
          settle(cause instanceof Error ? cause : new Error('Das Google-Scanner-Modul konnte nicht geladen werden.'));
        }
      })();
    });
    const check = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!check.available) throw new Error('Das Google-Scanner-Modul ist noch nicht verfügbar. Bitte versuche es erneut.');
  }

  async function stopWebScanner(code?: string) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setWebActive(false);
    const listener = listenerRef.current;
    listenerRef.current = null;
    try { await listener?.remove(); } catch { /* Listener may already be detached. */ }
    try { await BarcodeScanner.stopScan(); } catch { /* Scanner may already have stopped. */ }
    if (code) onDetected(code);
  }

  async function start() {
    if (busy || webActive) return;
    setBusy(true);
    setError('');
    setStatus('');
    finishedRef.current = false;

    try {
      const support = await BarcodeScanner.isSupported();
      if (!support.supported) {
        throw new Error('Auf diesem Gerät wurde keine kompatible Kamera gefunden. Du kannst den Barcode manuell eingeben.');
      }

      if (Capacitor.isNativePlatform()) {
        // Use exactly one native scanner UI. Do not layer the plugin's
        // camera-behind-WebView preview over the Google scanner activity.
        if (Capacitor.getPlatform() === 'android') await ensureGoogleScannerModule();
        const result = await BarcodeScanner.scan({ formats: productBarcodeFormats });
        const code = getProductBarcode(result.barcodes);
        if (code) onDetected(code);
        else setStatus('Kein Produkt-Barcode erkannt. Bitte versuche es erneut.');
        return;
      }

      // Browser UI is mounted first; the effect below starts one camera stream
      // only after its video element exists in the DOM.
      setWebActive(true);
    } catch (cause) {
      const listener = listenerRef.current;
      listenerRef.current = null;
      try { await listener?.remove(); } catch { /* ignore cleanup errors */ }
      try { await BarcodeScanner.stopScan(); } catch { /* ignore cleanup errors */ }
      setWebActive(false);
      setError(cause instanceof Error ? cause.message : 'Der Barcode-Scanner konnte nicht gestartet werden.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const handleQuickAction = (event: Event) => {
      if ((event as CustomEvent<string>).detail === 'barcode') void start();
    };
    window.addEventListener('pookalories:quick-action', handleQuickAction);
    return () => window.removeEventListener('pookalories:quick-action', handleQuickAction);
  }, []);

  useEffect(() => {
    if (!webActive || Capacitor.isNativePlatform()) return;
    let cancelled = false;

    const startBrowserScanner = async () => {
      try {
        await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) throw new Error('Die Kamera-Vorschau konnte nicht vorbereitet werden. Bitte versuche es erneut.');

        let permission = await BarcodeScanner.checkPermissions();
        if (permission.camera !== 'granted') permission = await BarcodeScanner.requestPermissions();
        if (permission.camera !== 'granted') {
          throw new Error('Der Kamerazugriff wurde nicht freigegeben. Bitte erlaube den Kamerazugriff in deinem Browser.');
        }
        if (cancelled) return;

        listenerRef.current = await BarcodeScanner.addListener('barcodesScanned', event => {
          const code = getProductBarcode(event.barcodes);
          if (code) void stopWebScanner(code);
        });
        if (cancelled) {
          const listener = listenerRef.current;
          listenerRef.current = null;
          await listener?.remove();
          return;
        }
        await BarcodeScanner.startScan({ videoElement: video, formats: productBarcodeFormats });
      } catch (cause) {
        if (cancelled) return;
        const listener = listenerRef.current;
        listenerRef.current = null;
        try { await listener?.remove(); } catch { /* ignore cleanup errors */ }
        try { await BarcodeScanner.stopScan(); } catch { /* ignore cleanup errors */ }
        setWebActive(false);
        setError(cause instanceof Error ? cause.message : 'Der Barcode-Scanner konnte nicht gestartet werden.');
      }
    };

    void startBrowserScanner();
    return () => {
      cancelled = true;
      const listener = listenerRef.current;
      listenerRef.current = null;
      if (listener) void listener.remove().catch(() => undefined);
      void BarcodeScanner.stopScan().catch(() => undefined);
    };
  }, [webActive]);

  useEffect(() => () => {
    finishedRef.current = true;
    const listener = listenerRef.current;
    listenerRef.current = null;
    if (listener) void listener.remove().catch(() => undefined);
    if (!Capacitor.isNativePlatform()) void BarcodeScanner.stopScan().catch(() => undefined);
  }, []);

  return <>
    <button type="button" className={className} onClick={() => void (webActive ? stopWebScanner() : start())} disabled={busy}>
      <ScanBarcode size={16}/> {busy ? 'Kamera startet …' : webActive ? 'Scanner schließen' : label}
    </button>
    {status && <small className="capture-tool-note" role="status">{status}</small>}
    {error && <small className="capture-tool-error" role="status">{error}</small>}
    {webActive && <div className="barcode-scanner-modal" role="dialog" aria-modal="true" aria-label="Barcode scannen">
      <video ref={videoRef} className="barcode-scanner-video" autoPlay muted playsInline aria-label="Live-Kamerabild"/>
      <div className="barcode-scanner-shade"/>
      <div className="barcode-scanner-panel">
        <div className="barcode-scanner-header"><b>Barcode scannen</b><span>Richte den Barcode in der Mitte aus.</span></div>
        <div className="barcode-scanner-frame"><i/><i/><i/><i/></div>
        <button type="button" onClick={() => void stopWebScanner()}><X size={17}/> Scanner schließen</button>
      </div>
    </div>}
  </>;
}

export default function MealCaptureTools({ currentText, onDictatedText, onPhotoSelected, onBarcodeDetected }: {
  currentText: string;
  onDictatedText: (text: string) => void;
  onPhotoSelected: (file: File) => void;
  onBarcodeDetected: (code: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const [speechNote, setSpeechNote] = useState('');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const webRecognition = useRef<BrowserSpeechRecognition | null>(null);
  const nativeListeners = useRef<ListenerHandle[]>([]);
  const nativeMode = useRef(false);
  const baseText = useRef('');
  const finalTranscript = useRef('');

  function updateDictation(interim = '') {
    const value = [baseText.current, finalTranscript.current, interim]
      .map(item => item.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (value) onDictatedText(value);
  }

  async function stopDictation() {
    try {
      if (nativeMode.current) await SpeechRecognition.stop();
      webRecognition.current?.stop();
    } catch { /* The recognizer may already have stopped. */ }
    webRecognition.current = null;
    nativeMode.current = false;
    const listeners = nativeListeners.current.splice(0);
    await Promise.all(listeners.map(listener => listener.remove().catch(() => undefined)));
    setListening(false);
  }

  async function startDictation() {
    setSpeechError('');
    setSpeechNote('');
    baseText.current = currentText.trim();
    finalTranscript.current = '';
    try {
      if (Capacitor.isNativePlatform()) {
        const availability = await SpeechRecognition.available();
        if (!availability.available) throw new Error('Auf diesem Gerät ist keine Spracherkennung verfügbar.');
        let permission = await SpeechRecognition.checkPermissions();
        if (permission.speechRecognition !== 'granted') permission = await SpeechRecognition.requestPermissions();
        if (permission.speechRecognition !== 'granted') throw new Error('Die Mikrofon-/Spracherkennungsberechtigung wurde nicht erteilt.');

        nativeListeners.current.push(await SpeechRecognition.addListener('partialResults', event => {
          const spoken = event.matches?.[0]?.trim() ?? '';
          if (spoken) updateDictation(spoken);
        }));
        nativeListeners.current.push(await SpeechRecognition.addListener('listeningState', event => {
          if (event.status === 'stopped') setListening(false);
        }));
        nativeMode.current = true;
        await SpeechRecognition.start({ language: 'de-DE', maxResults: 1, partialResults: true, popup: false });
        setListening(true);
        setSpeechNote('Sprich jetzt. Tippe auf „Stopp“, um das Diktat zu beenden.');
        return;
      }

      const speechWindow = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognition;
        webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
      };
      const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
      if (!Recognition) throw new Error('Dieser Browser unterstützt kein Diktat. Nutze die Tastatur oder die Pookalories-App.');
      const recognition = new Recognition();
      recognition.lang = 'de-DE';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = event => {
        let interim = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result[0]?.transcript?.trim() ?? '';
          if (result.isFinal && transcript) {
            finalTranscript.current = [finalTranscript.current, transcript].filter(Boolean).join(' ').trim();
          } else if (transcript) {
            interim = [interim, transcript].filter(Boolean).join(' ').trim();
          }
        }
        updateDictation(interim);
      };
      recognition.onerror = event => {
        setSpeechError('Spracherkennung: ' + (event.error || 'unbekannter Fehler'));
        setListening(false);
      };
      recognition.onend = () => setListening(false);
      webRecognition.current = recognition;
      recognition.start();
      setListening(true);
      setSpeechNote('Sprich jetzt. Tippe auf „Stopp“, um das Diktat zu beenden.');
    } catch (cause) {
      setSpeechError(cause instanceof Error ? cause.message : 'Das Diktat konnte nicht gestartet werden.');
      await stopDictation();
    }
  }

  useEffect(() => {
    const handleQuickAction = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      if (action === 'photo') fileInput.current?.click();
      if (action === 'voice') void (listening ? stopDictation() : startDictation());
    };
    window.addEventListener('pookalories:quick-action', handleQuickAction);
    return () => window.removeEventListener('pookalories:quick-action', handleQuickAction);
  }, [listening, currentText]);

  useEffect(() => () => {
    try { webRecognition.current?.stop(); } catch { /* ignore */ }
    if (nativeMode.current) void SpeechRecognition.stop().catch(() => undefined);
    const listeners = nativeListeners.current.splice(0);
    void Promise.all(listeners.map(listener => listener.remove().catch(() => undefined)));
  }, []);

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onPhotoSelected(file);
    event.target.value = '';
  }

  return <div className="meal-capture-tools">
    <label className="capture-tool-button photo-capture-button">
      <Camera size={16}/> Foto analysieren
      <input ref={fileInput} type="file" accept="image/*" capture="environment" onChange={handlePhotoChange}/>
    </label>
    <button type="button" className={'capture-tool-button ' + (listening ? 'is-listening' : '')} onClick={() => void (listening ? stopDictation() : startDictation())}>
      {listening ? <MicOff size={16}/> : <Mic size={16}/>} {listening ? 'Diktat stoppen' : 'Diktieren'}
    </button>
    <BarcodeScannerButton onDetected={onBarcodeDetected}/>
    {speechError && <small className="capture-tool-error" role="status">{speechError}</small>}
    {speechNote && <small className="capture-tool-note" role="status">{speechNote}</small>}
    <small className="capture-tool-note">Die Browser-Spracherkennung kann je nach Browser online verarbeitet werden. Pookalories speichert keine Audiodatei.</small>
  </div>;
}
