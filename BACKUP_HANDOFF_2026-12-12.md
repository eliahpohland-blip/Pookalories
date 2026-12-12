# Pookalories – Backup & Übergabestand

Stand: 2026-12-12
Repository: https://github.com/pookalories/Pookalories
Gesicherter Main-Stand: `82ee5171c23878b77143cc554badae169bf013bf`
Backup-Branch: `backup/2026-12-12-priority-work-82ee517`

## Letzte Änderungen
- Rezeptgenerator: Ausgabe wird auf sieben vollständige Rezepte normalisiert und auf 2 Frühstück, 2 Mittagessen, 2 Abendessen und 1 Snack geprüft.
- Gemini-Ausgabebudget und Backend-Timeout für Rezeptideen erhöht; Client wartet bis zu 65 Sekunden.
- Basis-Fallbacks auf sieben Rezepte erweitert, einschließlich veganer Fallbacks.
- Parser: Bei vorhandenem Gemini-Key wird der gesamte Satz immer zur Kontextprüfung gesendet, auch wenn die lokale Erkennung keine unbekannten Begriffe meldet.
- Gemini kann eindeutig unvollständige lokale Produktnamen präzisieren, ohne Menge und Nährwerte der lokalen Schätzung zu überschreiben.
- Einstellungen: Tagesziele und Gemini-Key sind zunächst gesperrt; Bearbeiten schaltet die Eingabe frei. Gemini-Key-Änderung verlangt eine ausdrückliche Sicherheitsbestätigung. Serveradresse wird nicht mehr in den Einstellungen angezeigt.
- Dashboard: Kompakt und Fokus besitzen nun eigenständige Layout-Regeln, die auch nach den späteren Responsive-CSS-Regeln greifen.
- Freunde/Rangliste: Top 3 als visuelles Podium, eigener Rang hervorgehoben. Bestehende Freundschafts- und Scorelogik unverändert.
- Fitness: Schrittlesung abstrahiert Health Connect (Android) und Apple HealthKit (iOS-Plugin-Pfad). Renpho ist nicht direkt per Hersteller-API angebunden; Daten kommen nur über eine native Gesundheitsplattform, wenn sie dort tatsächlich veröffentlicht werden.
- README aktualisiert; Backend-JavaScript-Syntax wird jetzt im CI separat geprüft.

## CI-Status
Workflow-Run: 49002516587
URL: https://github.com/pookalories/Pookalories/actions/runs/49002516587
- Parser-/Fitness-/Daily-Quest-Tests: erfolgreich
- Backend-Syntaxprüfung: erfolgreich
- TypeScript-/Vite-Web-Build: erfolgreich
- GitHub Pages: erfolgreich
- Android-APK-Build: zum Zeitpunkt des Backups noch in Bearbeitung; keine APK aus diesem Run bestätigt.

## Offene Prüfungen
1. Android-Build erfolgreich abschließen und neue APK extrahieren.
2. Rezeptgenerator mit echtem Gemini-Key testen; Fehlerantwort und sieben vollständige Rezepte verifizieren.
3. Parser mit Kontextfällen (Markennamen, zusammengesetzte Gerichte, Tippfehler) mit echtem Gemini-Key testen.
4. Einstellungen und Dashboard-Layouts auf Desktop und Android prüfen.
5. Freunde-Podium visuell auf verschiedenen Bildschirmgrößen prüfen.
6. Health Connect auf Android mit einer Quelle testen, die tatsächlich Schritte in Health Connect schreibt.
7. iOS-Projekt ist noch nicht eingerichtet; Apple HealthKit-Codepfad ist vorbereitet, aber nicht auf einem iPhone testbar.
8. Renpho hat keine direkte Integration; verfügbare Datenarten über Renpho-Synchronisierung prüfen.

## Arbeitsregeln
- Ausschließlich am Repository `pookalories/Pookalories` arbeiten.
- Store bleibt außerhalb des Umfangs.
- Cloud-Synchronisierung bleibt unangetastet, solange sie zuverlässig funktioniert.
- Keine unnötigen Refactorings: Never change a running system.
- Nach jedem neuen erfolgreichen Push einen Backup-Checkpoint anlegen; automatisierte Kontrolle prüft stündlich und sichert nur erfolgreiche Validierungs-Builds.
