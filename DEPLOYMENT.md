# Online deployment

The app uses a Node.js server and SQLite. `render.yaml` configures a paid Render web service with a persistent disk, an automatically generated session secret, and a health check. The planner and Android installer are served from the same HTTPS URL.

## Deploy

1. Create a private Git repository in an account you control and add this project. Keep `data/`, `.env` files, and signing keys out of the repository; `.gitignore` excludes them. The cloud service starts with a new, empty database, so local accounts and records are not uploaded.
2. In Render, create a **Blueprint** from that private repository and apply `render.yaml`. The service uses a paid Starter instance and a 1 GB persistent disk; check Render's current pricing before confirming.
3. Wait for Render to show the service's HTTPS URL and verify `/healthz`.
4. Configure the Android build with that URL, then replace the root `NEET-Planner.apk` in the repository and redeploy:

   ```powershell
   cd android
   .\gradlew.bat assembleDebug -PplannerServerUrl=https://your-service.onrender.com
   Copy-Item .\app\build\outputs\apk\debug\app-debug.apk ..\NEET-Planner.apk
   ```

5. Share `https://your-service.onrender.com/download.apk` with friends. The APK opens the same service by default.

The current app is a debug installer for testing. A later Play Store release needs a signed release bundle, a stable HTTPS server URL, and the required privacy and account-deletion disclosures and flows.
