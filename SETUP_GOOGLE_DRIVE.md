# Setting Up Google Drive Sync for nvn Whiteboard

nvn Whiteboard syncs directly from your browser to a dedicated **`nvn Whiteboard`** folder in your personal Google Drive using Google Identity Services (no backend server required) and the minimal, privacy-safe `drive.file` scope (it can only access files it creates).

---

## 3-Minute Google Cloud Console Setup

1. **Create a Project**
   - Go to the [Google Cloud Console](https://console.cloud.google.com/).
   - Click the project selector at the top-left and choose **New Project**.
   - Name it `nvn-whiteboard` (or anything you like) and click **Create**.

2. **Enable the Google Drive API**
   - In the left menu, go to **APIs & Services → Library**.
   - Search for **Google Drive API**, select it, and click **Enable**.

3. **Configure the OAuth Consent Screen**
   - Go to **APIs & Services → OAuth consent screen** (or **Google Auth platform → Branding / Audience**).
   - Choose **External** user type and click **Create**.
   - Fill in the required fields:
     - **App name:** `nvn Whiteboard`
     - **User support email:** your email address
     - **Developer contact email:** your email address
   - On the **Scopes** step, add:
     - `https://www.googleapis.com/auth/drive.file`
   - On the **Test users** step, click **+ Add users** and enter your personal Google email address (while the app is in Testing mode, only listed test users can sign in without Google verification).
   - Click **Save and Continue**.

4. **Create an OAuth 2.0 Client ID**
   - Go to **APIs & Services → Credentials** (or **Google Auth platform → Clients**).
   - Click **+ Create Credentials → OAuth client ID**.
   - Set **Application type** to **Web application** and name it `nvn Whiteboard Web`.
   - Under **Authorized JavaScript origins**, add every URL where you run the app:
     - `http://localhost:5173` (Vite dev server)
     - `http://localhost:4173` (Vite preview server, optional)
     - Your deployed HTTPS production URL (e.g., `https://whiteboard.yourdomain.com`)
   - Leave **Authorized redirect URIs** empty (GIS token flow does not require redirect URIs).
   - Click **Create** and copy the generated **Client ID** (ends in `.apps.googleusercontent.com`).

5. **Add the Client ID to `.env`**
   - Copy `.env.example` to `.env` in the `nvn-whiteboard/` root:
     ```bash
     cp .env.example .env
     ```
   - Paste your Client ID:
     ```env
     VITE_GOOGLE_CLIENT_ID=1234567890-xxxxxxxxxxxxxxxx.apps.googleusercontent.com
     ```
   - Restart `npm run dev` (or rebuild with `npm run build`).
