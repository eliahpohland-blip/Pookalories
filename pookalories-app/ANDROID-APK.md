# Pookalories für Android (APK)

Pookalories nutzt Capacitor als native Android-WebView-App.

## APK automatisch bauen

1. Projekt in ein GitHub-Repository hochladen.
2. Unter **Actions** den Workflow **Build Android APK** auswählen.
3. **Run workflow** starten.
4. Nach erfolgreichem Lauf das Artefakt **Pookalories-Android-APK** herunterladen und `app-debug.apk` installieren.

Der Workflow erzeugt das Android-Projekt und baut eine Debug-APK. Für den Play Store ist später ein signierter Release-Build erforderlich.

## Online-KI verbinden

1. Backend mit `render.yaml` deployen und `GROQ_API_KEY` als geheime Umgebungsvariable setzen.
2. In der Android-App **Einstellungen → Online-KI verbinden** öffnen.
3. Die HTTPS-Adresse des Render-Dienstes eintragen, z. B. `https://dein-dienst.onrender.com`.

Die URL wird lokal gespeichert. Der API-Schlüssel gehört ausschließlich auf den Server.

## Lokal mit Android Studio

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
