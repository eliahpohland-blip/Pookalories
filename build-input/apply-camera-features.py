from pathlib import Path
import json
import sys

root = Path(sys.argv[1])
app_path = root / "src/App.tsx"
server_path = root / "server/index.js"
styles_path = root / "src/styles.css"
package_path = root / "package.json"

def replace_once(text: str, old: str, new: str, label: str) -> str:
    count = text.count(old)
    if count != 1:
        raise SystemExit(f"{label}: expected exactly one matching source block, found {count}")
    return text.replace(old, new, 1)

# Version and dependencies.
package = json.loads(package_path.read_text())
package["version"] = "0.10.8"
deps = package.setdefault("dependencies", {})
deps["three"] = "^0.170.0"
deps["@capacitor-community/speech-recognition"] = "^7.0.1"
deps["@capacitor-mlkit/barcode-scanning"] = "^7.1.0"
deps["barcode-detector"] = "^3.2.5"
deps["@capgo/capacitor-updater"] = "7.53.0"
dev_deps = package.setdefault("devDependencies", {})
dev_deps["@types/three"] = "^0.170.0"
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")
if package["version"] != "0.10.8" or deps["@capgo/capacitor-updater"] != "7.53.0":
    raise SystemExit("Android build version guard failed")

# Reusable capture controls: photo picker, speech recognition and live barcode scanner.
component = r'''import { useEffect, useRef, useState, type ChangeEvent } from 'react';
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
      <input type="file" accept="image/*" capture="environment" onChange={handlePhotoChange}/>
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
'''
(root / "src/components/MealCaptureTools.tsx").write_text(component)

photo_helper = r'''export type PreparedMealPhoto = {
  mimeType: 'image/jpeg';
  data: string;
  preview: string;
};

export async function prepareMealPhoto(file: File): Promise<PreparedMealPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Bitte wähle eine Bilddatei aus.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Das Foto ist zu groß. Bitte wähle ein Bild unter 15 MB.');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Das Foto konnte nicht gelesen werden. Bitte nutze JPG, PNG oder WebP.'));
      image.src = objectUrl;
    });

    const renderPhoto = async (maxEdge: number, quality: number): Promise<Blob> => {
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Das Foto konnte nicht vorbereitet werden.');
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('Das Foto konnte nicht komprimiert werden.');
      return blob;
    };

    let blob = await renderPhoto(1500, 0.8);
    if (blob.size > 2.5 * 1024 * 1024) blob = await renderPhoto(1200, 0.68);
    if (blob.size > 2.5 * 1024 * 1024) throw new Error('Das Foto ist auch nach der Komprimierung zu groß. Bitte wähle ein kleineres Bild.');

    const preview = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Das Foto konnte nicht vorbereitet werden.'));
      reader.onerror = () => reject(new Error('Das Foto konnte nicht vorbereitet werden.'));
      reader.readAsDataURL(blob);
    });
    const data = preview.split(',')[1];
    if (!data) throw new Error('Das Foto konnte nicht vorbereitet werden.');
    return { mimeType: 'image/jpeg', data, preview };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
'''
(root / "src/lib/mealPhoto.ts").write_text(photo_helper)

# Wire capture controls into the diary and foods search.
app = app_path.read_text()
app = replace_once(app, "import { App as CapacitorApp } from '@capacitor/app';\n", "import { App as CapacitorApp } from '@capacitor/app';\nimport { Users } from 'lucide-react';\nimport MealCaptureTools, { BarcodeScannerButton } from './components/MealCaptureTools';\nimport CommunityHub from './components/CommunityHub';\nimport FriendsHub from './components/FriendsHub';\nimport { markCommunityAction } from './lib/communityState';\nimport { prepareMealPhoto } from './lib/mealPhoto';\nimport 'barcode-detector/polyfill';\n", "App imports")

app = replace_once(app, "  const [mealSuggestionLookups, setMealSuggestionLookups] = useState<Record<string, MealSuggestionLookup>>({});\n", "  const [mealSuggestionLookups, setMealSuggestionLookups] = useState<Record<string, MealSuggestionLookup>>({});\n  const [mealPhotoPreview, setMealPhotoPreview] = useState('');\n", "photo state")

old_barcode = """  async function runBarcodeSearch() {
    if (!/^\\d{8,14}$/.test(barcode.trim())) { setSearchError('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben.'); return; }
    setSearching(true); setSearchError('');
    try { const product = await findOpenFoodFactsBarcode(barcode.trim()); setSelectedFood(product); setGrams('100'); }
    catch (e) { setSearchError(e instanceof Error ? e.message : 'Barcode nicht gefunden.'); }
    finally { setSearching(false); }
  }
"""
new_barcode = """  async function runBarcodeSearch(value = barcode) {
    const lookup = value.trim();
    setBarcode(lookup);
    if (!/^\\d{8,14}$/.test(lookup)) { setSearchError('Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben.'); return; }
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
"""
app = replace_once(app, old_barcode, new_barcode, "barcode search handler")

photo_handler = """  async function analyzeMealPhoto(file: File) {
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
"""
app = replace_once(app, "  async function searchUnknownMealTerm(term: string) {\n", photo_handler + "  async function searchUnknownMealTerm(term: string) {\n", "photo analysis handler")

# Convert Gemini's structured photo response into the same editable estimate model as text tracking.
estimate_helper = """function createPhotoMealEstimate(data: AiMealEstimateResult): MealEstimate {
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

"""
app = replace_once(
    app,
    "function App() {\n",
    estimate_helper + """function App() {
  // Wake the free Render instance while the user is entering the app.
  // This avoids making the first diary lookup pay the cold-start delay.
  useEffect(() => {
    void fetch(apiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(90_000),
    }).catch(() => undefined);
  }, []);
""",
    "photo estimate helper and Render warm-up",
)

# Save photo-based meals with a useful description even if the user did not type one.
app = replace_once(app, """    const entry: DiaryEntry = {
      id: uid(), date: selectedDate, meal, foodName: mealDescription.trim(), foodSource: 'custom',
""", """    const description = mealDescription.trim() || ('Fotoanalyse: ' + mealEstimate.components.map(component => component.foodName).join(', '));
    const entry: DiaryEntry = {
      id: uid(), date: selectedDate, meal, foodName: description, foodSource: 'custom',
""", "photo meal description")
app = replace_once(app, "createdAt: new Date().toISOString(), entryType: 'estimated-meal', inputDescription: mealDescription.trim(),", "createdAt: new Date().toISOString(), entryType: 'estimated-meal', inputDescription: description,", "photo meal input description")
app = replace_once(app, "setMealDescription(''); setMealEstimate(null);", "setMealDescription(''); setMealEstimate(null); setMealPhotoPreview('');", "clear photo after saving")

# Extend DiaryPage props and mount the new controls.
app = replace_once(app,
"""suggestions={mealSuggestionLookups} onSearchUnknown={searchUnknownMealTerm} onUseSuggestion={useUnknownMealSuggestion}/>""",
"""suggestions={mealSuggestionLookups} onSearchUnknown={searchUnknownMealTerm} onUseSuggestion={useUnknownMealSuggestion} photoPreview={mealPhotoPreview} onPhotoSelected={analyzeMealPhoto} onClearPhoto={() => setMealPhotoPreview('')} onBarcodeDetected={handleBarcodeDetected}/>""",
"DiaryPage props")
app = replace_once(app,
"""  suggestions: Record<string, MealSuggestionLookup>; onSearchUnknown: (term: string) => void; onUseSuggestion: (term: string, food: FoodProduct) => void;
}) {""",
"""  suggestions: Record<string, MealSuggestionLookup>; onSearchUnknown: (term: string) => void; onUseSuggestion: (term: string, food: FoodProduct) => void;
  photoPreview: string; onPhotoSelected: (file: File) => void; onClearPhoto: () => void; onBarcodeDetected: (code: string) => void;
}) {""",
"DiaryPage prop types")
app = replace_once(app,
"""function DiaryPage({ selectedDate, recentEntryId, entries, totals, onDelete, onAdd, mealDescription, setMealDescription, meal, setMeal, estimate, onAnalyze, analyzing, aiMessage, onUpdateComponent, onSaveEstimatedMeal, suggestions, onSearchUnknown, onUseSuggestion }: {""",
"""function DiaryPage({ selectedDate, recentEntryId, entries, totals, onDelete, onAdd, mealDescription, setMealDescription, meal, setMeal, estimate, onAnalyze, analyzing, aiMessage, onUpdateComponent, onSaveEstimatedMeal, suggestions, onSearchUnknown, onUseSuggestion, photoPreview, onPhotoSelected, onClearPhoto, onBarcodeDetected }: {""",
"DiaryPage destructuring")
app = replace_once(app,
"""      <p className="estimator-intro">Schreib in ganzen Sätzen auf, was du gegessen hast. Pookalories zeigt die lokale Erkennung sofort an und kann unbekannte Zutaten mit Gemini im Hintergrund prüfen.</p>
      <textarea className="meal-description-input" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder="z. B. Skyr mit Banane und dazu 2x Babybell" aria-label="Mahlzeit beschreiben"/>""",
"""      <p className="estimator-intro">Beschreibe dein Essen, diktiere es oder fotografiere deinen Teller. Pookie erstellt einen editierbaren Vorschlag für Lebensmittel und Portionsgrößen.</p>
      <MealCaptureTools currentText={mealDescription} onDictatedText={setMealDescription} onPhotoSelected={onPhotoSelected} onBarcodeDetected={onBarcodeDetected}/>
      {photoPreview && <div className="meal-photo-preview"><img src={photoPreview} alt="Ausgewähltes Mahlzeitenfoto"/><div><b>Foto für die Mahlzeitenanalyse</b><span>Das Bild wird nur für die KI-Auswertung verwendet und nicht im Tagebuch gespeichert.</span><button type="button" className="text-action" onClick={onClearPhoto}>Foto entfernen</button></div></div>}
      <textarea className="meal-description-input" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder="z. B. Skyr mit Banane und dazu 2x Babybell" aria-label="Mahlzeit beschreiben"/>""",
"Diary capture UI")
app = replace_once(app, "{analyzing ? 'Prüfe unbekannte Zutaten …' : 'Schnell analysieren'}", "{analyzing ? 'Pookie analysiert …' : 'Schnell analysieren'}", "generic AI loading label")

# Add a second scanner entry point in food search and use the exact scanned EAN.
app = replace_once(app,
"""barcode={barcode} setBarcode={setBarcode} onSearch={runFoodSearch} onBarcode={runBarcodeSearch} onSelect={food => { setSelectedFood(food); setGrams('100'); }}""",
"""barcode={barcode} setBarcode={setBarcode} onSearch={runFoodSearch} onBarcode={runBarcodeSearch} onScanBarcode={handleBarcodeDetected} onSelect={food => { setSelectedFood(food); setGrams('100'); }}""",
"FoodsPage call")
app = replace_once(app,
"""barcode: string; setBarcode: (s: string) => void; onSearch: () => void; onBarcode: () => void; onSelect: (f: FoodProduct) => void;""",
"""barcode: string; setBarcode: (s: string) => void; onSearch: () => void; onBarcode: () => void; onScanBarcode: (code: string) => void; onSelect: (f: FoodProduct) => void;""",
"FoodsPage prop type")
app = replace_once(app,
"""function FoodsPage({ searchText, setSearchText, foods, savedFoods, searching, error, barcode, setBarcode, onSearch, onBarcode, onSelect, onToggleFavorite, onCreateCustomFood, onDeleteCustomFood }: {""",
"""function FoodsPage({ searchText, setSearchText, foods, savedFoods, searching, error, barcode, setBarcode, onSearch, onBarcode, onScanBarcode, onSelect, onToggleFavorite, onCreateCustomFood, onDeleteCustomFood }: {""",
"FoodsPage destructuring")
app = replace_once(app,
"""<button className="secondary-button" onClick={onBarcode} disabled={searching}>Barcode suchen</button></div>""",
"""<button className="secondary-button" onClick={onBarcode} disabled={searching}>Barcode suchen</button><BarcodeScannerButton onDetected={onScanBarcode} label="Kamera scannen" className="secondary-button"/></div>""",
"FoodsPage live scanner button")


# Every launch checks for a signed-in account; guest access lasts only for the current app session.
app = replace_once(app, "  const [ready, setReady] = useState(false);\n", "  const [ready, setReady] = useState(false);\n  const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated'>('checking');\n", "entry mode state")
app = replace_once(app, "      await Promise.all([refreshDaily(today()), refreshSavedFoods(), refreshHistory()]); setReady(true);", """      await Promise.all([refreshDaily(today()), refreshSavedFoods(), refreshHistory()]);
      const { data: authData, error: authError } = await supabase.auth.getSession();
      if (authError) throw authError;
      setEntryMode(authData.session?.user ? 'authenticated' : 'welcome');
      setReady(true);""", "entry mode initialization")
app = replace_once(app, """    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        window.setTimeout(() => { void restorePookaloriesAccount().catch(reportCloudError); }, 0);
      }
      if (event === 'SIGNED_OUT') {
        window.setTimeout(() => { void clearLocalPookaloriesAccount().catch(reportCloudError); }, 0);
      }
    });""", """    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode('authenticated');
        window.setTimeout(() => { void restorePookaloriesAccount().catch(reportCloudError); }, 0);
      }
      if (event === 'SIGNED_OUT') {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode('welcome');
        window.setTimeout(() => { void clearLocalPookaloriesAccount().catch(reportCloudError); }, 0);
      }
    });""", "entry mode auth listener")
app = replace_once(app, """  if (!ready || !profile) return <div className="loading-screen"><Pookie size={72}/><strong>Pookalories wird vorbereitet …</strong></div>;

  return <div className="app-shell">""", """  if (!ready || !profile || entryMode === 'checking') return <div className="loading-screen"><Pookie size={72}/><strong>Pookalories wird vorbereitet …</strong></div>;
  if (entryMode === 'welcome') return <div className="entry-screen">
    <div className="entry-brand"><div className="brand-mark">p.</div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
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

  return <div className="app-shell">""", "entry screen render")



# Add vegan recipe metadata, daily meal rotation and community navigation.
app = replace_once(app, "type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'training' | 'ai' | 'settings' | 'calculator';", "type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'training' | 'ai' | 'settings' | 'calculator' | 'mascot' | 'friends';", "Page type")
app = replace_once(app, "type RecipeIdea = { meal: MealType; title: string; description: string; prepMinutes: number; kcal: number; proteinG: number; carbsG: number; fatG: number; ingredients: string[]; steps: string[]; flexibleTip: string };", "type RecipeIdea = { meal: MealType; title: string; description: string; prepMinutes: number; kcal: number; proteinG: number; carbsG: number; fatG: number; ingredients: string[]; steps: string[]; flexibleTip: string; isVegan?: boolean; featuredVegan?: boolean };", "recipe type")
app = replace_once(app, "const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Activity', training: 'Trainingsplan', ai: 'Pookie AI', settings: 'Einstellungen', calculator: 'Kalorienbedarf' };", "const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Activity', training: 'Trainingsplan', ai: 'Pookie AI', settings: 'Einstellungen', calculator: 'Kalorienbedarf', mascot: 'Pookie & Aufgaben', friends: 'Freunde' };", "page title map")
app = replace_once(app, "  const [expandedRecipes, setExpandedRecipes] = useState<string[]>([]);", "  const [expandedRecipes, setExpandedRecipes] = useState<string[]>([]);\n  const [veganOnly, setVeganOnly] = useState(() => { try { return localStorage.getItem('pookalories.vegan-only') === 'true'; } catch { return false; } });\n  const [clockNow, setClockNow] = useState(() => new Date());", "recipe settings state")
app = replace_once(app, "  const visibleRecipeIdeas = recipeIdeas.length ? recipeIdeas : fallbackRecipes;", "  const visibleRecipeIdeas = recipeIdeas.length ? recipeIdeas : (veganOnly ? fallbackVeganRecipes : fallbackRecipes);\n  const rotation = getRecipeRotation(clockNow);\n  const veganFeature = getDailyVeganFeature(rotation.meal, today());\n  const activeRecipeIdeas = visibleRecipeIdeas.filter(item => item.meal === rotation.meal && (!veganOnly || item.isVegan));\n  const recipesForPage = [...activeRecipeIdeas.filter(item => item.title !== veganFeature.title), veganFeature];", "active rotation recipes")
app = replace_once(app, "  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);", "  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);\n  useEffect(() => { const timer = window.setInterval(() => setClockNow(new Date()), 1000); return () => window.clearInterval(timer); }, []);", "rotation clock timer")
old_cache = "const cacheKey = " + chr(96) + "pookalories-recipe-ideas-" + "$" + "{today()}" + chr(96) + ";"
app = replace_once(app, old_cache, "const cacheKey = 'pookalories-recipe-ideas-' + today() + '-' + (veganOnly ? 'vegan' : 'all');", "recipe cache key")
app = replace_once(app, "setRecipeIdeas(fallbackRecipes);", "setRecipeIdeas(veganOnly ? fallbackVeganRecipes : fallbackRecipes);", "vegan no-key fallback")
app = replace_once(app, "          preferences: savedFoods.filter(food => food.isFavorite).slice(0, 8).map(food => food.name),", "          preferences: savedFoods.filter(food => food.isFavorite).slice(0, 8).map(food => food.name),\n          veganOnly,", "recipe request vegan flag")
app = replace_once(app, "const valid = Array.isArray(data.recipes) ? data.recipes.filter(item => validMeals.has(item.meal) && item.title && Array.isArray(item.ingredients) && Array.isArray(item.steps)).slice(0, 4) : [];", "const valid = Array.isArray(data.recipes) ? data.recipes.filter(item => validMeals.has(item.meal) && item.title && Array.isArray(item.ingredients) && Array.isArray(item.steps) && typeof item.isVegan === 'boolean' && (!veganOnly || item.isVegan)).slice(0, 4) : [];", "recipe validation vegan")

# Add welcome-screen support to the existing Supabase authentication panel.
app_path.write_text(app)

app = replace_once(app, """const navItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: House }, { id: 'diary', label: 'Tagebuch', icon: BookOpen },
    { id: 'recipes', label: 'Rezeptideen', icon: ChefHat }, { id: 'foods', label: 'Lebensmittel', icon: Search }, { id: 'training', label: 'Training', icon: Dumbbell }, { id: 'progress', label: 'Activity', icon: Activity },
  ];""", """const navItems: { id: Page; label: string; icon: typeof House }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: House }, { id: 'diary', label: 'Tagebuch', icon: BookOpen },
    { id: 'recipes', label: 'Rezeptideen', icon: ChefHat }, { id: 'mascot', label: 'Pookie & Shop', icon: Heart },
    { id: 'friends', label: 'Freunde', icon: Users }, { id: 'foods', label: 'Lebensmittel', icon: Search },
    { id: 'training', label: 'Training', icon: Dumbbell }, { id: 'progress', label: 'Activity', icon: Activity },
  ];""", "community navigation")

vegan_catalog = r'''const fallbackVeganRecipes: RecipeIdea[] = [
  { meal: 'Frühstück', title: 'Apfel-Zimt-Porridge', description: 'Warmes Hafer-Porridge mit Apfel und Zimt – mit Wasser oder Pflanzendrink.', prepMinutes: 8, kcal: 390, proteinG: 11, carbsG: 67, fatG: 9, isVegan: true, ingredients: ['60 g Haferflocken', '200 ml Haferdrink oder Wasser', '1 kleiner Apfel', '1 TL Erdnussmus', 'Zimt'], steps: ['Haferflocken mit Haferdrink oder Wasser in einem Topf erwärmen.', 'Apfel würfeln und die Hälfte kurz mitköcheln lassen.', 'Porridge in eine Schüssel geben.', 'Mit restlichem Apfel, Erdnussmus und Zimt toppen.'], flexibleTip: 'Funktioniert auch mit Banane oder Birne.' },
  { meal: 'Mittagessen', title: 'Kichererbsen-Tomaten-Pfanne', description: 'Ein günstiges Vorratsgericht aus Kichererbsen, Tomaten und Reis.', prepMinutes: 18, kcal: 520, proteinG: 18, carbsG: 82, fatG: 11, isVegan: true, ingredients: ['150 g Kichererbsen (Dose, abgetropft)', '200 g gehackte Tomaten', '60 g Reis (roh)', '½ Zwiebel', '1 TL Öl', 'Paprika, Salz und Pfeffer'], steps: ['Reis nach Packungsangabe kochen.', 'Zwiebel würfeln und in wenig Öl glasig anbraten.', 'Tomaten und Kichererbsen zugeben und 10 Minuten köcheln lassen.', 'Würzen und mit dem Reis servieren.'], flexibleTip: 'Statt Reis passen Brot, Couscous oder Kartoffeln.' },
  { meal: 'Abendessen', title: 'Ofenkartoffel mit Kräuter-Hummus', description: 'Knusprige Kartoffeln mit Hummus und frischem Rohkost-Gemüse.', prepMinutes: 30, kcal: 480, proteinG: 14, carbsG: 73, fatG: 14, isVegan: true, ingredients: ['250 g Kartoffeln', '60 g Hummus', '½ Gurke', '1 Karotte', '1 TL Öl', 'Pfeffer und Kräuter'], steps: ['Backofen auf 210 °C Ober-/Unterhitze vorheizen.', 'Kartoffeln in Spalten schneiden, mit Öl vermengen und 25 Minuten backen.', 'Gurke und Karotte in Stifte schneiden.', 'Kartoffeln mit Hummus und Rohkost servieren.'], flexibleTip: 'Die Kartoffeln lassen sich auch in der Heißluftfritteuse zubereiten.' },
  { meal: 'Snack', title: 'Bananen-Erdnuss-Happen', description: 'Ein schneller Snack aus Banane, Erdnussmus und Haferflocken.', prepMinutes: 5, kcal: 260, proteinG: 8, carbsG: 36, fatG: 10, isVegan: true, ingredients: ['1 Banane', '1 EL Erdnussmus', '20 g Haferflocken', 'Etwas Zimt'], steps: ['Banane in dicke Scheiben schneiden.', 'Erdnussmus auf den Scheiben verteilen.', 'Haferflocken und Zimt darüberstreuen.'], flexibleTip: 'Mit Apfelspalten funktioniert es ebenfalls.' },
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
}'''
app = replace_once(app, "const pageTitles: Record<Page, string> =", vegan_catalog + "\nconst pageTitles: Record<Page, string> =", "vegan recipe catalogue")


# Wire the additional community pages and the recipe-rotation UI into the generated App.
# Users is imported as a separate lucide-react named import above.

old_recipe_sig = """function RecipesPage({ recipes, loading, error, expanded, onToggle, onRefresh, onUse }: { recipes: RecipeIdea[]; loading: boolean; error: string; expanded: string[]; onToggle: (id: string) => void; onRefresh: () => void; onUse: (recipe: RecipeIdea) => void }) {"""
new_recipe_sig = """function RecipesPage({ recipes, loading, error, expanded, onToggle, onRefresh, onUse, veganOnly, onVeganOnlyChange, activeMeal, nextMeal, countdown }: {
  recipes: RecipeIdea[]; loading: boolean; error: string; expanded: string[];
  onToggle: (id: string) => void; onRefresh: () => void; onUse: (recipe: RecipeIdea) => void;
  veganOnly: boolean; onVeganOnlyChange: (value: boolean) => void;
  activeMeal: MealType; nextMeal: MealType; countdown: string;
}) {"""
app = replace_once(app, old_recipe_sig, new_recipe_sig, "RecipesPage properties")

old_recipe_intro = """    <div className="recipes-intro"><div><p className="eyebrow">POOKIE HAT IDEEN FÜR DICH</p><h2>Keine Ahnung, was du essen sollst?</h2><p>Hier sind vier alltagstaugliche Vorschläge. Du kannst Zutaten austauschen und ein Rezept direkt als Mahlzeit übernehmen.</p></div><button className="primary-button" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? 'spin-icon' : ''}/>{loading ? 'Neue Ideen …' : 'Neue Ideen'}</button></div>"""
new_recipe_intro = """    <div className="recipe-rotation-banner">
      <div><p className="eyebrow">LIVE-REZEPTROTATION</p><h2>{activeMeal} ist jetzt dran</h2><p>Als Nächstes: {nextMeal}</p></div>
      <div className="recipe-countdown"><Clock3 size={15}/><span>Wechsel in</span><b>{countdown}</b></div>
    </div>
    <div className="recipes-filter-row">
      <label className="vegan-switch"><input type="checkbox" checked={veganOnly} onChange={event => onVeganOnlyChange(event.target.checked)}/><span className="vegan-switch-track"/><b>Nur vegane Rezepte</b></label>
      <button className="primary-button" onClick={onRefresh} disabled={loading}><RefreshCw size={15} className={loading ? 'spin-icon' : ''}/>{loading ? 'Neue Ideen …' : 'Neue Ideen'}</button>
    </div>
    <p className="recipes-rotation-note">Ein einfaches veganes Haushaltsgericht ist in jeder Tagesrotation dabei. Öffne ein Rezept für genaue Zutatenmengen und die Schritt-für-Schritt-Anleitung.</p>"""
app = replace_once(app, old_recipe_intro, new_recipe_intro, "RecipesPage rotation header")

app = replace_once(app,
"""<div className="recipe-card-top"><span className="recipe-meal-tag">{recipe.meal}</span><span className="recipe-time"><Clock3 size={13}/> {recipe.prepMinutes} Min.</span></div>""",
"""<div className="recipe-card-top"><span className="recipe-meal-tag">{recipe.featuredVegan ? 'VEGANE HAUSHALTS-IDEE' : recipe.meal}</span><span className="recipe-time"><Clock3 size={13}/> {recipe.prepMinutes} Min.</span></div>""",
"vegan recipe badge")
app = replace_once(app,
"""const isOpen = expanded.includes(recipe.meal); return <section className="card recipe-card" key={recipe.meal}>""",
"""const isOpen = expanded.includes(recipe.title); return <section className={'card recipe-card' + (recipe.featuredVegan ? ' recipe-vegan-feature' : '')} key={recipe.title}>""",
"recipe card stable identity")
app = replace_once(app, "onToggle(recipe.meal)", "onToggle(recipe.title)", "recipe detail stable identity")

old_recipe_render = """{page === 'recipes' && <RecipesPage recipes={visibleRecipeIdeas} loading={recipeLoading} error={recipeError} expanded={expandedRecipes} onToggle={id => setExpandedRecipes(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id])} onRefresh={() => void loadRecipeIdeas(true)} onUse={useRecipeIdea}/> }"""
new_recipe_render = """{page === 'recipes' && <RecipesPage recipes={recipesForPage} loading={recipeLoading} error={recipeError} expanded={expandedRecipes} onToggle={id => { markCommunityAction(today(), 'recipe-viewed'); setExpandedRecipes(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]); }} onRefresh={() => { setRecipeIdeas([]); setRecipeError(''); void loadRecipeIdeas(true); }} onUse={useRecipeIdea} veganOnly={veganOnly} onVeganOnlyChange={value => { setVeganOnly(value); try { localStorage.setItem('pookalories.vegan-only', String(value)); } catch { /* session preference remains active */ } setRecipeIdeas([]); setRecipeError(''); }} activeMeal={rotation.meal} nextMeal={rotation.nextMeal} countdown={rotation.countdown}/> }"""
app = replace_once(app, old_recipe_render, new_recipe_render, "RecipesPage render")

community_pages = """{page === 'mascot' && <CommunityHub onOpenDiary={() => { markCommunityAction(today(), 'diary-viewed'); setPage('diary'); }} onOpenRecipes={() => setPage('recipes')} onOpenFriends={() => setPage('friends')}/>}
      {page === 'friends' && <FriendsHub/>}
      """
app = replace_once(app, "{page === 'recipes' && <RecipesPage", community_pages + "{page === 'recipes' && <RecipesPage", "community page render")
# The recipe request gets reloaded when the vegan toggle changes, using the newly selected mode.
app = replace_once(app, "useEffect(() => { if (ready && profile && !recipeIdeas.length && !recipeLoading && !recipeError) void loadRecipeIdeas(); }, [ready, profile, savedFoods]);", "useEffect(() => { if (ready && profile && !recipeIdeas.length && !recipeLoading && !recipeError) void loadRecipeIdeas(); }, [ready, profile, savedFoods, veganOnly]);", "vegan toggle recipe refresh")

# Write only after all modifications made above and after the earlier welcome screen gate was applied.
app_path.write_text(app)


# Include mascot/shop progression in personal exports and authenticated cloud sync.
types_path = root / "src/types.ts"
types = types_path.read_text()
types = replace_once(types, "export interface ExportPayload {", """export interface CommunityState {
  coins: number;
  xp: number;
  ownedItems: string[];
  equippedItem: string;
  dailyScores: Record<string, number>;
  actions: Record<string, string[]>;
}

export interface ExportPayload {""", "community state type")
types = replace_once(types, "  workoutSessions: WorkoutSession[];\n  stepSummaries?: DailyStepSummary[];", "  workoutSessions: WorkoutSession[];\n  communityState?: CommunityState;\n  stepSummaries?: DailyStepSummary[];", "community state export field")
types_path.write_text(types)

db_path = root / "src/db.ts"
db = db_path.read_text()
db = replace_once(db, "import Dexie, { type EntityTable } from 'dexie';", "import Dexie, { type EntityTable } from 'dexie';\nimport { getCommunityState, saveCommunityState, resetCommunityState } from './lib/communityState';", "community state db import")
db = replace_once(db, "import type { AppPreferences, ChatMessage, DailyStepSummary, DiaryEntry, FoodProduct, Profile, TrainingPlan, TrainingPreferences, WaterEntry, WeightEntry, WorkoutSession } from './types';", "import type { AppPreferences, ChatMessage, CommunityState, DailyStepSummary, DiaryEntry, FoodProduct, Profile, TrainingPlan, TrainingPreferences, WaterEntry, WeightEntry, WorkoutSession } from './types';", "community state type import")
db = replace_once(db, "const payload = { schemaVersion: 3 as const, exportedAt: now(), profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods, trainingPreferences, trainingPlan, workoutSessions };", "const payload = { schemaVersion: 3 as const, exportedAt: now(), profile, preferences, diaryEntries, waterEntries, weightEntries, chatMessages, savedFoods, trainingPreferences, trainingPlan, workoutSessions, communityState: getCommunityState() };", "community state export")
db = replace_once(db, "trainingPlan: TrainingPlan | null; workoutSessions: WorkoutSession[]; stepSummaries: DailyStepSummary[];", "trainingPlan: TrainingPlan | null; workoutSessions: WorkoutSession[]; communityState: CommunityState; stepSummaries: DailyStepSummary[];", "community state import shape")
db = replace_once(db, """    });
  } finally {
    suppressCloudChangeEvents--;
  }
}

export async function resetAllData()""", """    });
    if (data.communityState) saveCommunityState(data.communityState, false);
    else resetCommunityState();
  } finally {
    suppressCloudChangeEvents--;
  }
}

export async function resetAllData()""", "restore community state")
db = replace_once(db, """    await initializeDatabase();
  } finally {
    suppressCloudChangeEvents--;
  }
}""", """    await initializeDatabase();
    resetCommunityState();
  } finally {
    suppressCloudChangeEvents--;
  }
}""", "reset community state")
db_path.write_text(db)

community_state_file = root / "src/lib/communityState.ts"
community_state_file.parent.mkdir(parents=True, exist_ok=True)
community_state_file.write_text(r'''import type { CommunityState } from '../types';

const COMMUNITY_STORAGE_KEY = 'pookalories.community.v1';

export const defaultCommunityState = (): CommunityState => ({
  coins: 0,
  xp: 0,
  ownedItems: [],
  equippedItem: '',
  dailyScores: {},
  actions: {},
});

export function getCommunityState(): CommunityState {
  try {
    const raw = localStorage.getItem(COMMUNITY_STORAGE_KEY);
    if (!raw) return defaultCommunityState();
    const value = JSON.parse(raw) as Partial<CommunityState>;
    return {
      coins: Math.max(0, Math.round(Number(value.coins) || 0)),
      xp: Math.max(0, Math.round(Number(value.xp) || 0)),
      ownedItems: Array.isArray(value.ownedItems) ? value.ownedItems.filter(item => typeof item === 'string').slice(0, 60) : [],
      equippedItem: typeof value.equippedItem === 'string' ? value.equippedItem : '',
      dailyScores: value.dailyScores && typeof value.dailyScores === 'object' ? value.dailyScores : {},
      actions: value.actions && typeof value.actions === 'object' ? value.actions : {},
    };
  } catch {
    return defaultCommunityState();
  }
}

export function saveCommunityState(state: CommunityState, announceChange = true): void {
  try { localStorage.setItem(COMMUNITY_STORAGE_KEY, JSON.stringify(state)); } catch { /* local session remains usable */ }
  if (announceChange && typeof window !== 'undefined') window.dispatchEvent(new Event('pookalories:data-changed'));
}

export function markCommunityAction(date: string, action: string): void {
  const current = getCommunityState();
  const actions = current.actions[date] ?? [];
  if (actions.includes(action)) return;
  saveCommunityState({ ...current, actions: { ...current.actions, [date]: [...actions, action].slice(0, 30) } });
}

export function resetCommunityState(): void {
  try { localStorage.removeItem(COMMUNITY_STORAGE_KEY); } catch { /* ignore restricted storage */ }
}
''')

community_hub_file = root / "src/components/CommunityHub.tsx"
community_hub_file.write_text(r'''import { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, Check, CheckCircle2, Coins, Heart, ShoppingBag, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';
import { db } from '../db';
import { getCommunityState, saveCommunityState } from '../lib/communityState';
import type { CommunityState } from '../types';
import type { DiaryEntry, FoodProduct, WaterEntry, WorkoutSession } from '../types';
import { supabase } from '../lib/supabase';

type CommunityTask = { id: string; title: string; description: string; done: boolean; category: string };
type ShopItem = { id: string; name: string; description: string; emoji: string; price: number };

const shopItems: ShopItem[] = [
  { id: 'star-crown', name: 'Sternenkrone', description: 'Ein bisschen Glanz für Pookie.', emoji: '👑', price: 25 },
  { id: 'mint-bow', name: 'Minz-Schleife', description: 'Frischer Look in Mint.', emoji: '🎀', price: 35 },
  { id: 'flower-crown', name: 'Blumenkranz', description: 'Für besonders sonnige Tage.', emoji: '🌼', price: 50 },
  { id: 'rainbow-scarf', name: 'Regenbogenschal', description: 'Farbenfroh durch den Alltag.', emoji: '🌈', price: 65 },
  { id: 'little-cap', name: 'Pookie-Cap', description: 'Sportlich und gemütlich.', emoji: '🧢', price: 80 },
];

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

function MascotFigure({ item }: { item: string }) {
  const accessory = shopItems.find(value => value.id === item);
  return <div className="community-mascot-figure">
    {accessory && <span className="community-mascot-accessory" aria-label={accessory.name}>{accessory.emoji}</span>}
    <svg viewBox="0 0 160 160" role="img" aria-label="Pookie, dein Maskottchen">
      <defs><linearGradient id="pookie-body-gradient" x1="0" x2="1" y1="0" y2="1"><stop offset="0%" stopColor="#C4B5FD"/><stop offset="100%" stopColor="#8B5CF6"/></linearGradient></defs>
      <ellipse cx="80" cy="139" rx="45" ry="8" fill="#8B5CF6" opacity=".14"/>
      <path d="M25 79c-15-23-18-47-5-51 12-4 23 14 29 30M135 79c15-23 18-47 5-51-12-4-23 14-29 30" fill="#A78BFA" stroke="#8B5CF6" strokeWidth="3" strokeLinecap="round"/>
      <path d="M26 87c0-42 22-68 54-68s54 26 54 68c0 34-22 58-54 58S26 121 26 87Z" fill="url(#pookie-body-gradient)" stroke="#8B5CF6" strokeWidth="3"/>
      <ellipse cx="61" cy="82" rx="5" ry="7" fill="#33264D"/><ellipse cx="99" cy="82" rx="5" ry="7" fill="#33264D"/>
      <path d="M69 104q11 11 22 0" fill="none" stroke="#33264D" strokeWidth="4" strokeLinecap="round"/>
      <ellipse cx="46" cy="98" rx="9" ry="5" fill="#F4B6D2" opacity=".85"/><ellipse cx="114" cy="98" rx="9" ry="5" fill="#F4B6D2" opacity=".85"/>
      <path d="M64 131q16 12 32 0" fill="none" stroke="#F3E8FF" strokeWidth="5" strokeLinecap="round"/>
    </svg>
  </div>;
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
  const [activeTab, setActiveTab] = useState<'home' | 'tasks' | 'shop' | 'history'>('home');
  const [shopMessage, setShopMessage] = useState('');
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
    if (current.ownedItems.includes(item.id)) {
      const next = { ...current, equippedItem: current.equippedItem === item.id ? '' : item.id };
      saveCommunityState(next); setState(next);
      setShopMessage(next.equippedItem ? item.name + ' angezogen.' : 'Accessoire abgelegt.');
      return;
    }
    if (current.coins < item.price) { setShopMessage('Dir fehlen noch ' + (item.price - current.coins) + ' Pookie-Münzen.'); return; }
    const next = { ...current, coins: current.coins - item.price, ownedItems: [...current.ownedItems, item.id], equippedItem: item.id };
    saveCommunityState(next); setState(next); setShopMessage(item.name + ' gehört jetzt Pookie!');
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
      <div className="community-mascot-stage"><MascotFigure item={state.equippedItem}/><div className="community-mascot-mood"><Heart size={13} fill="currentColor"/>{mood}</div>
        <div className="community-satisfaction"><span>Pookies Zufriedenheit</span><div><i style={{ width: satisfaction + '%' }}/></div><b>{Math.round(satisfaction)}%</b></div>
      </div>
    </div>

    <div className="community-tabs">
      <button className={activeTab === 'home' ? 'active' : ''} onClick={() => setActiveTab('home')}><Heart size={15}/> Pookie</button>
      <button className={activeTab === 'tasks' ? 'active' : ''} onClick={() => setActiveTab('tasks')}><CheckCircle2 size={15}/> Tagesaufgaben</button>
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

    {activeTab === 'shop' && <section className="card community-card"><div className="community-card-heading"><div><p className="eyebrow">POOKIE'S KLEINER LADEN</p><h3>Accessoires freischalten</h3></div><span className="shop-balance"><Coins size={15}/>{state.coins}</span></div>
      <p className="community-soft-note">Münzen bekommst du durch abgeschlossene Tagesaufgaben. Gekaufte Accessoires gehören dauerhaft dir.</p>
      <div className="community-shop-grid">{shopItems.map(item => {
        const owned = state.ownedItems.includes(item.id);
        const equipped = state.equippedItem === item.id;
        return <article className={'community-shop-item ' + (equipped ? 'is-equipped' : '')} key={item.id}>
          <div className="community-shop-preview">{item.emoji}</div><b>{item.name}</b><p>{item.description}</p>
          <button className={owned ? 'secondary-button' : 'primary-button'} onClick={() => buy(item)}>{owned ? equipped ? 'Angezogen ✓' : 'Anziehen' : <><Coins size={14}/>{item.price} kaufen</>}</button>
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
''')

friends_hub_file = root / "src/components/FriendsHub.tsx"
friends_hub_file.write_text(r'''import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, Crown, Plus, RefreshCw, ShieldCheck, UserPlus, Users, X } from 'lucide-react';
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
      if (!user) { setUserId(''); setAuthChecked(true); return; }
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
      const { data: target, error: targetError } = await supabase.from('community_profiles').select('user_id,friend_code,display_name').eq('friend_code', code).maybeSingle();
      if (targetError) throw targetError;
      if (!target) throw new Error('Dieser Freundescode wurde nicht gefunden.');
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
        const { error } = await supabase.from('friendships').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('id', id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('friendships').delete().eq('id', id);
        if (error) throw error;
      }
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Anfrage konnte nicht verarbeitet werden.'); }
    finally { setBusy(false); }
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
    <section className="card friends-add-card"><h3><UserPlus size={18}/> Freund hinzufügen</h3><form onSubmit={addFriend}><input value={friendCodeInput} onChange={event => setFriendCodeInput(event.target.value.toUpperCase())} placeholder="10-stelliger Freundescode" maxLength={10}/><button className="primary-button" type="submit" disabled={busy || friendCodeInput.trim().length !== 10}><Plus size={15}/> Anfrage senden</button></form></section>
    {message && <p className="friends-message" role="status">{message}</p>}
    {error && <div className="recipe-error" role="alert">{error}</div>}
    <section className="card friends-list-card"><h3><Users size={18}/> Freundschaftsanfragen</h3>
      {friendships.filter(item => item.status === 'pending' && item.addressee_id === userId).length
        ? friendships.filter(item => item.status === 'pending' && item.addressee_id === userId).map(item => <div className="friend-row" key={item.id}><div><b>{profiles[item.requester_id]?.display_name || 'Neuer Freund'}</b><small>möchte sich mit dir verbinden</small></div><button className="secondary-button" disabled={busy} onClick={() => void answerRequest(item.id, false)}><X size={14}/> Ablehnen</button><button className="primary-button" disabled={busy} onClick={() => void answerRequest(item.id, true)}><Check size={14}/> Annehmen</button></div>)
        : <p className="community-soft-note">Noch keine offenen Anfragen.</p>}
      <h3 className="friends-subheading">Deine Freundesliste</h3>
      {friendships.filter(item => item.status === 'accepted').map(item => {
        const id = item.requester_id === userId ? item.addressee_id : item.requester_id;
        return <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[id]?.display_name || 'Freund'}</b><small>Verbunden</small></div></div>;
      })}
      {!friendships.some(item => item.status === 'accepted') && <p className="community-soft-note">Füge deinen ersten Freund mit einem Code hinzu.</p>}
    </section>
    <section className="card friends-ranking-card"><div className="community-card-heading"><div><p className="eyebrow">SCORE-VERGLEICH</p><h3>Rangliste</h3></div><Crown size={22}/></div>
      <div className="community-tabs friends-period-tabs"><button className={period === 'day' ? 'active' : ''} onClick={() => setPeriod('day')}>Heute</button><button className={period === 'week' ? 'active' : ''} onClick={() => setPeriod('week')}>Woche</button><button className={period === 'month' ? 'active' : ''} onClick={() => setPeriod('month')}>Monat</button></div>
      {rankings.length ? <div className="friends-ranking-list">{rankings.map((item, index) => <div className="friends-rank-row" key={item.id}><span className="friends-rank-number">{index === 0 ? '👑' : index + 1}</span><div><b>{item.name}{item.id === userId ? ' (Du)' : ''}</b><small>{period === 'day' ? 'Bestwert ' + item.best + '/10' : item.days + ' aktive Tage · Ø ' + item.average + '/10'}</small></div><strong>{item.score}{period === 'day' ? '/10' : ' Pkt.'}</strong></div>)}</div> : <p className="community-soft-note">Sobald ihr Scores gesammelt habt, erscheinen sie hier.</p>}
    </section>
    <p className="friends-privacy-note"><ShieldCheck size={15}/> Es werden ausschließlich Anzeigename, Freundescode, Maskottchen-Level und Tracking-Score geteilt. Lebensmittel, Kalorien, Gewicht und Tagebucheinträge bleiben privat.</p>
  </div>;
}
''')

# Build the existing authentication panel with a dedicated welcome-screen variant.
auth_path = root / "src/components/AuthPanel.tsx"
auth = auth_path.read_text()
auth = replace_once(auth, "import { useEffect, useState, type FormEvent } from 'react';", "import { useEffect, useState, type FormEvent } from 'react';\nimport { ExternalLink, Sparkles } from 'lucide-react';", "Gemini onboarding icons")
auth = replace_once(auth, "export default function AuthPanel() {", """type AuthPanelProps = {
  variant?: 'settings' | 'welcome';
  onGuestContinue?: () => void;
};

export default function AuthPanel({ variant = 'settings', onGuestContinue }: AuthPanelProps) {""", "AuthPanel props")
auth = replace_once(auth, """<h2>Dein Pookalories-Konto</h2>
      <span>{user ? 'CLOUD AKTIV' : 'CLOUD-KONTO'}</span>""", """<h2>{variant === 'welcome' ? 'Melde dich an' : 'Dein Pookalories-Konto'}</h2>
      <span>{user ? 'CLOUD AKTIV' : variant === 'welcome' ? 'KONTO & CLOUD' : 'CLOUD-KONTO'}</span>""", "AuthPanel heading")
auth = replace_once(auth, """<p className="settings-copy">Melde dich mit deiner E-Mail-Adresse an. Die gespeicherten Werte dieses Kontos ersetzen die lokalen Standardwerte. Änderungen werden anschließend automatisch mit diesem Konto synchronisiert.</p>""", """<p className="settings-copy">{variant === 'welcome' ? 'Melde dich an oder erstelle ein kostenloses Konto, um deine Einträge sicher zu synchronisieren. Du kannst Pookalories auch ohne Konto ausprobieren.' : 'Melde dich mit deiner E-Mail-Adresse an. Die gespeicherten Werte dieses Kontos ersetzen die lokalen Standardwerte. Änderungen werden anschließend automatisch mit diesem Konto synchronisiert.'}</p>""", "AuthPanel intro")
auth = replace_once(auth, """<button className="secondary-button google-auth" disabled={busy} onClick={() => void google()}><b>G</b> Mit Google fortfahren</button>""", """<button className="secondary-button google-auth" disabled={busy} onClick={() => void google()}><b>G</b> Mit Google fortfahren</button>
      {variant === 'welcome' && <div className="gemini-key-setup">
        <div><b>Gemini für Pookalories aktivieren</b><p>Hol dir deinen persönlichen API-Key direkt bei Google AI Studio. Anschließend kannst du ihn unter Einstellungen beim persönlichen Google-Gemini-Zugang einfügen.</p></div>
        <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer"><Sparkles size={15}/> Gemini-Key holen <ExternalLink size={13}/></a>
        <small>Google erstellt den Schlüssel für deinen Google-Account. Pookalories kann ihn nicht automatisch aus deinem Google-Login auslesen.</small>
      </div>}
      {variant === 'welcome' && <button type="button" className="guest-continue-button" onClick={onGuestContinue}>Ohne Login fortfahren</button>}""", "AuthPanel guest button")
auth_path.write_text(auth)


# Extend the JSON body limit and add Gemini's multimodal photo endpoint.
server = server_path.read_text()

# Make Gemini recipe generation report vegan status and obey the optional all-vegan filter.
server = replace_once(server, "flexibleTip: { type: 'string' },", """flexibleTip: { type: 'string' },
      isVegan: { type: 'boolean' },""", "recipe vegan schema field")
server = replace_once(server, "'ingredients', 'steps', 'flexibleTip'],", "'ingredients', 'steps', 'flexibleTip', 'isVegan'],", "recipe vegan schema required")
server = replace_once(server, "  const preferences = Array.isArray(req.body?.preferences) ? req.body.preferences.slice(0, 12).map(item => String(item).slice(0, 60)) : [];", """  const preferences = Array.isArray(req.body?.preferences) ? req.body.preferences.slice(0, 12).map(item => String(item).slice(0, 60)) : [];
  const veganOnly = req.body?.veganOnly === true;""", "recipe veganOnly request")
server = replace_once(server, "'Halte die Antwort kompakt. Die vier Rezepte müssen klar unterschiedliche Mahlzeiten sein. Gib in flexibleTip einen einfachen Austausch an.',", """'Halte die Antwort kompakt. Die vier Rezepte müssen klar unterschiedliche Mahlzeiten sein. Gib in flexibleTip einen einfachen Austausch an.',
          veganOnly ? 'Alle Rezepte müssen strikt vegan sein: keine tierischen Zutaten, auch keine Milch, Eier, Honig, Butter, Käse oder tierischen Brühen.' : 'Kennzeichne jedes Rezept ehrlich mit isVegan true oder false. Wenn möglich, mische vegane und nicht-vegane Ideen.',""", "recipe vegan prompt")
server = replace_once(server, "{ calorieGoal, proteinGoalG, savedFavoriteFoods: preferences, servings: 1 }", "{ calorieGoal, proteinGoalG, savedFavoriteFoods: preferences, servings: 1, veganOnly }", "recipe vegan user context")
server = replace_once(server, "meals.includes(item.meal) && typeof item.title === 'string'", "meals.includes(item.meal) && typeof item.isVegan === 'boolean' && (!veganOnly || item.isVegan) && typeof item.title === 'string'", "recipe vegan response validation")
server = replace_once(server, "app.use(express.json({ limit: '20kb' }));", "app.use(express.json({ limit: '5mb' }));", "JSON body size limit")

photo_route = r'''
app.post('/api/ai/meal-photo-estimate', aiLimiter, async (req, res) => {
  const aiClient = getRequestAi(req);
  if (!aiClient?.apiKey) {
    return res.status(503).json({ error: 'Bitte hinterlege zuerst deinen persönlichen Google Gemini API-Key in den Einstellungen.' });
  }

  const image = req.body?.image && typeof req.body.image === 'object' ? req.body.image : {};
  const mimeType = ['image/jpeg', 'image/png', 'image/webp'].includes(String(image.mimeType)) ? String(image.mimeType) : '';
  const encoded = typeof image.data === 'string' ? image.data : '';
  if (!mimeType || !encoded || encoded.length > 3_600_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return res.status(400).json({ error: 'Das Foto fehlt oder hat ein nicht unterstütztes Format. Bitte wähle JPG, PNG oder WebP.' });
  }
  const imageBytes = Buffer.from(encoded, 'base64');
  if (!imageBytes.length || imageBytes.length > 2_500_000) {
    return res.status(413).json({ error: 'Das Foto ist zu groß. Bitte wähle ein kleineres Bild.' });
  }
  const context = typeof req.body?.context === 'string' ? req.body.context.trim().slice(0, 500) : '';
  const prompt = [
    'Du bist Pookie, die vorsichtige Lebensmittel- und Portionsanalyse für Pookalories. Antworte ausschließlich als JSON gemäß dem vorgegebenen Schema.',
    'Untersuche das Foto und erkenne die tatsächlich sichtbaren Lebensmittel, Zutaten und Getränke. Berücksichtige erkennbare Teller, Schüsseln, Gläser und typische Portionsgrößen, aber leite keine exakten Gewichte aus Pixeln ab.',
    'Wenn ein zusammengesetztes Gericht eindeutig als Ganzes erkennbar ist, erfasse es als Ganzes ODER als getrennte Bestandteile, niemals beides. Keine doppelten Zutaten und keine Lebensmittel hinzufügen, die nicht sichtbar oder durch den optionalen Kontext eindeutig genannt sind.',
    'Schätze Gramm pro sichtbarer Portion und plausible durchschnittliche Nährwerte pro 100 g (kcal, Protein, Kohlenhydrate, Fett). Werte sind Näherungen und keine Produktetikett-Daten. Keine Scheingenauigkeit.',
    'confidencePercent ist eine vorsichtige Schätzzahl von 35 bis 78. Bei verdeckten Zutaten, Getränken oder unklaren Mengen soll die Sicherheit niedrig sein.',
    'Wenn ein Lebensmittel nicht sicher erkannt werden kann, trage es als unmatched ein und erfinde keine Details. Maximal 15 Bestandteile. Gib resolvedUnmatched als leeres Array zurück, wenn keine Begriffe aus dem Kontext aufgelöst wurden.',
    'Der Nutzer muss die erkannten Lebensmittel und Mengen vor dem Speichern prüfen können. Die Werte sind keine medizinische oder ernährungswissenschaftliche Messung.',
    context ? 'Zusätzlicher Nutzerkontext: ' + context : 'Es wurde kein zusätzlicher Nutzerkontext angegeben.',
  ].join(' ');

  try {
    const upstream = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(personalAiModel) + ':generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiClient.apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: encoded } }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: toGeminiResponseSchema(mealEstimateSchema),
            thinkingConfig: { thinkingLevel: 'LOW' },
            maxOutputTokens: 2600,
          },
        }),
        signal: AbortSignal.timeout(40000),
      },
    );
    const providerData = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const error = new Error(providerData?.error?.message || 'Gemini konnte das Foto nicht analysieren.');
      error.status = upstream.status;
      throw error;
    }
    const raw = (providerData?.candidates?.[0]?.content?.parts || [])
      .map(part => typeof part.text === 'string' ? part.text : '')
      .join('').trim();
    if (!raw) return res.status(502).json({ error: 'Die KI hat keine verwertbare Fotoanalyse geliefert.' });
    const parsed = JSON.parse(raw);
    const components = Array.isArray(parsed.components) ? parsed.components.slice(0, 15).filter(item =>
      item && typeof item.name === 'string' && item.name.trim().length > 0 &&
      Number.isFinite(item.grams) && item.grams > 0 && item.grams <= 3000 &&
      ['kcalPer100g', 'proteinPer100g', 'carbsPer100g', 'fatPer100g'].every(key => Number.isFinite(item[key]) && item[key] >= 0 && item[key] <= 1000)
    ).map(item => ({
      ...item,
      name: item.name.trim().slice(0, 100),
      portionDescription: String(item.portionDescription || 'KI-geschätzte Portion').slice(0, 160),
      confidencePercent: Math.max(35, Math.min(78, Math.round(Number(item.confidencePercent) || 55))),
    })) : [];
    const unmatched = Array.isArray(parsed.unmatched) ? parsed.unmatched.slice(0, 15).map(item => String(item).trim().slice(0, 100)).filter(Boolean) : [];
    const resolvedUnmatched = Array.isArray(parsed.resolvedUnmatched) ? parsed.resolvedUnmatched.slice(0, 30).map(item => String(item).trim().slice(0, 100)).filter(Boolean) : [];
    return res.json({ components, unmatched, resolvedUnmatched });
  } catch (error) {
    console.error('Pookalories photo meal estimate failed:', error?.message || error);
    const failure = getAiFailure(error, 'Die KI-Fotoanalyse ist fehlgeschlagen. Bitte versuche es mit einem anderen Foto erneut.');
    return res.status(failure.status).json({ error: failure.message });
  }
});

'''
server = replace_once(server, "app.post('/api/ai/meal-estimate', aiLimiter, async (req, res) => {\n", photo_route + "app.post('/api/ai/meal-estimate', aiLimiter, async (req, res) => {\n", "multimodal Gemini route")
server_path.write_text(server)

# Add accessible capture/scanner styles.
styles = r'''

/* Photo, voice and explicit-video barcode capture. */
.meal-capture-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.capture-tool-button{min-height:40px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 12px;border:1px solid var(--line);border-radius:11px;background:var(--surface);color:var(--text);font:inherit;font-size:11px;font-weight:800;cursor:pointer;transition:transform .16s ease,background-color .18s ease,border-color .18s ease}
.capture-tool-button:hover{border-color:var(--purple2);background:var(--purple-soft)}
.capture-tool-button:active{transform:scale(.97)}
.capture-tool-button.is-listening{border-color:var(--pink);background:color-mix(in srgb,var(--pink) 10%,var(--surface));color:var(--pink);animation:dictation-pulse 1.35s ease-in-out infinite}
.photo-capture-button input{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none}
.capture-tool-note,.capture-tool-error{flex-basis:100%;font-size:10px;line-height:1.5;color:var(--muted)}
.capture-tool-error{color:var(--pink)}
@keyframes dictation-pulse{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--pink) 22%,transparent)}50%{box-shadow:0 0 0 5px transparent}}
.meal-photo-preview{display:flex;align-items:center;gap:12px;padding:10px;border:1px solid var(--line);border-radius:13px;background:var(--bg);margin:0 0 12px}
.meal-photo-preview img{width:84px;height:84px;object-fit:cover;border-radius:10px;background:var(--surface);flex:0 0 84px}
.meal-photo-preview>div{display:grid;gap:5px;min-width:0}
.meal-photo-preview b{font-size:11px}
.meal-photo-preview span{font-size:10px;color:var(--muted);line-height:1.45}
.barcode-line .secondary-button{flex:0 0 auto}
.barcode-scanner-modal{position:fixed;inset:0;z-index:10000;display:block;overflow:hidden;background:#050609;color:#fff}
.barcode-scanner-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#050609}
.barcode-scanner-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(0,0,0,.60),transparent 28%,transparent 62%,rgba(0,0,0,.68))}
.barcode-scanner-panel{position:relative;z-index:1;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:18px;padding:calc(24px + env(safe-area-inset-top)) 20px calc(28px + env(safe-area-inset-bottom))}
.barcode-scanner-header{display:grid;justify-items:center;gap:6px;text-align:center;text-shadow:0 1px 5px #000}
.barcode-scanner-header b{font-size:17px}
.barcode-scanner-header span{font-size:12px;color:rgba(255,255,255,.9)}
.barcode-scanner-frame{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%);width:min(82vw,360px);height:145px;border:2px solid rgba(255,255,255,.95);border-radius:18px;box-shadow:0 0 0 999px rgba(0,0,0,.14),0 0 28px rgba(255,255,255,.18)}
.barcode-scanner-frame i{position:absolute;width:22px;height:22px;border-color:#a78bfa;border-style:solid}
.barcode-scanner-frame i:nth-child(1){top:-3px;left:-3px;border-width:4px 0 0 4px;border-top-left-radius:15px}
.barcode-scanner-frame i:nth-child(2){top:-3px;right:-3px;border-width:4px 4px 0 0;border-top-right-radius:15px}
.barcode-scanner-frame i:nth-child(3){bottom:-3px;left:-3px;border-width:0 0 4px 4px;border-bottom-left-radius:15px}
.barcode-scanner-frame i:nth-child(4){right:-3px;bottom:-3px;border-width:0 4px 4px 0;border-bottom-right-radius:15px}
.barcode-scanner-panel>button{min-height:46px;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 20px;border:1px solid rgba(255,255,255,.58);border-radius:13px;background:rgba(18,18,24,.82);color:white;font:inherit;font-size:12px;font-weight:800}
@media(max-width:640px){
 .meal-capture-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
 .capture-tool-button{width:100%;min-height:43px;padding:9px 7px;font-size:10px}
 .barcode-line .secondary-button{width:100%}
 .barcode-line{gap:8px}
 .meal-photo-preview{align-items:flex-start}
 .meal-photo-preview img{width:72px;height:72px;flex-basis:72px}
}
@media(prefers-reduced-motion:reduce){.capture-tool-button.is-listening{animation:none}}

/* First-launch login and local guest entry. */
.entry-screen{min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(28px,5vh,52px);padding:clamp(22px,5vw,56px);background:radial-gradient(ellipse at 18% 18%,color-mix(in srgb,var(--purple) 13%,transparent),transparent 42%),radial-gradient(ellipse at 88% 82%,color-mix(in srgb,#ec9cb9 12%,transparent),transparent 38%),var(--bg);color:var(--text)}
.entry-brand{display:flex;align-items:center;gap:11px;width:min(1020px,100%)}
.entry-brand .brand-mark{width:46px;height:46px;font-size:25px}
.entry-brand b{display:block;font-size:21px;letter-spacing:-.7px}
.entry-brand b span{color:var(--purple)}
.entry-brand small{display:block;font-size:8px;letter-spacing:1.05px;color:var(--muted);margin-top:3px}
.entry-layout{width:min(1020px,100%);display:grid;grid-template-columns:minmax(0,1fr) minmax(330px,440px);align-items:center;gap:clamp(30px,6vw,82px)}
.entry-welcome{max-width:520px}
.entry-mascot{width:116px;height:116px;display:grid;place-items:center;border-radius:34px;background:var(--purple-soft);margin-bottom:26px;animation:entry-mascot-in .65s cubic-bezier(.2,.8,.2,1) both}
.entry-eyebrow{font-size:10px;font-weight:900;letter-spacing:1.8px;color:var(--purple)}
.entry-welcome h1{font-size:clamp(34px,5vw,54px);line-height:1.03;letter-spacing:-2px;margin:12px 0 16px}
.entry-welcome>p{font-size:15px;line-height:1.75;color:var(--muted);max-width:460px;margin:0}
.entry-benefits{display:grid;gap:14px;margin-top:30px}
.entry-benefits>div{display:flex;align-items:center;gap:11px;color:var(--text);font-size:12px;font-weight:650}
.entry-benefits svg{color:var(--purple)}
.entry-auth-panel{min-width:0;width:100%;animation:entry-card-in .55s .08s cubic-bezier(.2,.8,.2,1) both}
.entry-auth-panel .auth-card{padding:clamp(20px,3vw,30px);box-shadow:0 24px 70px rgba(39,24,71,.10);border-color:color-mix(in srgb,var(--line) 75%,var(--purple))}
.entry-auth-panel .auth-card .card-header{align-items:flex-start}
.entry-auth-panel .auth-card .card-header h2{font-size:21px}
.entry-auth-panel .auth-card .settings-copy{font-size:12px;line-height:1.65}
.entry-auth-panel .auth-tabs button{min-height:42px}
.entry-auth-panel .auth-form input{min-height:46px}
.entry-auth-panel .auth-form .primary-button{min-height:48px}
.entry-auth-panel .auth-message{overflow-wrap:anywhere}
.guest-continue-button{width:100%;min-height:46px;border:1px solid var(--line);border-radius:11px;background:var(--surface);color:var(--text);font-size:12px;font-weight:800;transition:background .18s ease,border-color .18s ease,transform .15s ease}
.guest-continue-button:hover{background:var(--purple-soft);border-color:var(--purple2)}
.guest-continue-button:active{transform:scale(.985)}
.entry-footnote{width:min(1020px,100%);margin:0;text-align:center;color:var(--muted);font-size:10px;line-height:1.6}
@keyframes entry-mascot-in{from{opacity:0;transform:translateY(12px) scale(.92)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes entry-card-in{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:760px){.entry-screen{justify-content:flex-start;gap:26px;padding:calc(22px + env(safe-area-inset-top)) 18px calc(22px + env(safe-area-inset-bottom))}.entry-layout{grid-template-columns:minmax(0,1fr);gap:22px}.entry-brand{margin-bottom:3px}.entry-mascot{width:82px;height:82px;border-radius:25px;margin-bottom:16px}.entry-mascot svg{width:72px;height:72px}.entry-welcome h1{font-size:36px;margin:8px 0 10px}.entry-welcome>p{font-size:13px;line-height:1.6}.entry-benefits{grid-template-columns:minmax(0,1fr);gap:10px;margin-top:18px}.entry-benefits>div{font-size:11px}.entry-auth-panel .auth-card{padding:18px}.entry-footnote{margin-top:auto}}
@media(prefers-reduced-motion:reduce){.entry-mascot,.entry-auth-panel{animation:none}}
'''
styles += r'''

/* Pookie mascot, daily challenges, social hub and recipe rotation. */
.community-page,.friends-page{display:grid;gap:16px}
.community-hero{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(210px,.85fr);align-items:center;gap:20px;padding:clamp(20px,3vw,30px);overflow:hidden;background:radial-gradient(ellipse at 86% 28%,color-mix(in srgb,var(--purple) 13%,transparent),transparent 42%),var(--surface)}
.community-hero-copy h2{margin:4px 0 9px;font-size:clamp(24px,3vw,34px);letter-spacing:-1.1px}
.community-hero-copy>p:not(.eyebrow){max-width:530px;margin:0;color:var(--muted);font-size:12px;line-height:1.7}
.community-hero-stats{display:flex;gap:clamp(15px,3vw,30px);margin-top:22px;flex-wrap:wrap}
.community-hero-stats>div{display:grid;gap:4px}
.community-hero-stats span,.community-satisfaction>span{font-size:10px;color:var(--muted);font-weight:700}
.community-hero-stats b{display:flex;align-items:center;gap:6px;font-size:23px;letter-spacing:-.6px}
.community-hero-stats small{font-size:12px;color:var(--muted)}
.community-hero-stats svg{color:var(--purple)}
.community-mascot-stage{display:grid;justify-items:center;align-content:center;gap:9px;min-height:220px}
.community-mascot-figure{width:160px;height:150px;display:grid;place-items:center;position:relative;animation:community-float 3.5s ease-in-out infinite}
.community-mascot-figure svg{width:150px;height:150px;overflow:visible;filter:drop-shadow(0 10px 12px rgba(80,48,150,.13))}
.community-mascot-accessory{position:absolute;z-index:2;top:0;left:50%;transform:translateX(-50%);font-size:34px;filter:drop-shadow(0 3px 4px rgba(0,0,0,.12))}
.community-mascot-mood{display:flex;align-items:center;gap:6px;padding:6px 11px;border-radius:20px;background:var(--purple-soft);color:var(--purple);font-size:10px;font-weight:850}
.community-satisfaction{width:min(190px,100%);display:grid;grid-template-columns:1fr auto;align-items:center;gap:7px 10px}
.community-satisfaction>span{grid-column:1/-1;text-align:center}
.community-satisfaction>div{height:7px;overflow:hidden;border-radius:99px;background:var(--line)}
.community-satisfaction>div i,.community-score-track i,.community-level-track i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#a78bfa,#8b5cf6);transition:width .5s ease}
.community-satisfaction>b{font-size:10px;color:var(--purple)}
.community-tabs{display:flex;gap:6px;flex-wrap:wrap;padding:5px;border:1px solid var(--line);border-radius:14px;background:var(--surface)}
.community-tabs button{min-height:38px;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:8px 13px;border:0;border-radius:10px;background:transparent;color:var(--muted);font:inherit;font-size:11px;font-weight:800;cursor:pointer;transition:background .18s ease,color .18s ease,transform .15s ease}
.community-tabs button:hover{color:var(--text);background:var(--bg)}
.community-tabs button.active{background:var(--purple-soft);color:var(--purple)}
.community-tabs button:active{transform:scale(.97)}
.community-two-column,.community-history-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.community-card{min-width:0;padding:20px}
.community-card h3{margin:3px 0 10px;font-size:17px;letter-spacing:-.3px}
.community-card-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.community-card-heading>svg{color:var(--purple);flex:0 0 auto}
.community-score-pill,.shop-balance{display:inline-flex;align-items:center;gap:5px;padding:6px 10px;border-radius:20px;background:var(--purple-soft);color:var(--purple);font-size:11px;font-weight:900;white-space:nowrap}
.community-score-track,.community-level-track{height:9px;overflow:hidden;border-radius:99px;background:var(--line);margin:14px 0 11px}
.community-soft-note{margin:10px 0 0;color:var(--muted);font-size:10px;line-height:1.65}
.community-shortcuts{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
.community-shortcuts button{font-size:10px}
.community-card>.primary-button{margin-top:10px}
.community-task-list{display:grid;gap:8px;margin-top:14px}
.community-task{display:grid;grid-template-columns:30px minmax(0,1fr) auto;align-items:center;gap:11px;padding:11px 12px;border:1px solid var(--line);border-radius:12px;background:var(--surface);transition:background .2s ease,border-color .2s ease,transform .18s ease}
.community-task.is-done{border-color:color-mix(in srgb,#22a06b 25%,var(--line));background:color-mix(in srgb,#22a06b 6%,var(--surface))}
.community-task-number{width:28px;height:28px;display:grid;place-items:center;border-radius:9px;background:var(--bg);color:var(--muted);font-size:10px;font-weight:900}
.community-task.is-done .community-task-number{background:color-mix(in srgb,#22a06b 15%,var(--surface));color:#16845a}
.community-task-copy{display:grid;gap:3px;min-width:0}
.community-task-copy b{font-size:11px}
.community-task-copy span{font-size:10px;line-height:1.4;color:var(--muted)}
.community-task-category{font-size:9px;font-weight:800;color:var(--muted);white-space:nowrap}
.community-shop-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:16px}
.community-shop-item{display:grid;justify-items:center;align-content:start;gap:7px;padding:14px 10px;border:1px solid var(--line);border-radius:14px;background:var(--bg);text-align:center;min-width:0}
.community-shop-item.is-equipped{border-color:var(--purple);background:var(--purple-soft)}
.community-shop-preview{width:62px;height:62px;display:grid;place-items:center;border-radius:18px;background:var(--surface);font-size:31px}
.community-shop-item>b{font-size:11px}
.community-shop-item>p{min-height:30px;margin:0;color:var(--muted);font-size:9px;line-height:1.5}
.community-shop-item button{width:100%;min-height:34px;padding:7px 8px;font-size:9px}
.community-history-bars{height:155px;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));align-items:end;gap:10px;margin:18px 0 8px}
.community-history-bars>div{display:grid;justify-items:center;align-content:end;gap:5px;height:100%}
.community-history-bar{width:min(28px,100%);height:105px;display:flex;align-items:flex-end;overflow:hidden;border-radius:8px;background:var(--bg)}
.community-history-bar i{width:100%;min-height:3px;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,#bba7fc,#8b5cf6)}
.community-history-bars b{font-size:9px}
.community-history-bars span{font-size:9px;color:var(--muted)}
.community-month-grid{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:5px;margin:17px 0 9px}
.community-month-cell{aspect-ratio:1;border-radius:5px;background:var(--line)}
.community-month-cell.score-1,.community-month-cell.score-2{background:#e2d9fb}
.community-month-cell.score-3,.community-month-cell.score-4{background:#c9b8f5}
.community-month-cell.score-5,.community-month-cell.score-6{background:#a78bfa}
.community-month-cell.score-7,.community-month-cell.score-8{background:#8b5cf6}
.community-month-cell.score-9,.community-month-cell.score-10{background:#6d42d8}
@keyframes community-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}

.friends-header{display:flex;align-items:center;justify-content:space-between;gap:15px}
.friends-header h2{margin:3px 0 6px;font-size:clamp(23px,3vw,30px);letter-spacing:-.8px}
.friends-header p:not(.eyebrow){margin:0;color:var(--muted);font-size:11px}
.friends-code-card{display:flex;align-items:center;justify-content:space-between;gap:15px;padding:20px;background:radial-gradient(ellipse at 92% 20%,color-mix(in srgb,var(--purple) 12%,transparent),transparent 50%),var(--surface)}
.friends-code-card h3{margin:4px 0;font-size:25px;letter-spacing:3px;font-variant-numeric:tabular-nums}
.friends-code-card p:not(.eyebrow){margin:0;color:var(--muted);font-size:10px;line-height:1.6}
.friends-code-card .primary-button{flex:0 0 auto}
.friends-add-card,.friends-list-card,.friends-ranking-card{padding:20px}
.friends-add-card h3,.friends-list-card>h3{display:flex;align-items:center;gap:8px;margin:0 0 14px;font-size:15px}
.friends-add-card h3 svg,.friends-list-card>h3 svg{color:var(--purple)}
.friends-add-card form{display:flex;gap:9px}
.friends-add-card input{flex:1;min-width:0;min-height:43px;padding:10px 12px;border:1px solid var(--line);border-radius:11px;background:var(--bg);color:var(--text);font:inherit;font-size:12px;letter-spacing:1px}
.friends-add-card form button{white-space:nowrap}
.friends-message{margin:0;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,#22a06b 8%,var(--surface));color:#16845a;font-size:11px}
.friend-row{display:flex;align-items:center;gap:9px;padding:11px 0;border-bottom:1px solid var(--line)}
.friend-row:last-child{border-bottom:0}
.friend-row>div:not(.friend-avatar){display:grid;gap:3px;flex:1;min-width:0}
.friend-row b{font-size:11px}
.friend-row small{font-size:9px;color:var(--muted)}
.friend-row button{min-height:33px;padding:6px 9px;font-size:9px}
.friend-avatar{width:33px;height:33px;display:grid;place-items:center;flex:0 0 33px;border-radius:11px;background:var(--purple-soft);color:var(--purple);font-size:13px;font-weight:900}
.friends-subheading{margin:18px 0 5px!important;padding-top:13px;border-top:1px solid var(--line);font-size:12px!important}
.friends-period-tabs{margin:12px 0}
.friends-ranking-list{display:grid;gap:7px}
.friends-rank-row{display:grid;grid-template-columns:32px minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:11px;background:var(--bg)}
.friends-rank-number{width:28px;height:28px;display:grid;place-items:center;border-radius:9px;background:var(--surface);font-size:12px;font-weight:900}
.friends-rank-row>div{display:grid;gap:3px}
.friends-rank-row b{font-size:11px}
.friends-rank-row small{font-size:9px;color:var(--muted)}
.friends-rank-row>strong{font-size:13px;color:var(--purple)}
.friends-privacy-note{display:flex;align-items:flex-start;gap:8px;margin:0;color:var(--muted);font-size:10px;line-height:1.6}
.friends-privacy-note svg{flex:0 0 auto;color:var(--purple)}

.recipe-rotation-banner{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:22px 24px;border:1px solid var(--line);border-radius:17px;background:radial-gradient(ellipse at 86% 10%,color-mix(in srgb,var(--purple) 14%,transparent),transparent 48%),var(--surface)}
.recipe-rotation-banner h2{margin:4px 0;font-size:clamp(22px,3vw,30px);letter-spacing:-.8px}
.recipe-rotation-banner p:not(.eyebrow){margin:0;color:var(--muted);font-size:11px}
.recipe-countdown{display:grid;justify-items:center;gap:5px;flex:0 0 auto;padding:12px 16px;border:1px solid var(--line);border-radius:13px;background:var(--bg);color:var(--muted)}
.recipe-countdown svg{color:var(--purple)}
.recipe-countdown span{font-size:9px;font-weight:800}
.recipe-countdown b{color:var(--text);font-size:18px;font-variant-numeric:tabular-nums;letter-spacing:1px}
.recipes-filter-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.vegan-switch{display:inline-flex;align-items:center;gap:10px;cursor:pointer;user-select:none}
.vegan-switch input{position:absolute;opacity:0;width:1px;height:1px}
.vegan-switch-track{width:42px;height:24px;position:relative;border-radius:99px;background:var(--line);transition:background .18s ease}
.vegan-switch-track:after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:white;box-shadow:0 1px 3px rgba(0,0,0,.15);transition:transform .18s ease}
.vegan-switch input:checked+.vegan-switch-track{background:#28a36b}
.vegan-switch input:checked+.vegan-switch-track:after{transform:translateX(18px)}
.vegan-switch input:focus-visible+.vegan-switch-track{outline:2px solid var(--purple);outline-offset:3px}
.vegan-switch>b{font-size:11px}
.recipes-rotation-note{margin:0;color:var(--muted);font-size:10px;line-height:1.6}
.recipe-vegan-feature{border-color:color-mix(in srgb,#28a36b 42%,var(--line));background:linear-gradient(160deg,color-mix(in srgb,#28a36b 6%,var(--surface)),var(--surface) 44%)}
.recipe-vegan-feature .recipe-meal-tag{background:color-mix(in srgb,#28a36b 14%,var(--surface));color:#19865a}

@media(max-width:850px){
 .community-hero{grid-template-columns:minmax(0,1fr) 190px}
 .community-shop-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:640px){
 .community-hero{grid-template-columns:minmax(0,1fr);gap:8px;padding:18px}
 .community-hero-copy h2{font-size:25px}
 .community-hero-stats{margin-top:15px}
 .community-mascot-stage{min-height:185px}
 .community-mascot-figure{width:135px;height:125px}
 .community-mascot-figure svg{width:130px;height:130px}
 .community-two-column,.community-history-grid{grid-template-columns:minmax(0,1fr)}
 .community-card{padding:16px}
 .community-task{grid-template-columns:28px minmax(0,1fr);gap:9px}
 .community-task-category{grid-column:2}
 .community-shop-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .friends-header{align-items:flex-start}
 .friends-header>.outline-action{flex:0 0 auto}
 .friends-code-card{align-items:flex-start;flex-direction:column}
 .friends-code-card h3{font-size:22px}
 .friends-add-card form{flex-direction:column}
 .friends-add-card form button{width:100%}
 .friend-row{flex-wrap:wrap}
 .friend-row>div:not(.friend-avatar){min-width:calc(100% - 50px)}
 .recipe-rotation-banner{align-items:flex-start;padding:17px}
 .recipe-countdown{padding:9px 11px}
 .recipes-filter-row{align-items:flex-start;flex-wrap:wrap}
 .vegan-switch{min-height:38px}
}
@media(prefers-reduced-motion:reduce){.community-mascot-figure{animation:none}}
'''
styles_path.write_text(styles_path.read_text() + styles)


# Resolve friend codes through the security-definer RPC. Direct table reads are
# intentionally hidden by RLS until two users are already connected.
friends_path = root / "src/components/FriendsHub.tsx"
friends = friends_path.read_text()
friends = replace_once(
    friends,
    """      const { data: target, error: targetError } = await supabase.from('community_profiles').select('user_id,friend_code,display_name').eq('friend_code', code).maybeSingle();
      if (targetError) throw targetError;
      if (!target) throw new Error('Dieser Freundescode wurde nicht gefunden.');
""",
    """      const { data: matches, error: targetError } = await supabase.rpc('lookup_community_friend_code', { requested_code: code });
      if (targetError) throw targetError;
      const target = Array.isArray(matches) ? matches[0] : null;
      if (!target) throw new Error('Dieser Freundescode wurde nicht gefunden. Prüfe den Code und achte darauf, dass der andere Nutzer sein Konto bereits einmal geöffnet hat.');
""",
    "secure friend-code lookup"
)
friends_path.write_text(friends)

# Reduce false Open Food Facts timeouts during diary ingredient lookup.
# The client timeout must cover the backend queue plus its bounded upstream retry.
off_client_path = root / "src/lib/openFoodFacts.ts"
off_client = off_client_path.read_text()
off_client = replace_once(
    off_client,
    "signal: AbortSignal.timeout(18_000),",
    "signal: AbortSignal.timeout(90_000),",
    "Open Food Facts client timeout",
)
off_client_path.write_text(off_client)

off_server_path = root / "server/index.js"
off_server = off_server_path.read_text()
off_server = replace_once(
    off_server,
    "let offLastRequestAt = 0;",
    "let offLastRequestAt = 0;\nconst offPending = new Map();",
    "Open Food Facts request coalescing map",
)
off_server = replace_once(
    off_server,
    "Math.max(0, 7500 - (Date.now() - offLastRequestAt))",
    "Math.max(0, 6500 - (Date.now() - offLastRequestAt))",
    "Open Food Facts request spacing",
)
off_server = replace_once(
    off_server,
    "signal: AbortSignal.timeout(20_000),",
    "signal: AbortSignal.timeout(15_000),",
    "Open Food Facts upstream timeout",
)
off_server = replace_once(
    off_server,
    "await sleep(4000);",
    "await sleep(1500);",
    "Open Food Facts retry backoff",
)
off_server = replace_once(
    off_server,
    "if (attempt === 0 && [429, 502, 503, 504].includes(response.status)) {",
    "if (attempt === 0 && [502, 503, 504].includes(response.status)) {",
    "Do not wait through an upstream rate-limit cooldown",
)
off_server = replace_once(
    off_server,
    """function fetchOpenFoodFacts(url, freshMs, staleMs) {
  const task = offQueue.catch(() => undefined).then(async () => {""",
    """function fetchOpenFoodFacts(url, freshMs, staleMs) {
  const existing = offPending.get(url);
  if (existing) return existing;
  const task = offQueue.catch(() => undefined).then(async () => {""",
    "Coalesce identical Open Food Facts requests",
)
off_server = replace_once(
    off_server,
    """  offQueue = task.then(() => undefined, () => undefined);
  return task;
}""",
    """  offPending.set(url, task);
  void task.then(
    () => { if (offPending.get(url) === task) offPending.delete(url); },
    () => { if (offPending.get(url) === task) offPending.delete(url); },
  );
  offQueue = task.then(() => undefined, () => undefined);
  return task;
}""",
    "Clean up shared Open Food Facts requests",
)
off_server_path.write_text(off_server)

# Show an honest, animated indeterminate progress bar while external food data loads.
app_path = root / "src/App.tsx"
app = app_path.read_text()
app = replace_once(
    app,
    """function EmptyState({ title, text }: { title: string; text: string }) {""",
    """function OffLoadingIndicator({ label = 'Open Food Facts wird abgefragt …' }: { label?: string }) {
  return <div className="off-loading" role="status" aria-live="polite">
    <div className="off-loading-track" aria-hidden="true"><i /></div>
    <small>{label}</small>
  </div>;
}
function EmptyState({ title, text }: { title: string; text: string }) {""",
    "Open Food Facts loading indicator component",
)
app = replace_once(
    app,
    """</button></div>{lookup?.message && <small>{lookup.message}</small>}""",
    """</button></div>{lookup?.status === 'loading' && <OffLoadingIndicator label="Open Food Facts sucht nach dieser Zutat …"/>}{lookup?.message && <small>{lookup.message}</small>}""",
    "diary parser Open Food Facts loading indicator",
)
app = replace_once(
    app,
    """{searching && <div className="empty">Produkte werden gesucht …</div>}""",
    """{searching && <OffLoadingIndicator label="Open Food Facts lädt Produktdaten …"/>}""",
    "food database search loading indicator",
)
app_path.write_text(app)

styles_path = root / "src/styles.css"
styles_path.write_text(styles_path.read_text() + r'''

/* Clear, honest loading feedback for Open Food Facts requests. */
.off-loading{display:grid;gap:7px;padding:10px 12px;margin:9px 0;border:1px solid var(--line);border-radius:11px;background:var(--surface)}
.off-loading small{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:10px;line-height:1.45}
.off-loading-track{height:5px;position:relative;overflow:hidden;border-radius:99px;background:var(--surface2)}
.off-loading-track i{display:block;width:34%;height:100%;border-radius:inherit;background:linear-gradient(90deg,transparent,var(--purple),transparent);animation:off-loading-slide 1.15s ease-in-out infinite}
@keyframes off-loading-slide{0%{transform:translateX(-120%)}100%{transform:translateX(340%)}}
@media(prefers-reduced-motion:reduce){.off-loading-track i{width:100%;opacity:.65;animation:none}}
''')
migration_source = Path(__file__).resolve().parent.parent / "supabase/migrations/20261211_community_social.sql"
migration_target = root / "supabase/migrations/20261211_community_social.sql"
migration_target.parent.mkdir(parents=True, exist_ok=True)
migration_target.write_text(migration_source.read_text())



# Pookie 3D wardrobe, cosmetic slots and expanded reward collection.
hub_path = root / "src/components/CommunityHub.tsx"
hub = hub_path.read_text()
hub = hub.replace(
    "import { supabase } from '../lib/supabase';",
    "import { supabase } from '../lib/supabase';\nimport Pookie3DView from './Pookie3DView';"
)
hub = hub.replace(
    "type ShopItem = { id: string; name: string; description: string; emoji: string; price: number };",
    "type CosmeticSlot = 'head' | 'face' | 'outfit' | 'effect';\ntype ShopItem = { id: string; name: string; description: string; emoji: string; price: number; slot: CosmeticSlot; rewardLevel?: number };"
)
shop_start = hub.index("const shopItems: ShopItem[] = [")
shop_end = hub.index("\n];", shop_start) + 3
shop_catalog = """const shopItems: ShopItem[] = [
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
const slotLabels: Record<CosmeticSlot, string> = { head: 'Kopf', face: 'Gesicht', outfit: 'Outfit', effect: 'Effekte' };"""
hub = hub[:shop_start] + shop_catalog + hub[shop_end:]
mascot_start = hub.find("function MascotFigure(")
mascot_end = hub.find("export default function CommunityHub", mascot_start)
if mascot_start < 0 or mascot_end < 0:
    raise SystemExit("MascotFigure replacement anchors not found")
hub = hub[:mascot_start] + hub[mascot_end:]
hub = hub.replace(
    "useState<'home' | 'tasks' | 'shop' | 'history'>('home')",
    "useState<'home' | 'tasks' | 'wardrobe' | 'shop' | 'history'>('home')"
)
hub = hub.replace(
    "const [shopMessage, setShopMessage] = useState('');",
    "const [shopMessage, setShopMessage] = useState('');\n  const [wardrobeFilter, setWardrobeFilter] = useState<CosmeticSlot | 'all'>('all');"
)
hub = hub.replace(
    "const level = Math.floor(state.xp / 25) + 1;",
    "const level = Math.floor(state.xp / 25) + 1;\n  const equippedItems = state.equippedItems ?? (state.equippedItem ? { [state.equippedItem === 'rainbow-scarf' ? 'outfit' : 'head']: state.equippedItem } : {});"
)
buy_start = hub.find("  function buy(item: ShopItem) {")
buy_end = hub.find("\n  const weekDays", buy_start)
if buy_start < 0 or buy_end < 0:
    raise SystemExit("Shop purchase function anchors not found")
buy_function = """  function buy(item: ShopItem) {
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
"""
hub = hub[:buy_start] + buy_function + hub[buy_end:]
hub = hub.replace(
    '<div className="community-mascot-stage"><MascotFigure item={state.equippedItem}/><div className="community-mascot-mood">',
    '<div className="community-mascot-stage"><Pookie3DView equippedItems={equippedItems} compact onTap={() => setActiveTab("wardrobe")}/><div className="community-mascot-mood">'
)
hub = hub.replace(
    """<button className={activeTab === 'shop' ? 'active' : ''} onClick={() => setActiveTab('shop')}><ShoppingBag size={15}/> Shop</button>""",
    """<button className={activeTab === 'wardrobe' ? 'active' : ''} onClick={() => setActiveTab('wardrobe')}><Shirt size={15}/> Wardrobe</button>
      <button className={activeTab === 'shop' ? 'active' : ''} onClick={() => setActiveTab('shop')}><ShoppingBag size={15}/> Shop</button>"""
)
hub = hub.replace(
    "import { Award, BookOpen, Check, CheckCircle2, Coins, Heart, ShoppingBag, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';",
    "import { Award, BookOpen, Check, CheckCircle2, Coins, Gift, Heart, LockKeyhole, ShoppingBag, Shirt, Sparkles, Trophy, Users, type LucideIcon } from 'lucide-react';"
)
shop_start = hub.find("    {activeTab === 'shop' &&")
shop_end = hub.find("    {activeTab === 'history' &&", shop_start)
if shop_start < 0 or shop_end < 0:
    raise SystemExit("Shop panel anchors not found")
wardrobe_and_shop = r'''    {activeTab === 'wardrobe' && <section className="card community-card pookie-wardrobe-card">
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
'''
hub = hub[:shop_start] + wardrobe_and_shop + hub[shop_end:]
hub_path.write_text(hub)

# Build the interactive 3D Pookie model. Its cosmetics are independent slots, so looks can be layered.
pookie3d_path = root / "src/components/Pookie3DView.tsx"
pookie3d_path.write_text(r'''import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { RefreshCw, RotateCw } from 'lucide-react';
import * as THREE from 'three';

type EquippedItems = Partial<Record<'head' | 'face' | 'outfit' | 'effect', string>>;
type Props = { equippedItems: EquippedItems; compact?: boolean; onTap?: () => void };

function sphere(parent: THREE.Group, color: string, position: [number, number, number], scale: [number, number, number], segments = 28) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, segments, Math.max(12, Math.floor(segments * 0.7))),
    new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.02 }),
  );
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}
function torus(parent: THREE.Group, color: string, position: [number, number, number], radius: number, tube: number, rotation: [number, number, number] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 10, 48),
    new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.14 }),
  );
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}
function addCrown(parent: THREE.Group, color: string) {
  const gold = new THREE.MeshStandardMaterial({ color, metalness: 0.58, roughness: 0.28 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.075, 10, 40), gold);
  band.position.y = 1.1;
  parent.add(band);
  for (let index = 0; index < 5; index += 1) {
    const x = (index - 2) * 0.22;
    const point = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 4), gold);
    point.position.set(x, 1.29 + (index % 2) * 0.04, 0.01);
    point.rotation.y = Math.PI / 4;
    parent.add(point);
    sphere(parent, '#FFF3B0', [x, 1.43 + (index % 2) * 0.04, 0.06], [0.055, 0.055, 0.055], 14);
  }
}
function createPookie(equipped: EquippedItems) {
  const root = new THREE.Group();
  const purple = new THREE.MeshStandardMaterial({ color: '#A78BFA', roughness: 0.58 });
  const earPurple = new THREE.MeshStandardMaterial({ color: '#9675EA', roughness: 0.56 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 36), purple);
  body.scale.set(1.02, 1.16, 0.78);
  body.position.y = -0.02;
  root.add(body);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), earPurple);
    ear.position.set(side * 0.77, 0.87, -0.02);
    ear.scale.set(0.28, 0.54, 0.24);
    ear.rotation.z = side * -0.42;
    root.add(ear);
    sphere(root, '#E9D5FF', [side * 0.78, 0.88, 0.19], [0.115, 0.31, 0.045], 18);
    sphere(root, '#F2D8EA', [side * 0.38, -0.92, 0.22], [0.29, 0.16, 0.3], 20);
    sphere(root, '#A78BFA', [side * 0.9, -0.46, 0.02], [0.22, 0.29, 0.25], 20);
  }

  sphere(root, '#33264D', [-0.32, 0.16, 0.69], [0.075, 0.12, 0.065], 22);
  sphere(root, '#33264D', [0.32, 0.16, 0.69], [0.075, 0.12, 0.065], 22);
  sphere(root, '#FFFFFF', [-0.34, 0.21, 0.745], [0.022, 0.03, 0.018], 12);
  sphere(root, '#FFFFFF', [0.30, 0.21, 0.745], [0.022, 0.03, 0.018], 12);
  sphere(root, '#F4B6D2', [-0.59, -0.12, 0.57], [0.16, 0.09, 0.045], 20);
  sphere(root, '#F4B6D2', [0.59, -0.12, 0.57], [0.16, 0.09, 0.045], 20);
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.15, -0.25, 0.69),
    new THREE.Vector3(0, -0.34, 0.74),
    new THREE.Vector3(0.15, -0.25, 0.69),
  ]);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 18, 0.025, 8, false), new THREE.MeshStandardMaterial({ color: '#33264D', roughness: 0.7 })));
  sphere(root, '#E9D5FF', [0, -0.62, 0.67], [0.34, 0.13, 0.035], 22);

  const head = equipped.head;
  if (head === 'star-crown' || head === 'cosmic-crown') addCrown(root, head === 'cosmic-crown' ? '#F5C45E' : '#E8C56A');
  if (head === 'mint-bow') {
    sphere(root, '#80DCCB', [-0.56, 0.98, 0.41], [0.22, 0.15, 0.12], 22);
    const bow = sphere(root, '#80DCCB', [-0.3, 0.98, 0.43], [0.22, 0.15, 0.12], 22);
    bow.rotation.z = -0.3;
    sphere(root, '#F8E8B8', [-0.43, 0.98, 0.54], [0.09, 0.09, 0.07], 18);
  }
  if (head === 'flower-crown') {
    torus(root, '#6DBD8A', [0, 0.91, 0.02], 0.61, 0.055, [0.2, 0, 0]);
    for (let index = 0; index < 7; index += 1) {
      const angle = Math.PI * (0.12 + index * 0.76 / 6);
      const x = Math.cos(angle) * 0.64;
      const y = 0.91 + Math.sin(angle) * 0.33;
      sphere(root, index % 2 ? '#FFE08A' : '#F6AFCB', [x, y, 0.32], [0.12, 0.12, 0.08], 16);
      sphere(root, '#FFF6D6', [x, y + 0.01, 0.4], [0.045, 0.045, 0.035], 12);
    }
  }
  if (head === 'little-cap') {
    sphere(root, '#5F74C9', [0, 1.08, 0.02], [0.69, 0.28, 0.52], 24);
    const brim = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshStandardMaterial({ color: '#4357AB', roughness: 0.5 }));
    brim.position.set(0, 0.98, 0.43);
    brim.scale.set(0.56, 0.065, 0.24);
    root.add(brim);
  }

  if (equipped.face === 'moon-glasses') {
    torus(root, '#E8C56A', [-0.32, 0.16, 0.77], 0.19, 0.035);
    torus(root, '#E8C56A', [0.32, 0.16, 0.77], 0.19, 0.035);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.035), new THREE.MeshStandardMaterial({ color: '#E8C56A', metalness: 0.5 }));
    bridge.position.set(0, 0.16, 0.78);
    root.add(bridge);
  }
  if (equipped.face === 'pixel-headphones') {
    torus(root, '#5D5BD6', [0, 0.21, 0.04], 0.91, 0.085, [0, 0, 0]);
    sphere(root, '#4D4ACB', [-0.91, 0.14, 0.17], [0.2, 0.27, 0.18], 20);
    sphere(root, '#4D4ACB', [0.91, 0.14, 0.17], [0.2, 0.27, 0.18], 20);
    sphere(root, '#A5A0FF', [-0.94, 0.14, 0.3], [0.09, 0.14, 0.06], 16);
    sphere(root, '#A5A0FF', [0.94, 0.14, 0.3], [0.09, 0.14, 0.06], 16);
  }

  if (equipped.outfit === 'rainbow-scarf') {
    torus(root, '#F5A5CC', [0, -0.36, 0], 0.7, 0.13, [0.08, 0, 0]);
    const tail = sphere(root, '#F5A5CC', [0.43, -0.73, 0.57], [0.16, 0.37, 0.07], 18);
    tail.rotation.z = -0.22;
    sphere(root, '#F9D38A', [0.43, -0.86, 0.635], [0.1, 0.06, 0.025], 14);
  }
  if (equipped.outfit === 'berry-hoodie' || equipped.outfit === 'cloud-sweater') {
    const outfitColor = equipped.outfit === 'berry-hoodie' ? '#B86FBA' : '#DDE8F8';
    torus(root, outfitColor, [0, -0.63, 0.01], 0.68, 0.15, [0, 0, 0]);
    sphere(root, outfitColor, [0, -0.78, 0.53], [0.44, 0.22, 0.1], 20);
    if (equipped.outfit === 'berry-hoodie') {
      sphere(root, '#F6D6F0', [-0.18, -0.75, 0.62], [0.035, 0.13, 0.02], 12);
      sphere(root, '#F6D6F0', [0.18, -0.75, 0.62], [0.035, 0.13, 0.02], 12);
    }
  }

  if (equipped.effect === 'rainbow-wings' || equipped.effect === 'galaxy-wings') {
    const wingColor = equipped.effect === 'galaxy-wings' ? '#5966C9' : '#F29CCB';
    for (const side of [-1, 1]) {
      const wing = sphere(root, wingColor, [side * 0.95, 0.15, -0.36], [0.48, 0.32, 0.13], 24);
      wing.rotation.z = side * -0.42;
      sphere(root, equipped.effect === 'galaxy-wings' ? '#D8C3FF' : '#FFD77F', [side * 1.12, 0.22, -0.23], [0.2, 0.16, 0.1], 16);
    }
  }
  if (equipped.effect === 'sparkle-aura' || equipped.effect === 'starlight-aura') {
    const auraColor = equipped.effect === 'starlight-aura' ? '#F4CF78' : '#C7B5FF';
    torus(root, auraColor, [0, -0.02, 0], 1.18, 0.035, [Math.PI / 2.55, 0.12, 0]);
    for (let index = 0; index < 5; index += 1) {
      const angle = index * Math.PI * 0.4;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.075), new THREE.MeshStandardMaterial({ color: auraColor, metalness: 0.3, roughness: 0.3 }));
      star.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 0.82, 0.35 + (index % 2) * 0.08);
      root.add(star);
    }
  }
  return root;
}

export default function Pookie3DView({ equippedItems, compact = false, onTap }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<THREE.Group | null>(null);
  const dragRef = useRef<{ startX: number; startYaw: number; moved: boolean } | null>(null);
  const autoRotateRef = useRef(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [dragging, setDragging] = useState(false);
  const signature = ['head', 'face', 'outfit', 'effect'].map(slot => equippedItems[slot as keyof EquippedItems] || '').join('|');

  useEffect(() => { autoRotateRef.current = autoRotate; }, [autoRotate]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      setWebglError(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.35 : 1.7));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.05, compact ? 4.65 : 5.1);
    const ambient = new THREE.HemisphereLight('#FFFFFF', '#8A75B5', 2.0);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight('#FFFFFF', 3.0);
    keyLight.position.set(-3, 4, 5);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight('#B5D9FF', 18, 10);
    rimLight.position.set(3, 1, -3);
    scene.add(rimLight);

    const floorShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 48),
      new THREE.MeshBasicMaterial({ color: '#8D76C3', transparent: true, opacity: 0.11 }),
    );
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.scale.set(1.0, 0.38, 1);
    floorShadow.position.y = -1.12;
    scene.add(floorShadow);

    const root = createPookie(Object.fromEntries(['head', 'face', 'outfit', 'effect'].map((slot, index) => [slot, signature.split('|')[index]])) as EquippedItems);
    rootRef.current = root;
    scene.add(root);

    const resize = () => {
      if (!host.isConnected) return;
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(host);
    if (!observer) window.addEventListener('resize', resize);

    let animationFrame = 0;
    const animate = (time: number) => {
      if (autoRotateRef.current && !dragRef.current) root.rotation.y += 0.006;
      root.position.y = Math.sin(time * 0.0016) * 0.035;
      renderer.render(scene, camera);
      animationFrame = window.requestAnimationFrame(animate);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', resize);
      rootRef.current = null;
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => material.dispose());
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, [signature, compact]);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.button !== 0) return;
    dragRef.current = { startX: event.clientX, startYaw: rootRef.current?.rotation.y ?? 0, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 3) drag.moved = true;
    if (drag.moved && rootRef.current) rootRef.current.rotation.y = drag.startYaw + delta * 0.012;
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (!drag.moved) onTap?.();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function resetView() {
    if (rootRef.current) rootRef.current.rotation.y = 0;
    setAutoRotate(false);
  }

  return <div className={'pookie-3d-shell' + (compact ? ' is-compact' : '')}>
    <div
      className={'pookie-3d-stage' + (dragging ? ' is-dragging' : '')}
      ref={mountRef}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={() => { dragRef.current = null; setDragging(false); }}
      onPointerLeave={() => { if (dragRef.current && !dragRef.current.moved) dragRef.current = null; }}
      onPointerMoveCapture={event => { if (dragRef.current && Math.abs(event.clientX - dragRef.current.startX) > 3) setDragging(true); }}
      aria-label="Pookie in 3D. Ziehe nach links oder rechts, um ihn um 360 Grad zu drehen."
    >
      {webglError && <div className="pookie-3d-fallback"><span>💜</span><b>Pookie möchte sich gerade nicht drehen.</b><small>WebGL ist auf diesem Gerät nicht verfügbar.</small></div>}
    </div>
    {!compact && <div className="pookie-3d-controls">
      <span><RotateCw size={13}/> Ziehen zum Drehen</span>
      <button type="button" className={autoRotate ? 'active' : ''} onClick={() => setAutoRotate(value => !value)}><RefreshCw size={13}/>{autoRotate ? 'Drehung stoppen' : '360°-Modus'}</button>
      <button type="button" onClick={resetView}>Zurücksetzen</button>
    </div>}
  </div>;
}
''')

# Make cosmetic state backward-compatible with existing single-slot accessories.
types_path = root / "src/types.ts"
types = types_path.read_text()
types = types.replace(
    "  equippedItem: string;\n  dailyScores: Record<string, number>;",
    "  equippedItem: string;\n  equippedItems?: Partial<Record<'head' | 'face' | 'outfit' | 'effect', string>>;\n  dailyScores: Record<string, number>;"
)
types_path.write_text(types)

community_state_path = root / "src/lib/communityState.ts"
community_state = community_state_path.read_text()
community_state = community_state.replace(
    "  equippedItem: '',\n  dailyScores: {},",
    "  equippedItem: '',\n  equippedItems: {},\n  dailyScores: {},"
)
community_state = community_state.replace(
    "      equippedItem: typeof value.equippedItem === 'string' ? value.equippedItem : '',\n      dailyScores:",
    """      equippedItem: typeof value.equippedItem === 'string' ? value.equippedItem : '',
      equippedItems: value.equippedItems && typeof value.equippedItems === 'object'
        ? value.equippedItems
        : value.equippedItem
          ? (value.equippedItem === 'rainbow-scarf' ? { outfit: value.equippedItem } : { head: value.equippedItem })
          : {},
      dailyScores:"""
)
community_state_path.write_text(community_state)

# Friend request acceptance is moved to a narrowly scoped RPC; requests can be sent, received, cancelled and removed.
friends_path = root / "src/components/FriendsHub.tsx"
friends = friends_path.read_text()
friends = friends.replace(
    "import { Check, Copy, Crown, Plus, RefreshCw, ShieldCheck, UserPlus, Users, X } from 'lucide-react';",
    "import { Check, Copy, Crown, Plus, RefreshCw, ShieldCheck, UserMinus, UserPlus, Users, X } from 'lucide-react';"
)
old_accept = """        const { error } = await supabase.from('friendships').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('id', id);
        if (error) throw error;"""
new_accept = """        const { data: accepted, error } = await supabase.rpc('accept_community_friend_request', { request_id: id });
        if (error) throw error;
        if (!accepted) throw new Error('Diese Anfrage ist nicht mehr offen oder gehört nicht zu deinem Konto.');"""
if old_accept not in friends:
    raise SystemExit("Friend acceptance update anchor not found")
friends = friends.replace(old_accept, new_accept)
anchor = """  async function copyCode() {"""
remove_function = """  async function removeFriend(id: string) {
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

"""
if anchor not in friends:
    raise SystemExit("Friends copy function anchor not found")
friends = friends.replace(anchor, remove_function + anchor)
friends = friends.replace(
    "if (!user) { setUserId(''); setAuthChecked(true); return; }",
    "if (!user) { setUserId(''); setMyProfile(null); setFriendships([]); setProfiles({}); setScores([]); setAuthChecked(true); return; }"
)
friends = friends.replace(
    """      <h3 className="friends-subheading">Deine Freundesliste</h3>""",
    """      <h3 className="friends-subheading">Gesendete Anfragen</h3>
      {friendships.filter(item => item.status === 'pending' && item.requester_id === userId).length
        ? friendships.filter(item => item.status === 'pending' && item.requester_id === userId).map(item => <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[item.addressee_id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[item.addressee_id]?.display_name || 'Pookie'}</b><small>Anfrage gesendet · wartet auf Antwort</small></div><button className="secondary-button" disabled={busy} onClick={() => void answerRequest(item.id, false)}><X size={14}/> Zurückziehen</button></div>)
        : <p className="community-soft-note">Du hast keine offenen gesendeten Anfragen.</p>}
      <h3 className="friends-subheading">Deine Freundesliste</h3>"""
)
old_friend_row = """return <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[id]?.display_name || 'Freund'}</b><small>Verbunden</small></div></div>;"""
new_friend_row = """return <div className="friend-row" key={item.id}><div className="friend-avatar">{(profiles[id]?.display_name || 'F').slice(0,1).toUpperCase()}</div><div><b>{profiles[id]?.display_name || 'Freund'}</b><small>Verbunden · Score wird nur mit dir geteilt</small></div><button className="secondary-button friend-remove-button" disabled={busy} onClick={() => void removeFriend(item.id)}><UserMinus size={14}/> Entfernen</button></div>;"""
if old_friend_row not in friends:
    raise SystemExit("Accepted friend row anchor not found")
friends = friends.replace(old_friend_row, new_friend_row)
friends_path.write_text(friends)

# Add 3D stage, wardrobe, shop, and responsive inventory styling.
styles_path = root / "src/styles.css"
styles_path.write_text(styles_path.read_text() + r'''

/* Pookie 3D wardrobe and cosmetic collection. */
.pookie-3d-shell{width:100%;min-width:0;display:grid;gap:8px}
.pookie-3d-stage{position:relative;width:100%;height:390px;overflow:hidden;border:1px solid color-mix(in srgb,var(--purple) 18%,var(--line));border-radius:20px;background:radial-gradient(ellipse at 50% 40%,color-mix(in srgb,#C4B5FD 30%,var(--surface)),var(--surface) 66%);cursor:grab;touch-action:pan-y;user-select:none}
.pookie-3d-stage.is-dragging{cursor:grabbing}
.pookie-3d-stage canvas{width:100%;height:100%;outline:none}
.pookie-3d-shell.is-compact .pookie-3d-stage{height:190px;border:0;background:transparent;overflow:visible}
.pookie-3d-controls{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px}
.pookie-3d-controls>span{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:10px;margin-right:5px}
.pookie-3d-controls button{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:7px 10px;border:1px solid var(--line);border-radius:9px;background:var(--surface);color:var(--text);font-size:10px;font-weight:700}
.pookie-3d-controls button.active{border-color:var(--purple);background:var(--purple-soft);color:var(--purple)}
.pookie-3d-fallback{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;gap:7px;color:var(--muted);font-size:11px;text-align:center}
.pookie-3d-fallback span{font-size:38px}
.pookie-3d-fallback b{color:var(--text)}
.community-mascot-stage .pookie-3d-shell{width:100%;max-width:230px;justify-self:center}
.community-mascot-stage .pookie-3d-stage{height:185px;cursor:grab}
.pookie-wardrobe-card{display:grid;gap:14px}
.pookie-wardrobe-layout{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(260px,.95fr);align-items:start;gap:16px}
.pookie-wardrobe-stage{display:grid;gap:8px;min-width:0}
.pookie-wardrobe-stage .pookie-3d-stage{height:430px}
.pookie-wardrobe-hint{color:var(--muted);font-size:10px;text-align:center}
.pookie-wardrobe-inventory{min-width:0;padding:13px;border:1px solid var(--line);border-radius:15px;background:var(--bg)}
.pookie-wardrobe-filters{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.pookie-wardrobe-filters button{border:1px solid var(--line);border-radius:99px;background:var(--surface);color:var(--muted);padding:7px 10px;font-size:9px;font-weight:800}
.pookie-wardrobe-filters button.active{border-color:var(--purple);background:var(--purple-soft);color:var(--purple)}
.pookie-wardrobe-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.pookie-wardrobe-item{display:grid;justify-items:start;gap:5px;min-width:0;padding:11px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--text);text-align:left}
.pookie-wardrobe-item.is-equipped{border-color:var(--purple);background:var(--purple-soft)}
.pookie-wardrobe-item>span{font-size:25px}
.pookie-wardrobe-item>b{font-size:10px}
.pookie-wardrobe-item>small{font-size:9px;color:var(--muted)}
.pookie-wardrobe-empty{grid-column:1/-1;display:grid;justify-items:center;gap:8px;padding:24px 12px;color:var(--muted);text-align:center}
.pookie-wardrobe-empty b{color:var(--text);font-size:12px}
.pookie-wardrobe-empty span{max-width:220px;font-size:10px;line-height:1.5}
.pookie-shop-feature{display:grid;grid-template-columns:150px minmax(0,1fr);align-items:center;gap:14px;padding:12px;border:1px solid var(--line);border-radius:15px;background:var(--bg)}
.pookie-shop-feature>div:last-child{display:grid;justify-items:start;gap:7px}
.pookie-shop-feature b{font-size:12px}
.pookie-shop-feature span{color:var(--muted);font-size:10px;line-height:1.5}
.pookie-shop-feature .secondary-button{min-height:32px;padding:7px 10px;font-size:10px}
.pookie-shop-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:8px}
.pookie-shop-item{position:relative}
.pookie-shop-item.is-locked{opacity:.82}
.pookie-shop-slot{color:var(--muted);font-size:8px;font-weight:900;text-transform:uppercase;letter-spacing:.6px}
.pookie-shop-item button:disabled{opacity:.55;cursor:not-allowed}
.friend-remove-button{margin-left:auto;white-space:nowrap}
@media(max-width:850px){
  .pookie-shop-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pookie-wardrobe-layout{grid-template-columns:minmax(0,1fr)}
  .pookie-wardrobe-stage .pookie-3d-stage{height:360px}
}
@media(max-width:640px){
  .pookie-3d-stage{height:330px}
  .community-mascot-stage .pookie-3d-stage{height:180px}
  .pookie-wardrobe-stage .pookie-3d-stage{height:330px}
  .pookie-wardrobe-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pookie-shop-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pookie-shop-feature{grid-template-columns:105px minmax(0,1fr)}
  .pookie-shop-feature .pookie-3d-stage{height:150px}
  .pookie-3d-controls{gap:5px}
  .pookie-3d-controls button{font-size:9px;padding:7px 8px}
  .friend-remove-button{margin-left:0}
}
@media(prefers-reduced-motion:reduce){
  .pookie-3d-stage{scroll-behavior:auto}
}
''')

# Include the additional community hardening migration in the generated Android/web source package.
hardening_source = Path(__file__).resolve().parent.parent / "supabase/migrations/20261211_community_social_hardening.sql"
hardening_target = root / "supabase/migrations/20261211_community_social_hardening.sql"
hardening_target.parent.mkdir(parents=True, exist_ok=True)
hardening_target.write_text(hardening_source.read_text())


# Pookalories 0.10.0: responsive mobile layout and Google AI Studio onboarding.
app = app_path.read_text()
app = replace_once(app, "Activity, Apple, ArrowDownToLine, BookOpen, Bot, ChefHat,", "Activity, Apple, ArrowDownToLine, BookOpen, Bot, Camera, ChefHat,", "quick launcher camera icon import")
app = replace_once(app, "Menu, Moon, Plus, RefreshCw, ScanBarcode, Search, Settings, Sparkles, Star, Sun, Trash2,", "Menu, Mic, Moon, Plus, RefreshCw, ScanBarcode, Search, Settings, Sparkles, Star, Sun, Trash2,", "quick launcher microphone icon import")
app = replace_once(app, "type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'training' | 'ai' | 'settings' | 'calculator' | 'mascot' | 'friends';", "type Page = 'dashboard' | 'diary' | 'recipes' | 'foods' | 'progress' | 'training' | 'ai' | 'settings' | 'calculator' | 'mascot' | 'friends' | 'meal-detail';", "meal detail page type")
app = replace_once(app, "const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Activity', training: 'Trainingsplan', ai: 'Pookie AI', settings: 'Einstellungen', calculator: 'Kalorienbedarf', mascot: 'Pookie & Aufgaben', friends: 'Freunde' };", "const pageTitles: Record<Page, string> = { dashboard: 'Dashboard', diary: 'Tagebuch', recipes: 'Rezeptideen', foods: 'Lebensmittel', progress: 'Activity', training: 'Trainingsplan', ai: 'Pookie AI', settings: 'Einstellungen', calculator: 'Kalorienbedarf', mascot: 'Pookie & Aufgaben', friends: 'Freunde', 'meal-detail': 'Mahlzeit im Überblick' };", "meal detail page title")
app = replace_once(app, "  const [meal, setMeal] = useState<MealType>('Frühstück');\n", "  const [meal, setMeal] = useState<MealType>('Frühstück');\n  const [selectedMeal, setSelectedMeal] = useState<MealType>('Frühstück');\n", "selected meal state")
app = replace_once(app, "  const [selectedMeal, setSelectedMeal] = useState<MealType>('Frühstück');\n", "  const [selectedMeal, setSelectedMeal] = useState<MealType>('Frühstück');\n  useEffect(() => { setSelectedMeal(meal); }, [meal]);\n", "synchronize selected meal with diary selector")
app = replace_once(app, "  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);\n", "  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);\n  const [quickActionsOpen, setQuickActionsOpen] = useState(false);\n  const [pendingCaptureAction, setPendingCaptureAction] = useState<'photo' | 'voice' | 'barcode' | null>(null);\n", "global quick launcher state")
launcher_logic = """  function launchQuickAction(action: 'meal' | 'photo' | 'voice' | 'barcode' | 'food') {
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

"""
app = replace_once(app, "  const navItems: { id: Page; label: string; icon: typeof House }[] = [\n", launcher_logic + "  const navItems: { id: Page; label: string; icon: typeof House }[] = [\n", "quick launcher actions")
dashboard_line = next((line for line in app.splitlines() if "{page === 'dashboard' && <Dashboard" in line), None)
if not dashboard_line: raise SystemExit("Dashboard render line not found")
new_dashboard_line = dashboard_line.replace(" onQuickAdd={() => setPage('diary')}", " onQuickAdd={() => setPage('diary')} onOpenMeal={(mealType) => { setSelectedMeal(mealType); setPage('meal-detail'); }}", 1)
if new_dashboard_line == dashboard_line: raise SystemExit("Dashboard callback anchor not found")
detail_render = """      {page === 'meal-detail' && <MealDetailPage meal={selectedMeal} selectedDate={selectedDate} entries={entries.filter(entry => entry.meal === selectedMeal)} onBack={() => setPage('dashboard')} onAddDescribed={() => { setMeal(selectedMeal); setMealDescription(''); setPage('diary'); }} onAddFood={() => { setMeal(selectedMeal); setSearchText(''); setPage('foods'); }} onDelete={deleteEntry}/>}"""
app = replace_once(app, dashboard_line, new_dashboard_line + "\n" + detail_render, "dashboard and meal detail render")
meal_detail_component = """function MealDetailPage({ meal, selectedDate, entries, onBack, onAddDescribed, onAddFood, onDelete }: {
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

"""
app = replace_once(app, "function Stat({ value, label }", meal_detail_component + "function Stat({ value, label }", "meal detail component")
app = replace_once(app, "function Dashboard({ profile, totals, entries, water, waterBottles, onNavigate, onAddWater, onQuickAdd, recipes, recipesLoading, recipesError, onRecipes, onUseRecipe }: {", "function Dashboard({ profile, totals, entries, water, waterBottles, onNavigate, onAddWater, onQuickAdd, onOpenMeal, recipes, recipesLoading, recipesError, onRecipes, onUseRecipe }: {", "dashboard callback props signature")
app = replace_once(app, "onQuickAdd: () => void; recipes: RecipeIdea[];", "onQuickAdd: () => void; onOpenMeal: (meal: MealType) => void; recipes: RecipeIdea[];", "dashboard callback props type")
if 'className="meal-row meal-row-button"' not in app:
    meal_row_pattern = __import__('re').compile(r'return <div className="meal-row" key={meal}>.*</b></div>;')
    def convert_meal_row(match):
        row = match.group(0)
        row = row.replace(
            'return <div className="meal-row" key={meal}>',
            'return <button type="button" className="meal-row meal-row-button" key={meal} onClick={() => onOpenMeal(meal)} aria-label={meal + " öffnen"}>',
            1,
        )
        if not row.endswith('</b></div>;'):
            raise SystemExit("Dashboard meal row: unexpected original closing markup")
        return row[:-len('</b></div>;')] + '</b><ChevronRight size={16} className="meal-row-chevron"/></button>;'
    app, meal_row_count = meal_row_pattern.subn(convert_meal_row, app)
    if meal_row_count != 1:
        raise SystemExit(f"Dashboard meal row: expected 1 replacement, found {meal_row_count}")
app = replace_once(app, "<textarea className=\"meal-description-input\" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder=\"z. B. Skyr mit Banane und dazu 2x Babybell\" aria-label=\"Mahlzeit beschreiben\"/>", "<textarea className=\"meal-description-input\" rows={3} value={mealDescription} onChange={e => setMealDescription(e.target.value)} placeholder=\"Beschreibe dein Essen, z. B. Skyr mit Banane und 2 Babybel …\" aria-label=\"Mahlzeit beschreiben\"/>{!mealDescription.trim() && !photoPreview && <small className=\"input-guidance\">Bitte gib eine Essensbeschreibung in das Textfeld ein – oder nutze Foto bzw. Diktat.</small>}", "meal description empty input hint")
app = replace_once(app, "<div className=\"search-line\"><div className=\"input-with-icon\"><Search size={17}/><input value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={e => e.key === 'Enter' && onSearch()} placeholder=\"z. B. Skyr, Banane, Haferflocken\"/></div><button className=\"primary-button\" onClick={onSearch} disabled={searching}>{searching ? 'Suche …' : 'Suchen'}</button></div>", "<div className=\"search-line\"><div className=\"input-with-icon\"><Search size={17}/><input value={searchText} onChange={e => setSearchText(e.target.value)} onKeyDown={e => e.key === 'Enter' && onSearch()} placeholder=\"z. B. Skyr, Banane, Haferflocken\" aria-label=\"Lebensmittel suchen\"/></div><button className=\"primary-button\" onClick={onSearch} disabled={searching}>{searching ? 'Suche …' : 'Suchen'}</button></div>{!searchText.trim() && <small className=\"input-guidance\">Bitte gib einen Lebensmittel- oder Produktnamen in das Textfeld ein.</small>}", "food search empty hint")
app = replace_once(app, "<div className=\"barcode-line\"><div className=\"input-with-icon\"><ScanBarcode size={17}/><input value={barcode} onChange={e => setBarcode(e.target.value)} onKeyDown={e => e.key === 'Enter' && onBarcode()} inputMode=\"numeric\" placeholder=\"Barcode / EAN eingeben\"/></div><button className=\"secondary-button\" onClick={onBarcode} disabled={searching}>Barcode suchen</button><BarcodeScannerButton onDetected={onScanBarcode} label=\"Kamera scannen\" className=\"secondary-button\"/></div>", "<div className=\"barcode-line\"><div className=\"input-with-icon\"><ScanBarcode size={17}/><input value={barcode} onChange={e => setBarcode(e.target.value)} onKeyDown={e => e.key === 'Enter' && onBarcode()} inputMode=\"numeric\" placeholder=\"Barcode / EAN eingeben\" aria-label=\"Barcode eingeben\"/></div><button className=\"secondary-button\" onClick={onBarcode} disabled={searching}>Barcode suchen</button><BarcodeScannerButton onDetected={onScanBarcode} label=\"Kamera scannen\" className=\"secondary-button\"/></div>{!barcode.trim() && <small className=\"input-guidance\">Bitte gib eine EAN in das Barcode-Textfeld ein oder scanne sie mit der Kamera.</small>}", "barcode empty hint")
app = replace_once(app, "<div className=\"weight-input-line\"><div className=\"input-with-icon\"><Weight size={17}/><input value={weightInput} onChange={e => setWeightInput(e.target.value)} type=\"text\" inputMode=\"decimal\" placeholder=\"z. B. 75,5\"/></div><span>kg</span><button className=\"primary-button\" onClick={onAddWeight}>Speichern</button></div>", "<div className=\"weight-input-line\"><div className=\"input-with-icon\"><Weight size={17}/><input value={weightInput} onChange={e => setWeightInput(e.target.value)} type=\"text\" inputMode=\"decimal\" placeholder=\"Gewicht in kg, z. B. 75,5\" aria-label=\"Körpergewicht in Kilogramm\"/></div><span>kg</span><button className=\"primary-button\" onClick={onAddWeight}>Speichern</button></div>{!weightInput.trim() && <small className=\"input-guidance\">Bitte trage dein Gewicht in das Textfeld ein, bevor du speicherst.</small>}", "weight empty input hint")
app = replace_once(app, "<input value={fitnessSearch} onChange={event => setFitnessSearch(event.target.value)} placeholder=\"z. B. Kniebeuge, Bankdrücken, Plank …\" aria-label=\"Übung in der globalen Datenbank suchen\"/>", "<input value={fitnessSearch} onChange={event => setFitnessSearch(event.target.value)} placeholder=\"Übungsnamen eingeben, z. B. Kniebeuge …\" aria-label=\"Übung in der globalen Datenbank suchen\"/>", "fitness search placeholder")
app = replace_once(app, "<button type=\"submit\" className=\"primary-button\" disabled={fitnessSearching || fitnessSearch.trim().length < 2}><Search size={15}/>{fitnessSearching ? 'Suche …' : 'Übungen suchen'}</button>", "<button type=\"submit\" className=\"primary-button\" disabled={fitnessSearching || fitnessSearch.trim().length < 2}><Search size={15}/>{fitnessSearching ? 'Suche …' : 'Übungen suchen'}</button>{fitnessSearch.trim().length < 2 && <small className=\"input-guidance\">Bitte gib mindestens zwei Zeichen in das Übungs-Textfeld ein.</small>}", "fitness search empty input hint")
app = replace_once(app, "<input value={input} onChange={e => setInput(e.target.value)} placeholder=\"Schreib Pookie eine Nachricht …\"/><button className=\"primary-button\" disabled={!input.trim() || busy}><Sparkles size={16}/> Senden</button>", "<input value={input} onChange={e => setInput(e.target.value)} placeholder=\"Gib deine Frage an Pookie ein …\" aria-label=\"Nachricht an Pookie\"/><button className=\"primary-button\" disabled={!input.trim() || busy}><Sparkles size={16}/> Senden</button>{!input.trim() && <small className=\"input-guidance\">Bitte gib zuerst eine Nachricht in das Textfeld ein.</small>}", "Pookie AI input hint")

fab_markup = """    {quickActionsOpen && <button className="quick-launcher-scrim" aria-label="Schnellmenü schließen" onClick={() => setQuickActionsOpen(false)}/>}
    <div className={'quick-launcher ' + (quickActionsOpen ? 'is-open' : '')}>
      {quickActionsOpen && <div className="quick-launcher-menu" role="menu" aria-label="Schnellaktionen">
        <button type="button" role="menuitem" onClick={() => launchQuickAction('meal')}><Utensils size={17}/><span><b>Mahlzeit tracken</b><small>Beschreibung und Nährwerte</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('photo')}><Camera size={17}/><span><b>Foto aufnehmen</b><small>Essen fotografieren</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('voice')}><Mic size={17}/><span><b>Diktieren</b><small>Mahlzeit ins Mikrofon sprechen</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('barcode')}><ScanBarcode size={17}/><span><b>Barcode scannen</b><small>Produkt direkt erkennen</small></span></button>
        <button type="button" role="menuitem" onClick={() => launchQuickAction('food')}><Search size={17}/><span><b>Lebensmittel suchen</b><small>Produktsuche öffnen</small></span></button>
      </div>}
      <button type="button" className="quick-launcher-toggle" aria-label={quickActionsOpen ? 'Schnellaktionen schließen' : 'Schnellaktionen öffnen'} aria-expanded={quickActionsOpen} onClick={() => setQuickActionsOpen(value => !value)}>{quickActionsOpen ? <X size={23}/> : <Plus size={24}/>}</button>
    </div>
"""
app = replace_once(app, "    {selectedFood && <FoodModal", fab_markup + "    {selectedFood && <FoodModal", "global quick action popout")
app_path.write_text(app)

capture_path = root / "src/components/MealCaptureTools.tsx"
capture = capture_path.read_text()
capture = replace_once(capture, "  useEffect(() => {\n    if (!webActive || Capacitor.isNativePlatform()) return;", """  useEffect(() => {
    const handleQuickAction = (event: Event) => {
      if ((event as CustomEvent<string>).detail === 'barcode') void start();
    };
    window.addEventListener('pookalories:quick-action', handleQuickAction);
    return () => window.removeEventListener('pookalories:quick-action', handleQuickAction);
  }, []);

  useEffect(() => {
    if (!webActive || Capacitor.isNativePlatform()) return;""", "barcode scanner quick launch event")
capture = replace_once(capture, "  useEffect(() => () => {\n    try { webRecognition.current?.stop(); } catch { /* ignore */ }", """  useEffect(() => {
    const handleQuickAction = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      if (action === 'photo') fileInput.current?.click();
      if (action === 'voice') void (listening ? stopDictation() : startDictation());
    };
    window.addEventListener('pookalories:quick-action', handleQuickAction);
    return () => window.removeEventListener('pookalories:quick-action', handleQuickAction);
  }, [listening, currentText]);

  useEffect(() => () => {
    try { webRecognition.current?.stop(); } catch { /* ignore */ }""", "photo and voice quick launch events")
capture = replace_once(capture, '<input type="file" accept="image/*" capture="environment" onChange={handlePhotoChange}/>', '<input ref={fileInput} type="file" accept="image/*" capture="environment" onChange={handlePhotoChange}/>', "photo picker input ref")
capture_path.write_text(capture)

styles_path.write_text(styles_path.read_text() + r'''
/* 0.9.9 interaction polish: meal drill-down, global quick launcher and form hints. */
.meal-row-button{width:100%;text-align:left;background:var(--surface);color:var(--text);cursor:pointer;transition:transform .16s ease,border-color .16s ease,background .16s ease}
.meal-row-button:hover{border-color:var(--purple2);background:var(--bg);transform:translateY(-1px)}
.meal-row-button:active{transform:scale(.985)}
.meal-row-chevron{color:var(--muted);flex-shrink:0}
.meal-detail-page{gap:15px}
.meal-detail-back{justify-self:start}
.meal-detail-heading{display:flex;align-items:center;justify-content:space-between;gap:14px}
.meal-detail-heading h2{font-size:23px;margin:6px 0 3px;letter-spacing:-.6px}
.meal-detail-heading p{margin:0;color:var(--muted);font-size:11px}
.meal-detail-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:15px;background:var(--purple-soft);color:var(--purple);flex-shrink:0}
.meal-detail-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-top:18px}
.meal-detail-stats>div{display:grid;gap:5px;padding:12px 10px;border-radius:12px;background:var(--bg);min-width:0}
.meal-detail-stats span{font-size:9px;color:var(--muted)}
.meal-detail-stats b{font-size:13px;overflow-wrap:anywhere}
.meal-detail-list{display:grid;gap:8px}
.meal-detail-entry{display:flex;align-items:center;gap:10px;padding:12px;border:1px solid var(--line);border-radius:12px;min-width:0}
.meal-detail-entry-copy{display:grid;gap:4px;flex:1;min-width:0}
.meal-detail-entry-copy b{font-size:12px}
.meal-detail-entry-copy span,.meal-detail-entry-copy small{font-size:10px;color:var(--muted);line-height:1.45}
.meal-detail-actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:14px}
.meal-detail-actions button{flex:1 1 190px;justify-content:center}
.input-guidance{display:block;color:var(--muted);font-size:10px;line-height:1.45;margin:5px 0 2px}
.quick-launcher{position:fixed;right:clamp(18px,4vw,36px);bottom:28px;z-index:42;display:grid;justify-items:end;gap:12px}
.quick-launcher-toggle{width:58px;height:58px;border:0;border-radius:19px;background:linear-gradient(145deg,#a78bfa,#7c3aed);color:white;display:grid;place-items:center;box-shadow:0 10px 28px rgba(91,55,160,.32);cursor:pointer;transition:transform .2s ease,box-shadow .2s ease}
.quick-launcher-toggle:hover{transform:translateY(-2px) scale(1.03);box-shadow:0 14px 32px rgba(91,55,160,.4)}
.quick-launcher-toggle:active{transform:scale(.93)}
.quick-launcher-menu{width:min(290px,calc(100vw - 32px));display:grid;gap:5px;padding:9px;border:1px solid var(--line);border-radius:18px;background:var(--surface);box-shadow:0 18px 48px rgba(35,25,55,.2);animation:quick-launcher-in .17s ease-out}
.quick-launcher-menu>button{display:flex;align-items:center;gap:12px;width:100%;border:0;border-radius:12px;padding:10px 11px;background:transparent;color:var(--text);text-align:left;cursor:pointer}
.quick-launcher-menu>button:hover{background:var(--purple-soft);color:var(--purple)}
.quick-launcher-menu>button>svg{flex-shrink:0;color:var(--purple)}
.quick-launcher-menu>button span{display:grid;gap:2px;min-width:0}
.quick-launcher-menu>button b{font-size:11px}
.quick-launcher-menu>button small{font-size:9px;color:var(--muted)}
.quick-launcher-scrim{position:fixed;inset:0;z-index:41;border:0;background:rgba(22,16,34,.10)}
@keyframes quick-launcher-in{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
@media(max-width:820px){.quick-launcher{right:18px;bottom:calc(82px + env(safe-area-inset-bottom))}.quick-launcher-toggle{width:54px;height:54px;border-radius:18px}}
@media(max-width:570px){.meal-detail-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.meal-detail-heading h2{font-size:20px}.meal-detail-actions{display:grid}.meal-detail-actions button{width:100%}.quick-launcher{right:14px;bottom:calc(78px + env(safe-area-inset-bottom))}.quick-launcher-menu{width:min(270px,calc(100vw - 28px))}}
@media(prefers-reduced-motion:reduce){.quick-launcher-menu{animation:none}.meal-row-button,.quick-launcher-toggle{transition:none}}
''')

print('Applied Pookalories 0.9.9 with dashboard meal details, global quick actions, input guidance and responsive interaction polish.')


# Friend-code input also explains what is required before a request can be sent.
friends_path = root / "src/components/FriendsHub.tsx"
friends = friends_path.read_text()
friends = replace_once(
    friends,
    '<form onSubmit={addFriend}><input value={friendCodeInput} onChange={event => setFriendCodeInput(event.target.value.toUpperCase())} placeholder="10-stelliger Freundescode" maxLength={10}/><button className="primary-button" type="submit" disabled={busy || friendCodeInput.trim().length !== 10}><Plus size={15}/> Anfrage senden</button></form>',
    '<form onSubmit={addFriend}><input required value={friendCodeInput} onChange={event => setFriendCodeInput(event.target.value.toUpperCase())} placeholder="10-stelligen Freundescode eingeben" maxLength={10} aria-label="Freundescode"/><button className="primary-button" type="submit" disabled={busy || friendCodeInput.trim().length !== 10}><Plus size={15}/> Anfrage senden</button></form>{friendCodeInput.trim().length !== 10 && <small className="input-guidance">Bitte gib den vollständigen 10-stelligen Freundescode in das Textfeld ein.</small>}',
    "friend code input guidance",
)
friends_path.write_text(friends)

# 0.10.0: robust viewport containment and responsive layouts for narrow phones.
styles_path.write_text(styles_path.read_text() + r'''

/* 0.10.0 mobile viewport hardening: prevent cards, grids and controls from overflowing. */
html,body,#root{width:100%;min-width:0;max-width:100%;overflow-x:clip}
body{min-width:0}
.app-shell,.main-area,.page-content,.dashboard-grid,.dashboard-left,.dashboard-right{min-width:0}
.main-area{width:100%;max-width:100%;overflow-x:clip}
.page-content,.dashboard-grid,.dashboard-left,.dashboard-right{max-width:100%}
.page-content>*,.dashboard-grid>*,.dashboard-left>*,.dashboard-right>*,.card{min-width:0}
img,video,canvas{max-width:100%}
button,input,textarea,select{max-width:100%}
.entry-screen{width:100%;max-width:100%;min-width:0;overflow-x:clip}
.entry-layout,.entry-auth-panel,.auth-card{width:100%;min-width:0;max-width:100%}
.gemini-key-setup{display:grid;gap:9px;padding:12px;border:1px solid var(--line);border-radius:13px;background:var(--bg)}
.gemini-key-setup>div{display:grid;gap:4px}
.gemini-key-setup b{font-size:11px}
.gemini-key-setup p,.gemini-key-setup small{margin:0;color:var(--muted);font-size:10px;line-height:1.55}
.gemini-key-setup a{display:flex;align-items:center;justify-content:center;gap:7px;min-height:42px;padding:9px 12px;border:1px solid color-mix(in srgb,var(--purple) 35%,var(--line));border-radius:10px;background:var(--purple-soft);color:var(--purple);font-size:11px;font-weight:800;text-decoration:none}
.gemini-key-setup a:hover{filter:brightness(.98)}
@media(max-width:820px){
 .main-area{padding-left:clamp(10px,3vw,18px);padding-right:clamp(10px,3vw,18px)}
 .topbar{min-width:0;gap:8px}
 .heading-wrap{flex:1;min-width:0;gap:8px}
 .heading-wrap>div{min-width:0}
 .top-actions{flex:0 0 auto;gap:6px}
 .topbar h1{font-size:clamp(17px,4.6vw,22px);overflow-wrap:anywhere}
 .topbar p{overflow-wrap:anywhere}
 .dashboard-grid{grid-template-columns:minmax(0,1fr)}
 .community-hero{grid-template-columns:minmax(0,1fr);gap:12px;padding:clamp(15px,4vw,22px)}
 .community-mascot-stage{min-height:145px}
 .friends-header{align-items:flex-start;flex-wrap:wrap}
 .friends-header .outline-action{margin-left:auto}
 .friends-code-card{align-items:stretch;flex-direction:column}
 .friends-code-card .primary-button{width:100%}
 .friends-add-card form{flex-direction:column}
 .friends-add-card form .primary-button{width:100%}
 .friend-row{flex-wrap:wrap}
 .friend-row>div:not(.friend-avatar){flex:1 1 calc(100% - 55px)}
 .friend-row button{margin-left:42px}
 .pookie-shop-feature{grid-template-columns:minmax(0,100px) minmax(0,1fr)}
 .quick-launcher{max-width:calc(100vw - 20px)}
 .quick-launcher-menu{max-height:calc(100dvh - 120px - env(safe-area-inset-bottom));overflow-y:auto}
}
@media(max-width:640px){
 .main-area{padding-left:10px;padding-right:10px}
 .page-content{width:100%;gap:12px}
 .card{padding:13px;border-radius:15px}
 .card-header{align-items:flex-start;flex-wrap:wrap}
 .search-line,.barcode-line,.weight-input-line{width:100%;min-width:0;flex-wrap:wrap}
 .search-line .primary-button,.barcode-line .secondary-button,.weight-input-line .primary-button{width:100%;margin-left:0}
 .week-calendar{padding:12px 9px}
 .week-day-strip{gap:3px}
 .week-day{min-width:0;padding-left:1px;padding-right:1px}
 .week-day span{font-size:clamp(7px,2.1vw,9px);overflow-wrap:anywhere}
 .week-day b{font-size:clamp(14px,4vw,16px)}
 .summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .recipe-grid{grid-template-columns:minmax(0,1fr)}
 .fitness-search-line{grid-template-columns:minmax(0,1fr)}
 .fitness-search-line .primary-button{width:100%}
 .friends-code-card h3{font-size:clamp(18px,5vw,25px);letter-spacing:clamp(1px,1vw,3px);overflow-wrap:anywhere}
 .friends-rank-row{grid-template-columns:28px minmax(0,1fr) auto;gap:7px}
 .friends-rank-row>div,.friends-rank-row strong{min-width:0;overflow-wrap:anywhere}
 .community-hero-stats{gap:12px 18px}
 .community-hero-copy h2{font-size:clamp(22px,6vw,30px);overflow-wrap:anywhere}
 .pookie-shop-feature{grid-template-columns:minmax(0,82px) minmax(0,1fr);gap:9px;padding:9px}
 .quick-launcher{right:10px;bottom:calc(74px + env(safe-area-inset-bottom))}
 .quick-launcher-menu{width:min(270px,calc(100vw - 20px))}
 .auth-card{padding:15px}
 .auth-form .primary-button,.google-auth,.guest-continue-button{width:100%;white-space:normal}
 .gemini-key-setup{padding:10px}
}
@media(max-width:370px){
 .main-area{padding-left:8px;padding-right:8px}
 .card{padding:11px}
 .topbar h1{font-size:16px}
 .mobile-nav button{font-size:8px}
 .week-day-strip{gap:2px}
 .week-day span{font-size:7px}
 .meal-detail-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(prefers-reduced-motion:reduce){.gemini-key-setup a{transition:none}}
''')

print('Applied Pookalories 0.10.0 with mobile viewport hardening, Google AI Studio onboarding and existing app features.')


# 0.10.1: three-stage account and Gemini onboarding.
# The API key remains on this device; it is never added to the cloud profile payload.
app = app_path.read_text()
app = replace_once(app, "Check, CheckCircle2, ChevronLeft", "Check, CheckCircle2, ShieldCheck, ChevronLeft", "Gemini onboarding shield icon")
app = replace_once(
    app,
    "const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated'>('checking');",
    "const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated' | 'gemini-create' | 'gemini-key'>('checking');\n  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');\n  const [geminiKeyError, setGeminiKeyError] = useState('');",
    "Gemini onboarding state",
)
app = replace_once(
    app,
    "setEntryMode(authData.session?.user ? 'authenticated' : 'welcome');",
    "setEntryMode(authData.session?.user ? (getAiApiKey() ? 'authenticated' : 'gemini-create') : 'welcome');",
    "resume Gemini onboarding for signed-in accounts",
)
app = replace_once(
    app,
    "setEntryMode('authenticated');",
    "setEntryMode(getAiApiKey() ? 'authenticated' : 'gemini-create');",
    "route new sign-ins to Gemini onboarding",
)
onboarding = r'''  if (entryMode === 'gemini-create') return <div className="entry-screen gemini-onboarding-screen">
    <div className="entry-brand"><div className="brand-mark">p.</div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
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
    <div className="entry-brand"><div className="brand-mark">p.</div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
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
        <form className="gemini-key-form" onSubmit={event => {
          event.preventDefault();
          try {
            setAiApiKey(geminiKeyDraft);
            setGeminiKeyDraft('');
            setGeminiKeyError('');
            setEntryMode('authenticated');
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

'''
marker = '  return <div className="app-shell">'
if marker not in app:
    raise SystemExit('App shell render marker missing')
app = app.replace(marker, onboarding + marker, 1)
app_path.write_text(app);

# Remove the old inline Gemini onboarding card from the account login panel.
auth_path = root / "src/components/AuthPanel.tsx"
auth = auth_path.read_text()
auth = replace_once(auth, "import { ExternalLink, Sparkles } from 'lucide-react';\n", "", "remove old inline Gemini icons")
auth = replace_once(
    auth,
    """      {variant === 'welcome' && <div className="gemini-key-setup">
        <div><b>Gemini für Pookalories aktivieren</b><p>Hol dir deinen persönlichen API-Key direkt bei Google AI Studio. Anschließend kannst du ihn unter Einstellungen beim persönlichen Google-Gemini-Zugang einfügen.</p></div>
        <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer"><Sparkles size={15}/> Gemini-Key holen <ExternalLink size={13}/></a>
        <small>Google erstellt den Schlüssel für deinen Google-Account. Pookalories kann ihn nicht automatisch aus deinem Google-Login auslesen.</small>
      </div>}
""",
    "",
    "move Gemini onboarding out of login panel",
)
auth_path.write_text(auth);

# Responsive, dedicated onboarding screens for narrow mobile displays.
styles_path.write_text(styles_path.read_text() + r'''
/* 0.10.1: dedicated, mobile-first Gemini onboarding screens. */
.gemini-onboarding-screen{padding:22px clamp(12px,4vw,30px) calc(20px + env(safe-area-inset-bottom))}
.gemini-onboarding-layout{width:min(960px,100%);margin:clamp(18px,5vh,52px) auto 24px;display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,430px);gap:clamp(18px,4vw,54px);align-items:center}
.gemini-onboarding-intro{min-width:0;display:grid;align-content:center;gap:13px}
.gemini-onboarding-intro h1{font-size:clamp(28px,4vw,44px);line-height:1.08;letter-spacing:-1.3px;margin:0;max-width:560px}
.gemini-onboarding-intro>p{font-size:14px;line-height:1.7;color:var(--muted);max-width:540px;margin:0}
.gemini-onboarding-benefits{display:grid;gap:11px;margin-top:8px}
.gemini-onboarding-benefits>div{display:flex;align-items:flex-start;gap:9px;color:var(--muted);font-size:12px;line-height:1.5}
.gemini-onboarding-benefits svg{flex:0 0 auto;color:var(--purple)}
.gemini-step-card{min-width:0;padding:clamp(17px,3vw,26px);display:grid;gap:13px;align-content:start}
.gemini-step-label{font-size:9px;font-weight:900;letter-spacing:1.2px;color:var(--purple)}
.gemini-step-card h2{font-size:23px;line-height:1.2;margin:0}
.gemini-step-card>p,.gemini-step-card>small{font-size:11px;line-height:1.6;color:var(--muted);margin:0;overflow-wrap:anywhere}
.gemini-ai-studio-link{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:48px;text-decoration:none}
.gemini-step-hint{padding:11px 12px;border:1px solid var(--line);border-radius:11px;background:var(--bg);font-size:10px;line-height:1.55;color:var(--muted)}
.gemini-step-hint b{color:var(--text)}
.gemini-step-card>.secondary-button,.gemini-key-form>.primary-button{width:100%;justify-content:center;white-space:normal;min-height:45px}
.gemini-key-form{display:grid;gap:12px;min-width:0}
.gemini-key-form .number-setting{min-width:0}
.gemini-key-form input{width:100%;min-width:0;font-size:13px}
.gemini-key-error{margin:0;color:var(--danger,#dc5656);font-size:11px;line-height:1.5;overflow-wrap:anywhere}
.gemini-onboarding-screen .entry-footnote{max-width:900px;margin:0 auto;text-align:center}
@media(max-width:760px){
 .gemini-onboarding-screen{padding:14px 12px calc(18px + env(safe-area-inset-bottom))}
 .gemini-onboarding-layout{width:100%;grid-template-columns:minmax(0,1fr);gap:12px;margin:14px auto 18px}
 .gemini-onboarding-intro{gap:8px}
 .gemini-onboarding-intro .entry-mascot{display:none}
 .gemini-onboarding-intro h1{font-size:clamp(24px,7vw,32px);letter-spacing:-.7px}
 .gemini-onboarding-intro>p{font-size:11px;line-height:1.55}
 .gemini-onboarding-benefits{grid-template-columns:1fr;gap:7px;margin-top:3px}
 .gemini-onboarding-benefits>div{font-size:10px}
 .gemini-step-card{padding:15px;gap:11px}
 .gemini-step-card h2{font-size:20px}
 .gemini-onboarding-screen .entry-footnote{font-size:9px;line-height:1.5}
}
@media(max-width:380px){
 .gemini-onboarding-screen{padding-left:9px;padding-right:9px}
 .gemini-step-card{padding:12px}
 .gemini-onboarding-intro h1{font-size:23px}
}
''')

print('Applied Pookalories 0.10.1 three-step login -> Google AI Studio -> Gemini key -> dashboard flow.')


# 0.10.2: interactive first-run app tour and account-synced Gemini credentials.
account_settings_component = r'''import { supabase } from './supabase';
import { getAiApiKey, setAiApiKey } from './api';

const TABLE = 'pookalories_account_settings';
const LOCAL_KEY_ACCOUNT = 'pookalories.gemini-key-account-id';
const ACTIVE_ACCOUNT = 'pookalories.active-account-id';

export type PookaloriesAccountSettings = {
  userId: string;
  hasGeminiKey: boolean;
  tutorialCompleted: boolean;
};

function readStorage(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* The account table remains the source of truth. */ }
}

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user?.id;
  if (!userId) throw new Error('Bitte melde dich zuerst bei deinem Pookalories-Konto an.');
  return userId;
}

async function updateOrInsert(userId: string, patch: Record<string, unknown>): Promise<void> {
  const values = { ...patch, updated_at: new Date().toISOString() };
  const { data, error } = await supabase
    .from(TABLE)
    .update(values)
    .eq('user_id', userId)
    .select('user_id')
    .maybeSingle();
  if (error) throw error;
  if (data) return;

  const { error: insertError } = await supabase
    .from(TABLE)
    .insert({ user_id: userId, tutorial_completed: false, ...values });
  if (!insertError) return;
  if (insertError.code !== '23505') throw insertError;

  const { error: retryError } = await supabase
    .from(TABLE)
    .update(values)
    .eq('user_id', userId);
  if (retryError) throw retryError;
}

export async function restorePookaloriesAccountSettings(): Promise<PookaloriesAccountSettings | null> {
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const userId = authData.session?.user?.id;
  if (!userId) return null;

  const { data: cloud, error } = await supabase
    .from(TABLE)
    .select('gemini_api_key,tutorial_completed')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;

  const localKey = getAiApiKey();
  const localOwner = readStorage(LOCAL_KEY_ACCOUNT);
  const previousAccount = readStorage(ACTIVE_ACCOUNT);
  const localBelongsToUser = Boolean(localKey) && (
    localOwner === userId || (!localOwner && previousAccount === userId)
  );

  if (cloud) {
    let effectiveKey = typeof cloud.gemini_api_key === 'string' ? cloud.gemini_api_key.trim() : '';
    if (effectiveKey) {
      setAiApiKey(effectiveKey);
      writeStorage(LOCAL_KEY_ACCOUNT, userId);
    } else if (localBelongsToUser) {
      effectiveKey = localKey;
      await updateOrInsert(userId, { gemini_api_key: effectiveKey });
      writeStorage(LOCAL_KEY_ACCOUNT, userId);
    } else {
      setAiApiKey('');
      writeStorage(LOCAL_KEY_ACCOUNT, '');
    }

    return {
      userId,
      hasGeminiKey: Boolean(effectiveKey),
      tutorialCompleted: cloud.tutorial_completed === true,
    };
  }

  const initialKey = localBelongsToUser ? localKey : '';
  await updateOrInsert(userId, {
    gemini_api_key: initialKey || null,
    tutorial_completed: false,
  });
  setAiApiKey(initialKey);
  writeStorage(LOCAL_KEY_ACCOUNT, initialKey ? userId : '');
  return { userId, hasGeminiKey: Boolean(initialKey), tutorialCompleted: false };
}

export async function savePookaloriesGeminiKey(value: string): Promise<void> {
  const key = value.trim();
  setAiApiKey(key);
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const userId = authData.session?.user?.id;
  if (!userId) {
    writeStorage(LOCAL_KEY_ACCOUNT, '');
    return;
  }

  writeStorage(LOCAL_KEY_ACCOUNT, userId);
  await updateOrInsert(userId, { gemini_api_key: key || null });
}

export async function markPookaloriesTutorialCompleted(): Promise<void> {
  const userId = await currentUserId();
  await updateOrInsert(userId, { tutorial_completed: true });
}

export function clearLocalPookaloriesGeminiKey(): void {
  setAiApiKey('');
  writeStorage(LOCAL_KEY_ACCOUNT, '');
}
'''
(root / 'src/lib/accountSettings.ts').write_text(account_settings_component)

tutorial_component = r'''import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';

type TutorialStep = {
  page: string;
  target: string;
  title: string;
  description: string;
};

const steps: TutorialStep[] = [
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="header"]',
    title: 'Willkommen bei Pookalories!',
    description: 'Hier findest du deinen persönlichen Überblick. Von hier aus gelangst du zu deinen wichtigsten Bereichen und siehst immer, auf welchen Tag sich deine Daten beziehen.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="calories"]',
    title: 'Dein Tagesziel auf einen Blick',
    description: 'Der Kalorienring zeigt dir, wie viel du bereits getrackt hast und wie viel noch zu deinem Tagesziel fehlt. Deine Makros und Fortschritte findest du direkt darunter.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="week"]',
    title: 'Deine Tracking-Woche',
    description: 'Wechsle hier zwischen den Tagen. Markierte Tage enthalten Einträge. Du kannst auch vergangene Tage öffnen und dort nachträglich Mahlzeiten ergänzen.',
  },
  {
    page: 'diary',
    target: '[data-pookalories-tour="diary-intro"]',
    title: 'Dein Ernährungstagebuch',
    description: 'Im Tagebuch beschreibst du deine Mahlzeit oder nutzt Foto, Diktat und Barcode. Pookie hilft dir bei der Schätzung – bevor du etwas speicherst, kannst du die Angaben prüfen.',
  },
  {
    page: 'dashboard',
    target: 'navigation',
    title: 'Alle Bereiche an einem Ort',
    description: 'Über die Navigation wechselst du zwischen Tagebuch, Training, Activity, Lebensmitteln, Freunden, Rezepten und deinen Einstellungen.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="quick-add"]',
    title: 'Der Schnellzugriff',
    description: 'Mit dem Plus öffnest du jederzeit die Schnellaktionen: Mahlzeit tracken, Foto aufnehmen, diktieren, Barcode scannen oder Lebensmittel suchen.',
  },
];

type Props = {
  currentPage: string;
  onNavigate: (page: string) => void;
  onComplete: () => void | Promise<void>;
};

type Spotlight = { top: number; left: number; width: number; height: number };

export default function AppTutorial({ currentPage, onNavigate, onComplete }: Props) {
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null);
  const [placement, setPlacement] = useState<'top' | 'bottom'>('bottom');
  const step = steps[index];

  useEffect(() => {
    if (currentPage !== step.page) {
      setSpotlight(null);
      onNavigate(step.page);
      return;
    }

    let disposed = false;
    let timer = 0;
    let frame = 0;
    const isMobile = window.matchMedia('(max-width: 820px)').matches;
    const selector = step.target === 'navigation'
      ? (isMobile ? '[data-pookalories-tour="navigation-mobile"]' : '[data-pookalories-tour="navigation-sidebar"]')
      : step.target;
    const element = document.querySelector<HTMLElement>(selector);

    if (!element) {
      setSpotlight(null);
      setPlacement('bottom');
      return;
    }

    const initial = element.getBoundingClientRect();
    if (initial.top < 8 || initial.bottom > window.innerHeight - 110) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }

    const measure = () => {
      if (disposed) return;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        setSpotlight(null);
        return;
      }
      const pad = 7;
      const left = Math.max(8, rect.left - pad);
      const top = Math.max(8, rect.top - pad);
      const right = Math.min(window.innerWidth - 8, rect.right + pad);
      const bottom = Math.min(window.innerHeight - 8, rect.bottom + pad);
      setSpotlight({
        left,
        top,
        width: Math.max(28, right - left),
        height: Math.max(28, bottom - top),
      });
      setPlacement(rect.top > window.innerHeight * 0.55 ? 'top' : 'bottom');
    };

    frame = window.requestAnimationFrame(measure);
    timer = window.setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(element);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      observer?.disconnect();
    };
  }, [index, currentPage, step, onNavigate]);

  const finish = () => { void onComplete(); };
  const next = () => {
    if (index >= steps.length - 1) finish();
    else setIndex(value => value + 1);
  };

  return <div className="app-tutorial-layer" role="dialog" aria-modal="true" aria-label="Pookalories Einführung">
    {spotlight
      ? <div className="app-tutorial-spotlight" style={{
          top: spotlight.top,
          left: spotlight.left,
          width: spotlight.width,
          height: spotlight.height,
        }}/>
      : <div className="app-tutorial-dim"/>}
    <section className={'app-tutorial-card placement-' + placement}>
      <div className="app-tutorial-card-top">
        <span className="app-tutorial-brand"><i>p.</i> Pookalories entdecken</span>
        <button type="button" className="app-tutorial-close" onClick={finish} aria-label="Tutorial überspringen"><X size={18}/></button>
      </div>
      <div className="app-tutorial-progress" aria-label={'Schritt ' + (index + 1) + ' von ' + steps.length}>
        <div><i style={{ width: (((index + 1) / steps.length) * 100) + '%' }}/></div>
        <span>{index + 1} / {steps.length}</span>
      </div>
      <h2>{step.title}</h2>
      <p>{step.description}</p>
      <div className="app-tutorial-actions">
        <button type="button" className="app-tutorial-skip" onClick={finish}>Überspringen</button>
        <div>
          {index > 0 && <button type="button" className="secondary-button app-tutorial-back" onClick={() => setIndex(value => Math.max(0, value - 1))}><ArrowLeft size={15}/> Zurück</button>}
          <button type="button" className="primary-button app-tutorial-next" onClick={next}>
            {index === steps.length - 1 ? <><Check size={16}/> Fertig</> : <>Weiter <ArrowRight size={16}/></>}
          </button>
        </div>
      </div>
      <small>Du kannst die Einführung jederzeit überspringen.</small>
    </section>
  </div>;
}
'''
(root / 'src/components/AppTutorial.tsx').write_text(tutorial_component)

app = app_path.read_text()
app = replace_once(
    app,
    "import AuthPanel from './components/AuthPanel';",
    "import AuthPanel from './components/AuthPanel';\nimport AppTutorial from './components/AppTutorial';\nimport { clearLocalPookaloriesGeminiKey, markPookaloriesTutorialCompleted, restorePookaloriesAccountSettings, savePookaloriesGeminiKey } from './lib/accountSettings';",
    "account tutorial and Gemini sync imports",
)
app = replace_once(
    app,
    "const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated' | 'gemini-create' | 'gemini-key'>('checking');",
    "const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated' | 'gemini-create' | 'gemini-key' | 'tutorial' | 'account-setup-error'>('checking');\n  const [tutorialCompleted, setTutorialCompleted] = useState(false);\n  const [accountSetupError, setAccountSetupError] = useState('');\n  const accountGateRequest = useRef(0);",
    "account onboarding state",
)
app = replace_once(
    app,
    "  const mealAnalysisRequest = useRef(0);\n\n  const totals",
    """  const mealAnalysisRequest = useRef(0);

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

  const totals""",
    "account session onboarding gate",
)
app = replace_once(
    app,
    """      try {
        await restorePookaloriesAccount();
      } catch (error) {
        console.error('Pookalories-Cloud-Sync:', error);
        showToast('Cloud-Daten konnten nicht geladen werden. Die lokalen Daten bleiben verfügbar.');
      }""",
    """      await prepareAccountEntry();""",
    "startup account settings restore",
)
app = replace_once(
    app,
    """      const { data: authData, error: authError } = await supabase.auth.getSession();
      if (authError) throw authError;
      setEntryMode(authData.session?.user ? (getAiApiKey() ? 'authenticated' : 'gemini-create') : 'welcome');
      setReady(true);""",
    """      setReady(true);""",
    "startup route by account settings",
)
app = replace_once(
    app,
    """      if (event === 'SIGNED_IN' && session?.user) {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode(getAiApiKey() ? 'authenticated' : 'gemini-create');
        window.setTimeout(() => { void restorePookaloriesAccount().catch(reportCloudError); }, 0);
      }
      if (event === 'SIGNED_OUT') {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode('welcome');
        window.setTimeout(() => { void clearLocalPookaloriesAccount().catch(reportCloudError); }, 0);
      }""",
    """      if (event === 'SIGNED_IN' && session?.user) {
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
      }""",
    "auth listener account gate",
)
app = replace_once(
    app,
    "  async function loadRecipeIdeas(force = false) {",
    """  async function saveGeminiKeyForAccount(key: string) {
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

  async function loadRecipeIdeas(force = false) {""",
    "account key and tutorial handlers",
)
app = replace_once(
    app,
    """            setAiApiKey(geminiKeyDraft);
            setGeminiKeyDraft('');
            setGeminiKeyError('');
            setEntryMode('authenticated');""",
    """            await saveGeminiKeyForAccount(geminiKeyDraft);
            setGeminiKeyDraft('');
            setGeminiKeyError('');
            setEntryMode(tutorialCompleted ? 'authenticated' : 'tutorial');""",
    "sync key before tutorial",
)
app = replace_once(
    app,
    '<form className="gemini-key-form" onSubmit={event => {',
    '<form className="gemini-key-form" onSubmit={async event => {',
    "async Gemini key form submit",
)
app = replace_once(
    app,
    "  if (entryMode === 'gemini-create') return <div className=\"entry-screen gemini-onboarding-screen\">",
    """  if (entryMode === 'account-setup-error') return <div className="entry-screen gemini-onboarding-screen">
    <div className="entry-brand"><div className="brand-mark">p.</div><div><b>Pooka<span>lories</span></b><small>YOUR HEALTH COMPANION</small></div></div>
    <section className="card account-setup-error-card">
      <span className="gemini-step-label">KONTO-EINRICHTUNG</span>
      <h1>Ein letzter Datenbank-Schritt fehlt.</h1>
      <p>Damit dein Gemini-Key und der Tutorial-Fortschritt mit deinem Pookalories-Konto synchronisiert werden können, muss einmalig die neue Supabase-Migration ausgeführt werden.</p>
      <p className="account-setup-error-message">{accountSetupError}</p>
      <a className="primary-button" href="https://github.com/pookalories/Pookalories/blob/main/supabase/migrations/20261211_account_settings.sql" target="_blank" rel="noopener noreferrer">SQL-Migration öffnen <span aria-hidden="true">↗</span></a>
      <button type="button" className="secondary-button" onClick={() => void prepareAccountEntry()}>Erneut versuchen</button>
    </section>
  </div>;

  if (entryMode === 'gemini-create') return <div className="entry-screen gemini-onboarding-screen">""",
    "account settings migration recovery screen",
)
app = replace_once(app, '<aside className={', '<aside data-pookalories-tour="navigation-sidebar" className={', "tour desktop nav marker")
app = replace_once(app, '<header className="topbar">', '<header className="topbar" data-pookalories-tour="header">', "tour header marker")
app = replace_once(app, '<nav className="mobile-nav">', '<nav className="mobile-nav" data-pookalories-tour="navigation-mobile">', "tour mobile nav marker")
app = replace_once(app, 'className="quick-launcher-toggle" aria-label={quickActionsOpen', 'className="quick-launcher-toggle" data-pookalories-tour="quick-add" aria-label={quickActionsOpen', "tour quick action marker")
app = replace_once(app, '<section className="week-calendar card" aria-label="Wochenkalender">', '<section className="week-calendar card" aria-label="Wochenkalender" data-pookalories-tour="week">', "tour calendar marker")
app = replace_once(app, '<section className="card calorie-card">', '<section className="card calorie-card" data-pookalories-tour="calories">', "tour calorie marker")
app = replace_once(app, '<p className="page-intro">Dein Tagesrückblick für {dayLabel(selectedDate)}. Du kannst Mahlzeiten auch nachträglich ergänzen.</p>', '<p className="page-intro" data-pookalories-tour="diary-intro">Dein Tagesrückblick für {dayLabel(selectedDate)}. Du kannst Mahlzeiten auch nachträglich ergänzen.</p>', "tour diary marker")
app = replace_once(
    app,
    "aiApiKey={getAiApiKey()} onSaveAiApiKey={(key) => { setAiApiKey(key); setRecipeIdeas([]); setRecipeError(''); void loadRecipeIdeas(true); }}",
    "aiApiKey={getAiApiKey()} onSaveAiApiKey={saveGeminiKeyForAccount}",
    "settings account key sync callback",
)
app = replace_once(
    app,
    "getAiApiKey, setAiApiKey, aiRequestHeaders",
    "getAiApiKey, aiRequestHeaders",
    "remove local-only API setter from App",
)
app = replace_once(
    app,
    """    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;""",
    """    {entryMode === 'tutorial' && <AppTutorial currentPage={page} onNavigate={nextPage => setPage(nextPage as Page)} onComplete={finishAppTutorial}/>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;""",
    "render first login tutorial",
)
app_path.write_text(app)

# The Settings screen now awaits the cloud save and explains cross-device synchronization.
settings_old = """aiApiKey: string; onSaveAiApiKey: (key:string)=>void }) {
  const [draft, setDraft] = useState(profile);
  const [apiDraft, setApiDraft] = useState(apiBaseUrl);
  const [aiKeyDraft, setAiKeyDraft] = useState(aiApiKey);"""
settings_new = """aiApiKey: string; onSaveAiApiKey: (key:string)=>Promise<void> }) {
  const [draft, setDraft] = useState(profile);
  const [apiDraft, setApiDraft] = useState(apiBaseUrl);
  const [aiKeyDraft, setAiKeyDraft] = useState(aiApiKey);
  const [aiKeySaving, setAiKeySaving] = useState(false);"""
app = app_path.read_text()
app = replace_once(app, settings_old, settings_new, "settings async Gemini save state")
app = replace_once(
    app,
    "Der Key bleibt lokal auf diesem Gerät gespeichert und wird nur für KI-Anfragen an deinen Server übertragen.",
    "Dein Key wird mit deinem Pookalories-Konto synchronisiert und auf weiteren angemeldeten Geräten wiederhergestellt. Auf diesem Gerät bleibt zusätzlich eine lokale Kopie für schnelle KI-Anfragen.",
    "settings Gemini sync explanation",
)
app = replace_once(
    app,
    """<button className="secondary-button" onClick={() => {
    try { onSaveAiApiKey(aiKeyDraft); setAiKeyMessage('Google-Gemini-Key wurde auf diesem Gerät gespeichert.'); }
    catch (error) { setAiKeyMessage(error instanceof Error ? error.message : 'Der Google-Gemini-Key konnte nicht gespeichert werden.'); }
  }}>Gemini-Key speichern</button>""",
    """<button className="secondary-button" disabled={aiKeySaving} onClick={async () => {
    setAiKeySaving(true);
    try {
      await onSaveAiApiKey(aiKeyDraft);
      setAiKeyMessage('Google-Gemini-Key wurde mit deinem Pookalories-Konto synchronisiert.');
    } catch (error) {
      setAiKeyMessage(error instanceof Error ? error.message : 'Der Google-Gemini-Key konnte nicht synchronisiert werden.');
    } finally {
      setAiKeySaving(false);
    }
  }}>{aiKeySaving ? 'Wird synchronisiert …' : 'Gemini-Key speichern'}</button>""",
    "settings Gemini sync save button",
)
app_path.write_text(app)

styles_path.write_text(styles_path.read_text() + r'''
/* 0.10.2: guided first-run tutorial with responsive spotlight highlighting. */
.app-tutorial-layer{position:fixed;inset:0;z-index:10020;pointer-events:auto}
.app-tutorial-spotlight{position:fixed;z-index:1;border:2px solid var(--purple);border-radius:15px;box-shadow:0 0 0 9999px rgba(13,10,20,.64);pointer-events:none;transition:top .22s ease,left .22s ease,width .22s ease,height .22s ease}
.app-tutorial-dim{position:absolute;inset:0;background:rgba(13,10,20,.64)}
.app-tutorial-card{position:fixed;z-index:2;left:50%;bottom:20px;transform:translateX(-50%);width:min(440px,calc(100vw - 28px));max-height:calc(100dvh - 34px);overflow-y:auto;padding:17px 18px 14px;border:1px solid var(--line);border-radius:19px;background:var(--surface);color:var(--text);box-shadow:0 20px 70px rgba(0,0,0,.28);display:grid;gap:11px;animation:tutorial-card-in .2s ease-out}
.app-tutorial-card.placement-top{top:max(12px,env(safe-area-inset-top));bottom:auto}
.app-tutorial-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.app-tutorial-brand{display:flex;align-items:center;gap:8px;font-size:10px;font-weight:850;letter-spacing:.25px;color:var(--muted)}
.app-tutorial-brand i{display:grid;place-items:center;width:25px;height:25px;border-radius:8px;background:var(--purple-soft);color:var(--purple);font-size:13px;font-style:normal;font-weight:950}
.app-tutorial-close{width:32px;height:32px;display:grid;place-items:center;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--muted);cursor:pointer}
.app-tutorial-progress{display:flex;align-items:center;gap:10px}
.app-tutorial-progress>div{height:5px;flex:1;overflow:hidden;border-radius:20px;background:var(--line)}
.app-tutorial-progress>div>i{display:block;height:100%;border-radius:20px;background:var(--purple);transition:width .2s ease}
.app-tutorial-progress>span{font-size:9px;font-weight:800;color:var(--muted);font-variant-numeric:tabular-nums}
.app-tutorial-card h2{margin:0;font-size:19px;line-height:1.2;letter-spacing:-.25px}
.app-tutorial-card p{margin:0;color:var(--muted);font-size:11px;line-height:1.65}
.app-tutorial-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:3px}
.app-tutorial-actions>div{display:flex;align-items:center;gap:7px}
.app-tutorial-actions button{min-height:39px}
.app-tutorial-skip{border:0;background:transparent;color:var(--muted);font-size:10px;font-weight:750;padding:8px 4px;cursor:pointer}
.app-tutorial-back,.app-tutorial-next{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding-left:13px;padding-right:13px}
.app-tutorial-card>small{font-size:9px;color:var(--muted);text-align:center}
.account-setup-error-card{width:min(500px,calc(100% - 24px));margin:clamp(35px,10vh,90px) auto;display:grid;gap:13px;padding:clamp(18px,4vw,27px)}
.account-setup-error-card h1{margin:0;font-size:clamp(24px,5vw,32px);line-height:1.15}
.account-setup-error-card p{margin:0;font-size:12px;line-height:1.65;color:var(--muted);overflow-wrap:anywhere}
.account-setup-error-message{padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);font-size:10px!important}
.account-setup-error-card a,.account-setup-error-card button{width:100%;justify-content:center;text-decoration:none;min-height:44px}
@keyframes tutorial-card-in{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
@media(max-width:820px){
 .app-tutorial-card{bottom:calc(80px + env(safe-area-inset-bottom));width:min(440px,calc(100vw - 20px));padding:14px;border-radius:16px;gap:9px}
 .app-tutorial-card.placement-top{top:max(9px,env(safe-area-inset-top))}
 .app-tutorial-card h2{font-size:17px}
 .app-tutorial-card p{font-size:10px;line-height:1.55}
 .app-tutorial-actions button{min-height:37px;font-size:10px}
 .account-setup-error-card{margin:25px auto}
}
@media(max-width:370px){
 .app-tutorial-card{width:calc(100vw - 16px);padding:12px}
 .app-tutorial-card h2{font-size:16px}
 .app-tutorial-actions>div{gap:5px}
 .app-tutorial-back,.app-tutorial-next{padding-left:9px;padding-right:9px}
}
@media(prefers-reduced-motion:reduce){
 .app-tutorial-card,.app-tutorial-spotlight{animation:none;transition:none}
 .app-tutorial-progress>div>i{transition:none}
}
''')

print('Applied Pookalories 0.10.2: guided app tutorial and RLS-backed per-account Gemini key sync.')


# 0.10.3: avoid duplicate account restores racing the Gemini key ownership check.
auth_path = root / "src/components/AuthPanel.tsx"
auth = auth_path.read_text()
auth = replace_once(
    auth,
    "import { restorePookaloriesAccount, syncPookalories } from '../lib/cloudSync';",
    "import { syncPookalories } from '../lib/cloudSync';",
    "remove duplicate AuthPanel restore import",
)
auth = replace_once(
    auth,
    """      if (session?.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        if (event === 'SIGNED_IN') setMessage('Anmeldung erfolgreich. Deine Cloud-Daten werden geladen …');
        window.setTimeout(() => {
          void restorePookaloriesAccount().catch(error => {
            window.dispatchEvent(new CustomEvent('pookalories:cloud-sync-error', {
              detail: { message: error instanceof Error ? error.message : 'Cloud-Daten konnten nicht geladen werden.' }
            }));
          });
        }, 0);
      }""",
    """      if (session?.user && event === 'SIGNED_IN') {
        setMessage('Anmeldung erfolgreich. Deine Kontodaten werden geladen …');
      }""",
    "remove duplicate auth restore race",
)
auth_path.write_text(auth)

package = json.loads(package_path.read_text())
package["version"] = "0.10.3"
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")
print('Applied Pookalories 0.10.3: single ordered account restore prevents Gemini key cross-account races.')



# 0.10.4: install the Capgo Capacitor Updater in manual/self-hosted mode.
# This creates a first-party OTA layer for the WebView while keeping the
# native app binary under the existing APK release workflow.
package = json.loads(package_path.read_text())
package["version"] = "0.10.4"
deps = package.setdefault("dependencies", {})
deps["@capgo/capacitor-updater"] = "7.53.0"
deps["@capacitor/browser"] = "^7.0.0"
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")

capacitor_config = root / "capacitor.config.ts"
capacitor_config.write_text("""import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.pookalories.app',
  appName: 'Pookalories',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  plugins: {
    CapacitorUpdater: {
      appId: 'de.pookalories.app',
      autoUpdate: 'off',
      appReadyTimeout: 20000,
      version: '0.10.8',
      resetWhenUpdate: false,
    },
  },
};

export default config;
""")

# Early app-ready acknowledgement is required to let the updater safely roll
# back a broken WebView bundle. This runs before login/onboarding gates.
app = app_path.read_text()
app = replace_once(
    app,
    "import { App as CapacitorApp } from '@capacitor/app';",
    "import { App as CapacitorApp } from '@capacitor/app';\nimport { Capacitor } from '@capacitor/core';\nimport { CapacitorUpdater } from '@capgo/capacitor-updater';",
    "Capacitor Updater imports",
)
app = replace_once(
    app,
    """  useEffect(() => {
    void fetch(apiUrl('/api/health'), {""",
    """  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void CapacitorUpdater.notifyAppReady().catch(error => {
        console.warn('Pookalories updater ready acknowledgement failed:', error);
      });
    }
  }, []);

  useEffect(() => {
    void fetch(apiUrl('/api/health'), {""",
    "Capgo updater app-ready acknowledgement",
)
app = replace_once(
    app,
    """    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;""",
    """    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;""",
    "render Live Update Manager",
)
app_path.write_text(app)

# Store-like update screen. OTA bundles are fetched from the Pookalories
# GitHub Pages manifest and installed by the native Capacitor updater.
update_component = r'''import { useEffect, useRef, useState } from 'react';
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
        errorName: error instanceof Error ? error.name : typeof error,
        errorStack: error instanceof Error ? error.stack : undefined,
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
'''
(root / "src/components/LiveUpdateManager.tsx").write_text(update_component)

# Mount the updater next to App, outside the authentication/onboarding gates.
main_path = root / "src/main.tsx"
main = main_path.read_text()
main = replace_once(
    main,
    "import App from './App';",
    "import App from './App';\nimport LiveUpdateManager from './components/LiveUpdateManager';",
    "root-level live updater import",
)
main = replace_once(
    main,
    "<React.StrictMode><App /></React.StrictMode>",
    "<React.StrictMode><><App /><LiveUpdateManager /></></React.StrictMode>",
    "root-level live updater mount",
)
main_path.write_text(main)

styles_path.write_text(styles_path.read_text() + r'''
/* 0.10.4: native OTA updater and Play-Store-inspired update dialog. */
.pookalories-update-backdrop{position:fixed;inset:0;z-index:11000;display:grid;place-items:center;padding:18px;background:rgba(15,13,22,.68);backdrop-filter:blur(7px);animation:pookalories-update-fade .18s ease-out}
.pookalories-update-dialog{width:min(440px,100%);max-height:min(760px,calc(100dvh - 28px));overflow:auto;display:grid;justify-items:center;gap:12px;padding:24px;border:1px solid var(--line);border-radius:25px;background:var(--surface);color:var(--text);box-shadow:0 28px 90px rgba(0,0,0,.32);text-align:center;animation:pookalories-update-rise .22s ease-out}
.pookalories-update-topline{width:100%;display:flex;align-items:center;justify-content:space-between}
.pookalories-update-brand{display:flex;align-items:center;gap:9px;font-weight:850;font-size:13px}
.pookalories-update-brand-mark{display:grid;place-items:center;width:30px;height:30px;border-radius:10px;background:linear-gradient(145deg,#a78bfa,#7c4de0);color:#fff;font-size:16px}
.pookalories-update-close{width:34px;height:34px;display:grid;place-items:center;border:1px solid var(--line);border-radius:11px;background:var(--bg);color:var(--muted)}
.pookalories-update-icon{width:66px;height:66px;margin-top:8px;display:grid;place-items:center;border-radius:22px;background:var(--purple-soft);color:var(--purple)}
.pookalories-update-icon.success{background:#e5f7ed;color:#16804b}
.pookalories-update-kicker{font-size:9px;font-weight:900;letter-spacing:1.55px;color:var(--purple)}
.pookalories-update-dialog h2{margin:0;font-size:23px;line-height:1.18;letter-spacing:-.7px}
.pookalories-update-dialog>p{max-width:350px;margin:0;color:var(--muted);font-size:12px;line-height:1.65}
.pookalories-update-version{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:9px;padding:12px;border:1px solid var(--line);border-radius:15px;background:var(--bg);text-align:left}
.pookalories-update-version>div{display:grid;gap:5px;min-width:0}
.pookalories-update-version span{font-size:9px;color:var(--muted)}
.pookalories-update-version b{font-size:12px;overflow-wrap:anywhere}
.pookalories-update-notes{width:100%;padding:12px 14px;border:1px solid var(--line);border-radius:14px;text-align:left}
.pookalories-update-notes>b{font-size:10px}
.pookalories-update-notes p{margin:5px 0 0;color:var(--muted);font-size:10px;line-height:1.55;white-space:pre-wrap}
.pookalories-update-primary{width:100%;min-height:48px;display:flex;align-items:center;justify-content:center;gap:9px;border:0;border-radius:14px;background:var(--purple);color:white;font-weight:800;font-size:12px;box-shadow:0 8px 20px color-mix(in srgb,var(--purple) 25%,transparent)}
.pookalories-update-primary:disabled{opacity:.55}
.pookalories-update-secondary{width:100%;min-height:40px;border:1px solid var(--line);border-radius:12px;background:var(--surface2);color:var(--text);font-size:11px;font-weight:750}
.pookalories-update-progress{width:100%;display:grid;gap:7px}
.pookalories-update-progress>div{height:7px;overflow:hidden;border-radius:20px;background:var(--surface2)}
.pookalories-update-progress>div>i{display:block;height:100%;border-radius:20px;background:var(--purple);transition:width .18s ease}
.pookalories-update-progress>span{font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums}
.pookalories-update-safe{display:flex;align-items:center;justify-content:center;gap:6px;color:var(--muted);font-size:9px}
.pookalories-update-installer-note{color:var(--muted);font-size:9px;line-height:1.5}
.update-spin{animation:pookalories-update-rotate .9s linear infinite}
@keyframes pookalories-update-fade{from{opacity:0}to{opacity:1}}
@keyframes pookalories-update-rise{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes pookalories-update-rotate{to{transform:rotate(360deg)}}
@media(max-width:480px){.pookalories-update-dialog{padding:19px;border-radius:21px;gap:10px}.pookalories-update-dialog h2{font-size:21px}.pookalories-update-version{padding:10px}}
@media(prefers-reduced-motion:reduce){.pookalories-update-backdrop,.pookalories-update-dialog,.update-spin{animation:none}.pookalories-update-progress>div>i{transition:none}}
''')

print('Applied Pookalories 0.10.4: Capacitor 7-compatible live-update engine, safe app-ready acknowledgement and update screen.')



# 0.10.5: Pookie mascot branding for Android launcher and PWA.
package = json.loads(package_path.read_text())
package["version"] = "0.10.8"
package.setdefault("devDependencies", {})["@capacitor/assets"] = "^4.0.0"
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")

assets_path = root / "assets"
assets_path.mkdir(parents=True, exist_ok=True)
logo_svg = r'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#B18AF7"/>
      <stop offset=".48" stop-color="#8B5CE6"/>
      <stop offset="1" stop-color="#6331B5"/>
    </linearGradient>
    <radialGradient id="glow" cx=".5" cy=".35" r=".7">
      <stop offset="0" stop-color="#E9D5FF" stop-opacity=".66"/>
      <stop offset="1" stop-color="#9B6BEA" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="body" x1=".2" y1="0" x2=".8" y2="1">
      <stop offset="0" stop-color="#F0DFFF"/>
      <stop offset=".33" stop-color="#C9AEFF"/>
      <stop offset=".72" stop-color="#A78BFA"/>
      <stop offset="1" stop-color="#8E6BE4"/>
    </linearGradient>
    <linearGradient id="ear" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#B294F5"/>
      <stop offset=".5" stop-color="#9675EA"/>
      <stop offset="1" stop-color="#704FC5"/>
    </linearGradient>
    <linearGradient id="innerEar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F5E9FF"/>
      <stop offset="1" stop-color="#D6BDF8"/>
    </linearGradient>
    <linearGradient id="feet" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFD8ED"/>
      <stop offset="1" stop-color="#EBA8D0"/>
    </linearGradient>
    <radialGradient id="cheek" cx=".35" cy=".3" r=".8">
      <stop offset="0" stop-color="#FFC7E1"/>
      <stop offset="1" stop-color="#F08FBD"/>
    </radialGradient>
    <radialGradient id="shine" cx=".25" cy=".18" r=".9">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity=".8"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="24"/>
      <feOffset dy="18"/>
      <feColorMatrix type="matrix" values="0 0 0 0 .19 0 0 0 0 .08 0 0 0 0 .34 0 0 0 .38 0"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="softShadow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="10"/>
    </filter>
  </defs>

  <rect width="1024" height="1024" rx="230" fill="url(#background)"/>
  <rect width="1024" height="1024" rx="230" fill="url(#glow)"/>
  <ellipse cx="512" cy="930" rx="330" ry="48" fill="#3C1D79" opacity=".28" filter="url(#softShadow)"/>

  <g filter="url(#shadow)">
    <!-- Ears sit behind the head. -->
    <g>
      <ellipse cx="256" cy="325" rx="91" ry="176" transform="rotate(-27 256 325)" fill="url(#ear)"/>
      <ellipse cx="260" cy="328" rx="39" ry="125" transform="rotate(-27 260 328)" fill="url(#innerEar)" opacity=".92"/>
      <ellipse cx="768" cy="325" rx="91" ry="176" transform="rotate(27 768 325)" fill="url(#ear)"/>
      <ellipse cx="764" cy="328" rx="39" ry="125" transform="rotate(27 764 328)" fill="url(#innerEar)" opacity=".92"/>
    </g>

    <!-- Small arms. -->
    <ellipse cx="161" cy="684" rx="84" ry="119" transform="rotate(19 161 684)" fill="url(#ear)"/>
    <ellipse cx="863" cy="684" rx="84" ry="119" transform="rotate(-19 863 684)" fill="url(#ear)"/>

    <!-- Main soft round body. -->
    <ellipse cx="512" cy="594" rx="366" ry="392" fill="url(#body)"/>
    <ellipse cx="382" cy="360" rx="190" ry="116" fill="url(#shine)" opacity=".42"/>

    <!-- Rosy feet. -->
    <ellipse cx="374" cy="900" rx="119" ry="66" transform="rotate(9 374 900)" fill="url(#feet)"/>
    <ellipse cx="650" cy="900" rx="119" ry="66" transform="rotate(-9 650 900)" fill="url(#feet)"/>
    <ellipse cx="356" cy="882" rx="57" ry="20" fill="#FFF1FA" opacity=".28"/>
    <ellipse cx="668" cy="882" rx="57" ry="20" fill="#FFF1FA" opacity=".28"/>

    <!-- Face. -->
    <ellipse cx="398" cy="535" rx="28" ry="48" fill="#33264D"/>
    <ellipse cx="626" cy="535" rx="28" ry="48" fill="#33264D"/>
    <ellipse cx="389" cy="518" rx="9" ry="13" fill="#FFFFFF" opacity=".98"/>
    <ellipse cx="617" cy="518" rx="9" ry="13" fill="#FFFFFF" opacity=".98"/>
    <ellipse cx="314" cy="612" rx="69" ry="38" fill="url(#cheek)" opacity=".94"/>
    <ellipse cx="710" cy="612" rx="69" ry="38" fill="url(#cheek)" opacity=".94"/>
    <path d="M470 646 Q512 689 554 646" fill="none" stroke="#33264D" stroke-width="15" stroke-linecap="round"/>
    <path d="M482 651 Q512 673 542 651" fill="none" stroke="#5B4778" stroke-width="4" stroke-linecap="round" opacity=".42"/>
  </g>
</svg>'''
(assets_path / "logo.svg").write_text(logo_svg)

# Give Vite/Capacitor a PWA manifest so the asset generator can populate it.
public_path = root / "public"
public_path.mkdir(parents=True, exist_ok=True)
# Capacitor Assets writes PWA icons below public/assets/icons when this folder exists.
# Keep the icon files inside Vite's public directory so GitHub Pages serves them.
public_assets_path = public_path / "assets"
public_assets_path.mkdir(parents=True, exist_ok=True)
(public_assets_path / ".gitkeep").write_text("Pookalories PWA icon output folder.\n")
manifest_path = public_path / "manifest.webmanifest"
manifest = {
    "id": "/Pookalories/",
    "name": "Pookalories",
    "short_name": "Pookalories",
    "description": "Dein kostenloses Ernährungstagebuch.",
    "start_url": "/Pookalories/",
    "scope": "/Pookalories/",
    "display": "standalone",
    "background_color": "#8B5CE6",
    "theme_color": "#8B5CE6",
    "icons": []
}
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")

# Use one mascot in the login flow, navigation and application launcher.
app = app_path.read_text()
app = replace_once(
    app,
    "import AppTutorial from './components/AppTutorial';",
    "import AppTutorial from './components/AppTutorial';\nimport pookieLogo from '../assets/logo.svg';",
    "Pookie logo import",
)
app = app.replace(
    '<div className="brand-mark">p.</div>',
    '<div className="brand-mark"><img src={pookieLogo} alt="" /></div>',
)
if app.count('src={pookieLogo}') != 5:
    raise SystemExit("Pookie logo: expected 5 brand marks to be replaced, found " + str(app.count('src={pookieLogo}')))
app_path.write_text(app)

# The browser titlebar favicon and install prompt now use the same mascot.
index_path = root / "index.html"
html = index_path.read_text()
html = replace_once(html, '<meta name="theme-color" content="#f7f6fa" />',
                    '<meta name="theme-color" content="#8B5CE6" />',
                    "Pookalories browser theme color")
html = replace_once(html, '    <title>Pookalories — Eat better. Track smarter.</title>',
                    '    <link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="icon" type="image/webp" sizes="48x48" href="/assets/icons/icon-48.webp" />\n    <link rel="apple-touch-icon" href="/assets/icons/icon-192.webp" />\n    <title>Pookalories — Eat better. Track smarter.</title>',
                    "Pookalories PWA icon links")
index_path.write_text(html)

styles_path.write_text(styles_path.read_text() + r'''
/* 0.10.5: consistent Pookie mascot branding. */
.brand-mark{overflow:hidden;padding:0!important;flex:0 0 auto}
.brand-mark img{display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit}
''')

print('Applied Pookalories 0.10.5: Pookie mascot branding, web manifest and icon source.')

# Trigger 0.10.5 build with the synchronized workflow version and generated Pookie launcher assets.

# Trigger corrected PWA icon publishing paths for the Pookalories 0.10.5 release.


# 0.10.8: remove the Capgo OTA updater completely; keep @capgo/capacitor-health
# because it is the separate Health Connect integration.
package = json.loads(package_path.read_text())
package.get("dependencies", {}).pop("@capgo/capacitor-updater", None)
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")

# Remove updater hooks from App and restore a clean Capacitor entry point.
app = app_path.read_text()
app = app.replace("\\nimport { Capacitor } from '@capacitor/core';", "")
app = app.replace("\\nimport { CapacitorUpdater } from '@capgo/capacitor-updater';", "")
app = app.replace(
    """  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void CapacitorUpdater.notifyAppReady().catch(error => {
        console.warn('Pookalories updater ready acknowledgement failed:', error);
      });
    }
  }, []);

""",
    "",
)
if "@capgo/capacitor-updater" in app or "CapacitorUpdater" in app:
    raise SystemExit("Capgo updater references remain in App.tsx")
app_path.write_text(app)

main_path.write_text("""import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
""")
(root / "src/components/LiveUpdateManager.tsx").unlink(missing_ok=True)
print("Removed Capgo OTA updater package, hooks and component; restored standard React entry point. Health Connect remains enabled.")
