# Pookie Store

Eigenständige Store-Oberfläche für mehrere Apps. Pookalories ist der erste Katalogeintrag. Der Store ist ausdrücklich **nicht** in Pookalories eingebaut.

## Aktueller Stand

Dies ist das unabhängige Frontend-Grundgerüst mit Play-Store-inspirierter Navigation:
- Entdecken, Apps, Updates und Bibliothek
- Admin-/Entwicklerbereich als UI-Konzept
- Release-Entwurf mit Version, Plattform, Changelog und Download-URL
- Mobile-responsive Darstellung

Die Admin-Oberfläche ist aktuell ein Frontend-Prototyp. Sie authentifiziert noch keinen Admin, lädt noch keine APK sicher hoch und sendet noch keine Push-Mitteilungen. Die Update-Schaltfläche ist deshalb noch nicht mit einem echten Download verbunden.

## Verbindliche Zielarchitektur

1. **Store-Backend:** eigenständige API und Datenbank, getrennt vom Pookalories-Frontend.
2. **Admin-Rollen:** serverseitig geprüfte Admin-Berechtigung; niemals nur ein versteckter Button im Browser.
3. **App-Katalog:** App-ID, Name, Beschreibung, Icon, Screenshots, unterstützte Plattformen und Sichtbarkeit.
4. **Releases:** Version, Build-Nummer, Changelog, Mindestversion, Datei, SHA-256-Prüfsumme, Signatur-/Paketinformationen, Veröffentlichungsstatus und Datum.
5. **Dateiverteilung:** APKs in privatem Objektspeicher; Downloads über kurzlebige signierte URLs. Keine APK-Dateien in Git.
6. **Update-Erkennung:** Store-Clients melden installierte App-IDs und Versionen; Backend antwortet mit verfügbaren Releases.
7. **Benachrichtigungen:** serverseitige Push-Auslösung bei Veröffentlichung, nur an Nutzer mit Store-Installation/Registrierung und aktivierter Berechtigung. In-App-Postfach als Fallback.
8. **Android-Installation:** Download im Store, Integritätsprüfung, anschließend Android-Paketinstaller. Normale Android-Apps können Updates nicht still im Hintergrund installieren.
9. **Web-Apps:** Store verlinkt auf die veröffentlichte Web-App; Web-Deployments aktualisieren sich über den Hosting-Anbieter.
10. **Signaturkontinuität:** APK-Updates müssen mit demselben App-ID-/Signatur-Schlüssel wie die installierte Version signiert sein.

## Geplante API

- `GET /api/store/apps` – veröffentlichte Apps
- `GET /api/store/apps/:appId` – App-Detailseite
- `GET /api/store/apps/:appId/releases/latest?platform=android` – aktuelles Release
- `POST /api/store/admin/apps` – App anlegen (Admin)
- `POST /api/store/admin/releases` – Release-Metadaten anlegen (Admin)
- `POST /api/store/admin/releases/:id/upload-url` – sichere Upload-URL anfordern (Admin)
- `POST /api/store/admin/releases/:id/publish` – Release veröffentlichen und Push-Job auslösen (Admin)
- `POST /api/store/devices/register` – Store-Installation/Push-Token registrieren
- `GET /api/store/updates` – Updates für registrierte Apps/Installationen
- `GET /api/store/notifications` – Benachrichtigungs-Postfach

## Noch benötigte Infrastruktur

- Eigene Store-URL/Hosting-Service und Store-Backend
- Datenbanktabellen für Apps, Releases, Installationen, Geräte und Benachrichtigungen
- Privater Datei-/Objektspeicher
- Admin-Authentifizierung und Rollenprüfung
- Push-Anbieter und Android-Benachrichtigungsberechtigung
- Signierter Android-Release-Build und sicher verwahrter Signaturschlüssel

**Wichtig:** Das Store-Frontend kann unabhängig deployed werden. Die Backend- und Push-Funktionen müssen vor einem echten öffentlichen Release ergänzt und getestet werden.