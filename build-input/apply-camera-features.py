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
package["version"] = "0.8.4"
deps = package.setdefault("dependencies", {})
deps["@capacitor-community/speech-recognition"] = "^7.0.1"
deps["@capacitor-mlkit/barcode-scanning"] = "^7.1.0"
deps["barcode-detector"] = "^3.2.5"
package_path.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n")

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
app = replace_once(app, "import { App as CapacitorApp } from '@capacitor/app';\n", "import { App as CapacitorApp } from '@capacitor/app';\nimport MealCaptureTools, { BarcodeScannerButton } from './components/MealCaptureTools';\nimport { prepareMealPhoto } from './lib/mealPhoto';\nimport 'barcode-detector/polyfill';\n", "App imports")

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
app = replace_once(app, "function App() {\n", estimate_helper + "function App() {\n", "photo estimate helper")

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


# First launch shows login or guest entry. The guest choice is remembered on this device.
app = replace_once(app, "  const [ready, setReady] = useState(false);\n", "  const [ready, setReady] = useState(false);\n  const [entryMode, setEntryMode] = useState<'checking' | 'welcome' | 'guest' | 'authenticated'>('checking');\n", "entry mode state")
app = replace_once(app, "      await Promise.all([refreshDaily(today()), refreshSavedFoods(), refreshHistory()]); setReady(true);", """      await Promise.all([refreshDaily(today()), refreshSavedFoods(), refreshHistory()]);
      const { data: authData, error: authError } = await supabase.auth.getSession();
      if (authError) throw authError;
      if (authData.session?.user) setEntryMode('authenticated');
      else {
        let savedChoice = '';
        try { savedChoice = localStorage.getItem('pookalories.entry-choice.v1') || ''; } catch { /* restricted storage */ }
        setEntryMode(savedChoice === 'guest' ? 'guest' : 'welcome');
      }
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
      <div className="entry-auth-panel"><AuthPanel variant="welcome" onAuthSuccess={() => {
        try { localStorage.removeItem('pookalories.entry-choice.v1'); } catch { /* restricted storage */ }
        setEntryMode('authenticated');
      }} onGuestContinue={() => {
        try { localStorage.setItem('pookalories.entry-choice.v1', 'guest'); } catch { /* local mode remains usable */ }
        setEntryMode('guest');
      }}/></div>
    </div>
    <p className="entry-footnote">Ohne Login bleiben deine Daten auf diesem Gerät. Mit einem Konto kannst du sie zwischen Geräten synchronisieren.</p>
  </div>;

  return <div className="app-shell">""", "entry screen render")


# Add welcome-screen support to the existing Supabase authentication panel.
auth_path = root / "src/components/AuthPanel.tsx"
auth = auth_path.read_text()
auth = replace_once(auth, "export default function AuthPanel() {", """type AuthPanelProps = {
  variant?: 'settings' | 'welcome';
  onAuthSuccess?: () => void;
  onGuestContinue?: () => void;
};

export default function AuthPanel({ variant = 'settings', onAuthSuccess, onGuestContinue }: AuthPanelProps) {""", "AuthPanel props")
auth = replace_once(auth, "setUser(session?.user ?? null);\n      if (session?.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {", "setUser(session?.user ?? null);\n      if (session?.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {\n        onAuthSuccess?.();", "AuthPanel state listener")
auth = replace_once(auth, "setUser(data.session?.user ?? null);\n          setMessage('Google-Anmeldung erfolgreich.');", "setUser(data.session?.user ?? null);\n          onAuthSuccess?.();\n          setMessage('Google-Anmeldung erfolgreich.');", "AuthPanel OAuth callback")
auth = replace_once(auth, "if (active) setUser(data.session?.user ?? null);", "if (active) {\n          setUser(data.session?.user ?? null);\n          if (data.session?.user) onAuthSuccess?.();\n        }", "AuthPanel restored session")
auth = replace_once(auth, "setUser(data.session ? data.user : null);\n        setMessage(data.session", "setUser(data.session ? data.user : null);\n        if (data.session?.user) onAuthSuccess?.();\n        setMessage(data.session", "AuthPanel signup")
auth = replace_once(auth, "setUser(data.user);\n        setMessage('Anmeldung erfolgreich.", "setUser(data.user);\n        onAuthSuccess?.();\n        setMessage('Anmeldung erfolgreich.", "AuthPanel login")
auth = replace_once(auth, '<section className="card auth-card">', '<section className={"card auth-card" + (variant === \\'welcome\\' ? \\' auth-card-welcome\\' : \\'\\')}>', "AuthPanel class")
auth = replace_once(auth, "<h2>Dein Pookalories-Konto</h2>\n      <span>{user ? 'CLOUD AKTIV' : 'CLOUD-KONTO'}</span>", "<h2>{variant === 'welcome' ? 'Melde dich an' : 'Dein Pookalories-Konto'}</h2>\n      <span>{user ? 'CLOUD AKTIV' : variant === 'welcome' ? 'KONTO & CLOUD' : 'CLOUD-KONTO'}</span>", "AuthPanel heading")
auth = replace_once(auth, '<p className="settings-copy">Melde dich mit deiner E-Mail-Adresse an. Die gespeicherten Werte dieses Kontos ersetzen die lokalen Standardwerte. Änderungen werden anschließend automatisch mit diesem Konto synchronisiert.</p>', '<p className="settings-copy">{variant === \\'welcome\\' ? \\'Melde dich an oder erstelle ein kostenloses Konto, um deine Einträge sicher zu synchronisieren. Du kannst Pookalories auch ohne Konto ausprobieren.\\' : \\'Melde dich mit deiner E-Mail-Adresse an. Die gespeicherten Werte dieses Kontos ersetzen die lokalen Standardwerte. Änderungen werden anschließend automatisch mit diesem Konto synchronisiert.\\'}</p>', "AuthPanel intro")
auth = replace_once(auth, '<button className="secondary-button google-auth" disabled={busy} onClick={() => void google()}><b>G</b> Mit Google fortfahren</button>', '<button className="secondary-button google-auth" disabled={busy} onClick={() => void google()}><b>G</b> Mit Google fortfahren</button>\n      {variant === \\'welcome\\' && <button type="button" className="guest-continue-button" onClick={onGuestContinue}>Ohne Login fortfahren</button>}', "AuthPanel guest button")
auth_path.write_text(auth)

app_path.write_text(app)

# Extend the JSON body limit and add Gemini's multimodal photo endpoint.
server = server_path.read_text()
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
styles_path.write_text(styles_path.read_text() + styles)

print('Applied Pookalories 0.8.0 photo meal recognition, live barcode scanning and speech dictation.')
