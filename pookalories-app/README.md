# Pookalories — Version 0.7.1

Eine responsive Ernährungs-Tracking-App mit React, TypeScript und IndexedDB. Die Anwendung ist lokal-first: Tagebucheinträge, Wasser, Gewicht, Ziele und Chatverlauf bleiben im Browser gespeichert, auch wenn der Browser geschlossen wird.

## Enthalten

- Dashboard mit Kalorienring, Makros, Mahlzeiten und Wassertracking
- Lebensmittel- und Barcode-Suche über Open Food Facts
- Ernährungstagebuch mit Mengenberechnung und Löschen von Einträgen
- Freitext-Mahlzeitenerfassung mit lokaler Erkennung plus optionaler Pookie-KI-Prüfung für zusätzliche Zutaten, Umgangssprache und zusammengesetzte Gerichte
- Durchschnittliche Portionsschätzung mit bearbeitbaren Grammangaben und Makro-Vorschau
- Schätzsicherheits-Prozentsatz für Freitext-Mahlzeiten sowie Datenqualitätswert für Datenbankprodukte
- Nicht erkannte Zutaten werden ausdrücklich angezeigt; unvollständige Schätzungen können nicht versehentlich gespeichert werden
- KI ergänzt nur lokal noch nicht erkannte Bestandteile, schätzt Mengen und Durchschnittsnährwerte und weist nicht sicher identifizierbare Zutaten separat aus
- Eigene Lebensmittel mit Marke, Nährwerten pro 100 g, Standardportion und individuellen Erkennungsnamen
- Favoriten für Produkte aus Open Food Facts und eigene Lebensmittel
- Eigene Lebensmittel und Favoriten werden auch bei der Freitext-Mahlzeitenerkennung berücksichtigt
- Gewichtseinträge und Tagesübersicht
- Hell-/Dunkelmodus
- JSON-Backup exportieren und importieren
- Datenmodell mit getrennten Tabellen für Profil, Lebensmittel, Tagebuch, Wasser, Gewicht und Chat
- Pookie-AI-Serverroute, die den API-Schlüssel ausschließlich serverseitig liest
- Optionale SQL-Grundlage für spätere Supabase-Konten und Cloud-Synchronisierung

## Lokal starten

Voraussetzung: Node.js 20 oder neuer.

```bash
npm install
cp server/.env.example .env
npm run dev
```

Öffne anschließend die von Vite angezeigte lokale Adresse (normalerweise `http://localhost:5173`). Der API-Server läuft separat auf `http://127.0.0.1:8787`.

## Pookie AI konfigurieren

1. Erstelle einen kostenlosen API-Schlüssel bei GroqCloud unter https://console.groq.com/keys. Der kostenlose Tarif ist kontingentiert; er ist nicht unbegrenzt.
2. Trage ihn in die lokale `.env`-Datei ein:

```env
AI_PROVIDER=groq
GROQ_API_KEY=...
AI_MODEL=openai/gpt-oss-120b
AI_REQUESTS_PER_MINUTE=8
AI_CHAT_MAX_OUTPUT_TOKENS=8192
PORT=8787
```

3. Starte `npm run dev` neu.

Der Groq-Schlüssel gehört ausschließlich in `.env` auf den Server. Er darf nicht in `src/`, nicht in eine `VITE_`-Variable und nicht in ein öffentliches Repository eingetragen werden. Die App verwendet den OpenAI-kompatiblen Groq-Endpunkt mit `openai/gpt-oss-120b`.

**Kostenhinweis:** Pookalories enthält keine Paywall. Eine externe KI-API kann trotzdem nutzungsabhängige Kosten verursachen. Groq bietet einen dauerhaft verfügbaren kostenlosen Tarif mit Nutzungsgrenzen. Laut aktueller Dokumentation gelten für `openai/gpt-oss-120b` 30 Anfragen pro Minute, 1.000 pro Tag, 8.000 Tokens pro Minute und 200.000 Tokens pro Tag. Diese Grenzen können sich ändern; bei Überschreitung werden Anfragen abgewiesen. Es gibt keinen seriösen Online-LLM-Dienst, der kostenlose und unbegrenzte Nutzung garantiert. Für eine dauerhaft kostenfreie öffentliche KI-Nutzung wäre später ein selbst gehostetes Modell oder eine bewusst begrenzte Kostenübernahme nötig.

## Produktions-Build

```bash
npm run build
```

Das Frontend landet anschließend im Ordner `dist/`. Der API-Server sollte in der Bereitstellung über einen Reverse Proxy unter derselben Domain erreichbar gemacht werden. Die lokale Vite-Proxy-Konfiguration gilt nur für die Entwicklung.

## Datenhaltung und Datenschutz

- Lokale Datenspeicherung erfolgt in IndexedDB (`PookaloriesDB`).
- Es gibt aktuell keine Benutzerkonten und keine Cloud-Synchronisierung.
- Backups werden als JSON-Datei exportiert und können wieder importiert werden.
- Open Food Facts ist ein externer Dienst; eine Produktsuche sendet den Suchbegriff bzw. Barcode dorthin.
- Chat-Nachrichten werden lokal gespeichert. Bei aktivierter Pookie AI werden die neue Nachricht, bis zu acht vorherige Chat-Nachrichten und grobe Tages-Summen an den Server und zur Antwortgenerierung an den konfigurierten KI-Anbieter übertragen. Aktiviere die KI erst, nachdem du Datenschutzhinweise und Anbieterbedingungen geprüft hast.

## Eigene Lebensmittel und Favoriten

Eigene Produkte lassen sich mit Name, Marke, Kalorien, Protein, Kohlenhydraten und Fett pro 100 g anlegen. Zusätzlich kann eine Standardportion und eine Liste alternativer Erkennungsnamen gepflegt werden. Produkte aus Open Food Facts können über den Stern als Favoriten lokal gespeichert werden. Eigene Produkte und Favoriten erscheinen im persönlichen Katalog. Sie werden im JSON-Backup mit exportiert und beim Import eines v2-Backups wiederhergestellt. Ältere v1-Backups bleiben importierbar; sie verändern den persönlichen Lebensmittelkatalog nicht.

Favorisierte Markenprodukte und eigene Lebensmittel können auch beim Freitext-Tracking erkannt werden. Die verwendeten Nährwerte stammen dann aus dem gespeicherten Produktdatensatz. Die automatische Portionsmenge bleibt eine Schätzung, sofern der Nutzer keine Menge angibt.

## Freitext-Mahlzeitenschätzung

Im Tagebuch kann eine Mahlzeit in Alltagssprache beschrieben werden. Zuerst analysiert ein lokaler Referenzkatalog die Eingabe mit typischen Portionsgrößen und generischen Nährwerten. Anschließend kann Pookie AI dieselbe Beschreibung prüfen und zusätzliche Zutaten ergänzen, die der lokale Katalog nicht erkannt hat. Erkannte Komponenten, angenommene Gramm-Mengen und Summen lassen sich vor dem Speichern prüfen und anpassen. Nicht erkannte Wörter werden angezeigt und blockieren das Speichern, damit Zutaten nicht stillschweigend fehlen.

Der Prozentwert ist eine **heuristische Schätzsicherheit**, keine statistisch gemessene Trefferquote und keine Garantie für die tatsächliche Genauigkeit. Er berücksichtigt, ob eine Zutat erkannt wurde und ob ihre Portionsgröße geraten oder ausdrücklich angegeben wurde. Markenprodukte, Rezeptvarianten und die tatsächliche Portionsgröße können abweichen. Für genauere Werte sollte das Produkt über die Datenbanksuche oder den Barcode ausgewählt werden.

Die lokale Erkennung funktioniert auch ohne KI-Verbindung. Wenn `GROQ_API_KEY` auf dem Server konfiguriert ist, wird zusätzlich `/api/ai/meal-estimate` aufgerufen. Die KI erhält den Freitext, die bereits lokal erkannten Lebensmittel und lokal nicht zugeordnete Wörter. Sie ergänzt fehlende Bestandteile und kann lokale Tippfehler/Aliase ausdrücklich als aufgelöst markieren, damit keine irrtümlichen unbekannten Wörter übrig bleiben. Lokal erkannte Nährwerte bleiben dabei erhalten. KI-Ergänzungen werden mit vorsichtigerer Schätzsicherheit markiert; nicht identifizierbare Zutaten bleiben sichtbar und blockieren das Speichern. Bei API-Fehlern bleibt die lokale Schätzung erhalten.

**Wichtig:** Für die KI-Prüfung ist ein gültiger Groq-API-Schlüssel erforderlich. Der kostenlose Tarif hat feste Limits; ein kostenpflichtiges Upgrade ist nicht aktiviert. Die Eingabe der Mahlzeit und die lokal erkannten Lebensmittel werden an den konfigurierten KI-Anbieter übertragen. Prüfe dessen Datenschutz- und Abrechnungsbedingungen.

## Geplante nächste Schritte

1. Supabase-Authentifizierung und Synchronisierung (SQL-Grundlage liegt in `supabase/schema.sql`).
2. Gespeicherte Rezepte mit automatisch berechneten Nährwerten.
3. Kamera-Barcode-Scanner.
4. KI-Fotoanalyse mit expliziter Einwilligung und Kostenlimit.
5. Wochen- und Monatsstatistiken sowie Körpergewicht-Diagramm.

## Datenquellen

Lebensmittelinformationen werden über [Open Food Facts](https://world.openfoodfacts.org/) abgerufen. Prüfe bei wichtigen Ernährungsentscheidungen immer die Produktverpackung; Datenbankangaben können unvollständig oder fehlerhaft sein.

## Prüfstatus dieses Arbeitsstands

Der Freitext-Parser wurde um zusätzliche Tests für Erzählwörter, belegte Speisen und doppelte Erkennung von Eiern als Rührei ergänzt. Die KI-Zusammenführung unterdrückt außerdem offensichtliche Namensvarianten bereits erkannter Lebensmittel. Der API-Aufruf deaktiviert die Speicherung der Responses beim Anbieter (`store: false`).

Die Freitext-Tests laufen mit 18 von 18 erfolgreichen Fällen; `node --check server/index.js` ist ebenfalls erfolgreich. Ein vollständiger `npm run build` konnte hier nicht abgeschlossen werden, weil die Installation der npm-Abhängigkeiten in dieser Umgebung nicht rechtzeitig fertig wurde. Nach `npm install` bitte `npm run build` ausführen und eventuelle Typfehler prüfen.

## Online-Betrieb

Das Frontend und der Express-API-Server laufen im Produktionsbetrieb gemeinsam in einem Hosting-Dienst. Ein `render.yaml` für einen kostenlosen Render-Webdienst ist enthalten. Setze dort `AI_PROVIDER=groq`, `GROQ_API_KEY`, `AI_MODEL=openai/gpt-oss-120b` und `PORT` als Server-Umgebungsvariablen. Der API-Schlüssel darf nicht in den Browser-Build gelangen. Für lokale Entwicklung erstellt man aus `server/.env.example` eine `.env` im Projektstamm. Für den öffentlichen Betrieb sind zusätzlich HTTPS, eine passende Domain/Reverse-Proxy-Konfiguration, Schutz vor Missbrauch und Datenschutzinformationen erforderlich.

Die kostenlose Groq-Nutzung ist für Entwicklung und geringe Nutzung gedacht, nicht als unbegrenzte Produktionsgarantie. Das lokale Rate-Limit der App ist zusätzlich aktiv. Die maximale Antwortlänge des Chat-Endpunkts wird über `AI_CHAT_MAX_OUTPUT_TOKENS` eingestellt; das Modell und der Anbieter setzen darüber hinaus eigene Grenzen.


## Änderungen in 0.7.1

- KI darf lokale Parser-Unbekannte explizit als Tippfehler/Alias auflösen (z. B. „cusine“ → „Cuisine“).
- Die unbekannten lokalen Wörter werden der KI zur Prüfung mitgegeben.
- Striktes JSON-Schema für die Groq-Mahlzeitenanalyse aktiviert (GPT-OSS 120B wird dafür unterstützt).
- Begrenzte Upstream-Zeitüberschreitung und ein Retry, damit die Oberfläche nicht unbegrenzt auf eine KI-Antwort wartet.
- Parser-/Merge-Tests: 19 Fälle.


## Rezeptideen (0.7.2)

- Neuer eigener Tab **Rezeptideen** mit vier KI-generierten Vorschlägen: Frühstück, Mittagessen, Abendessen und Snack.
- Auf dem Dashboard erscheint eine kompakte Idee pro Mahlzeit.
- Rezepte enthalten Zutaten für eine Person, Zubereitungsschritte, Zeit- und grobe Nährwertangaben sowie flexible Austauschideen.
- Rezeptideen werden pro Kalendertag lokal zwischengespeichert; neue Vorschläge können manuell angefordert werden.
- Über **Als Mahlzeit übernehmen** werden die Zutaten in die Freitext-Mahlzeitenerfassung übernommen und vor dem Speichern erneut durch Pookie analysiert.
- Die Rezeptgenerierung nutzt denselben serverseitigen KI-Anbieter und API-Schlüssel wie Pookie AI. Ohne konfigurierte Online-KI kann die Funktion keine neuen Vorschläge laden.
- Nährwerte von KI-Rezepten sind Orientierungswerte und werden beim Tracken erneut analysiert.


## Android-App

Pookalories kann mit Capacitor als Android-App gebaut werden. Siehe [`ANDROID-APK.md`](./ANDROID-APK.md). Der GitHub-Actions-Workflow `.github/workflows/android-apk.yml` erzeugt eine Debug-APK als Workflow-Artefakt. Für die Online-KI muss in der App unter Einstellungen die HTTPS-Adresse des deployten Pookalories-Servers hinterlegt werden.
