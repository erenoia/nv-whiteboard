# Publishing Whiteboard to Google Play Store

- **App Name (Play Store & Launcher):** `Whiteboard`
- **Package ID:** `com.erenoia.whiteboard`
- **Production Web & API Domain:** `https://erenoia-whitboard.vercel.app`
- **Privacy Policy URL (required by Play Console):** `https://erenoia-whitboard.vercel.app/privacy`

## 1. Prerequisites on Windows
1. Install **Android Studio** (includes the Android SDK & `platform-tools`), then set `ANDROID_HOME` (typically `%LOCALAPPDATA%\Android\Sdk`).
2. Java 21 LTS is already installed on this machine.

## 2. Generate a Release Keystore (once)
Run in PowerShell (keep `erenoia-release.jks` and passwords safe — never commit `.jks` to git):
```powershell
keytool -genkey -v -keystore erenoia-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias whiteboard
```

## 3. Sync Web Build & Build Signed AAB
```powershell
npm.cmd run android:sync
Set-Location android
.\gradlew.bat bundleRelease
```
Open `android/` in Android Studio (`npm.cmd run android:open`) -> **Build > Generate Signed Bundle / APK > Android App Bundle (`.aab`)**, select `erenoia-release.jks`, and generate `app-release.aab`.

## 4. Play Console Checklist
- **Store Listing:** Title `Whiteboard`, App icon `public/icon-512.png` (512×512 PNG), Feature graphic 1024×500.
- **Privacy Policy:** `https://erenoia-whitboard.vercel.app/privacy`
- **Data Safety:** Local-first storage (`IndexedDB`), optional Google Drive backup (`drive.file` scope), optional AI prompts/snips sent only when user clicks Send.
- **OAuth Note:** Update Google Cloud OAuth authorized redirect URI to `https://erenoia-whitboard.vercel.app/api/auth/callback` and set Vercel `APP_URL=https://erenoia-whitboard.vercel.app`.
