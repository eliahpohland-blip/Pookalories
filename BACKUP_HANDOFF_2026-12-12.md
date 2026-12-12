# Pookalories – Backup & Übergabestand

Stand: 2026-12-12
Repository: https://github.com/pookalories/Pookalories
Arbeitsbranch: main
Gesicherter Stand: `08328f971fa3adb0659652a9796a69e4897f79a8`
Backup-Branch: `backup/2026-12-12-successful-build-08328f9`

## Letzter erfolgreicher Build
- GitHub Actions Run: 48994166025
- Ergebnis: erfolgreich
- Workflow: Tests, Web-Build/Pages und Android-APK-Build
- Artifact: Pookalories-dashboard-test-build (ID 16625136748)
- APK: Pookalories 0.10.9
- Hinweis: CI-Erfolg ist bestätigt; kein echter Geräte-Starttest durch ChatGPT durchgeführt.

## Zuletzt umgesetzt
- Rezeptgenerator auf sieben Vorschläge erweitert: 2 Frühstück, 2 Mittagessen, 2 Abendessen, 1 Snack.
- Rezeptansicht zeigt die sieben Vorschläge gemeinsam statt nur die aktive Mahlzeit.
- Rezeptcache und Validierung auf sieben Rezepte angepasst; Timeout für Rezeptanfragen auf 35 Sekunden erhöht.
- Fallback-Rezeptlisten (normal/vegan) auf sieben Einträge erweitert.
- Dashboard-Aktivitätsanzeige zeigt die Kalorien aus erfassten Workouts statt eines festen Nullwerts.
- Bereits vorher vorhanden: Dashboard-Layouts, Daily Quests und Belohnungslogik, Wochenkalender Montag–Sonntag mit rückwirkender Bearbeitung, Pookie-Icon, Kamera-/Barcode-/OAuth-Konfiguration und Health-Connect-Grundintegration.

## Nächste Aufgaben / offene Prüfungen
1. Cloud-Sync gegen gegenseitiges Überschreiben absichern (optimistische Versionsprüfung/CAS); keine ungetestete Merge-Logik einbauen.
2. Veraltete README-Dokumentation aktualisieren.
3. Auf echtem Android-Gerät testen: App-Start/Blank-Screen, Kamera, Barcode-Scanner, Diktat und Health Connect.
4. Supabase-/Render-Livezustand separat prüfen; CI beweist nicht, dass die Live-Dienste korrekt konfiguriert sind.
5. Keine Aussagen über echten Gerätetest treffen, solange dieser nicht durchgeführt wurde.

## Arbeitsregeln
- Ausschließlich am Repository `pookalories/Pookalories` arbeiten.
- Store ist ausdrücklich außerhalb des Umfangs.
- Nach jedem neuen erfolgreichen Push bzw. erfolgreich abgeschlossenen CI-Build einen neuen Backup-Branch/Checkpoint anlegen und diesen Übergabestand aktualisieren.
- Bei jedem Checkpoint Commit-SHA, Build-Run und Ergebnis festhalten.
