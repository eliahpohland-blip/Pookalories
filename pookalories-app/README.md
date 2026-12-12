# Pookalories — Version 0.10.9

Pookalories ist eine responsive Ernährungs- und Fitness-Tracking-App mit React, TypeScript, IndexedDB, Supabase und einem separaten Express-Backend. Die App bietet lokale Datenspeicherung sowie optionale Anmeldung und kontobasierte Synchronisierung.

## Funktionen

- Dashboard mit Kalorienübersicht, Makros, Mahlzeiten, Wasser und Aktivitätskalorien
- Drei Dashboard-Layouts: Ausgewogen, Kompakt und Fokus
- Daily Quests, Fortschritt, Pookie-Belohnungsanimationen und Community-Funktionen
- Wochenkalender von Montag bis Sonntag; vergangene Tage können nachträglich bearbeitet werden
- Freitext-Parser mit lokaler Erkennung und optionaler Gemini-Kontextprüfung
- Lebensmittelkatalog, eigene Produkte, Favoriten, Open Food Facts Suche und Barcode-Scan
- KI-Rezeptgenerator mit sieben Ideen (2 Frühstück, 2 Mittagessen, 2 Abendessen, 1 Snack), veganem Filter und lokalen Basisrezepten als Fallback
- Fotoanalyse und Spracheingabe in unterstützten nativen App-Builds
- Wassertracking in Flaschen-/Portionsgrößen
- Trainingspläne, Workout-Protokoll und Übungsdatenbank
- Schrittlesung über Health Connect auf Android; das verwendete Capacitor-Health-Plugin unterstützt außerdem Apple HealthKit auf iOS, sobald ein iOS-Native-Build eingerichtet ist
- Freundescodes, Freundschaftsanfragen und gemeinsamer Aktivitäts-Score
- Hell-/Dunkelmodus, Datenexport und -import

## Lokal starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
cp server/.env.example .env
npm run dev
```

Vite startet das Frontend (standardmäßig `http://localhost:5173`), der Express-API-Server läuft auf Port 8787.

## Google Gemini konfigurieren

Pookalories nutzt den persönlichen Google-Gemini-Key des Nutzers. Der Key wird in der App in den Einstellungen hinterlegt und als Request-Header an den Express-Server übergeben. Er gehört nicht in eine öffentliche `VITE_`-Variable oder ins Repository.

Google AI Studio: https://aistudio.google.com/apikey

Gemini-Nutzung unterliegt den Modell- und Kontingentlimits von Google. Ein kostenloses Kontingent ist nicht unbegrenzt und kann sich ändern. Die App bietet lokale Basisfunktionen und Rezept-Fallbacks, wenn keine KI-Verbindung verfügbar ist.

## Build und Tests

```bash
npm run test:meal-parser
npm run build
```

Der Android-Build wird über GitHub Actions erstellt. Ein erfolgreicher CI-Build bestätigt automatisierte Tests, TypeScript-/Vite-Build und APK-Erstellung. Er ersetzt keine Tests auf einem echten Android-Gerät. Kamera, Barcode-Scan, Spracheingabe, Health Connect und Live-Backend-Verhalten müssen zusätzlich auf unterstützten Geräten und Konten geprüft werden.

## Datenhaltung und Datenschutz

- Ernährungseinträge, Wasser, Gewicht, Workouts und Einstellungen werden lokal in IndexedDB gespeichert.
- Angemeldete Nutzer können ihren Datenstand mit ihrem Pookalories-Konto synchronisieren.
- Der Gemini-Key wird kontobezogen synchronisiert und zusätzlich lokal für API-Anfragen bereitgestellt.
- Der Freitext-Parser analysiert zuerst lokal. Wenn ein Gemini-Key vorhanden ist, wird der gesamte eingegebene Satz zusätzlich an die Gemini-Route gesendet, um Kontext, Produktnamen und fehlende Zutaten zu prüfen.
- KI-Schätzungen sind Näherungswerte. Mengen und Nährwerte müssen vor dem Speichern geprüft werden.
- Open Food Facts ist ein externer Dienst; Produktsuchen übermitteln Suchbegriffe bzw. Barcodes.
- Schritt- und Gesundheitsdaten werden nur nach nativer Berechtigungsfreigabe gelesen. Auf Android erfolgt dies über Health Connect; auf iOS über Apple HealthKit, sofern ein iOS-Projekt bereitgestellt wird.

## Fitness-Datenquellen

Auf Android liest Pookalories Schritte über Health Connect. Andere Fitness-Apps und Wearables können ihre Schrittaufzeichnungen in Health Connect bereitstellen; Nutzer müssen Pookalories den Lesezugriff ausdrücklich erlauben. Auf iOS ist die gemeinsame Plugin-Schnittstelle für Apple HealthKit vorgesehen.

Für Renpho Health ist in der aktuellen App keine direkte Hersteller-API integriert. Renpho dokumentiert die Synchronisierung von Gewicht bzw. Körpermesswerten mit unterstützten Gesundheitsdiensten; Schrittwerte sollten über die jeweilige Plattform (Health Connect oder Apple Health) kommen, sofern Renpho oder eine andere App sie dort tatsächlich bereitstellt. Eine direkte Integration wird erst nach Prüfung einer unterstützten öffentlichen Schnittstelle ergänzt.

## Community und soziale Daten

Freundescodes und Scores verwenden die Supabase-Community-Tabellen und RPC-Funktionen aus den SQL-Migrationen unter `supabase/migrations/`. Die Community teilt keine Ernährungstagebücher, Kalorien oder Körpergewichtswerte.

## Wichtige technische Hinweise

- Die Serveradresse ist Teil der App-Konfiguration und wird Nutzern nicht als veränderbare Einstellung angeboten.
- Die Cloud-Synchronisierung wird in diesem Arbeitsstand nicht verändert.
- Der README-Stand dokumentiert den Codeumfang; die tatsächliche Verfügbarkeit von Supabase-/Render-Diensten sowie native Gerätefunktionen muss separat überprüft werden.
