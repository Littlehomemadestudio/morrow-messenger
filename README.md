# Morrow 0.4

Morrow is a mobile-first messenger with a publicly reachable HTTPS endpoint with authenticated accounts. The web client is built with React and Vite. The Android app packages the same client with Capacitor and runs as a native Android application.

## Stack

- React 19 and Vite 8
- Node.js HTTP API, SQLite and Socket.IO
- Capacitor 8 Android shell
- GitHub Actions for APK builds and Android emulator smoke tests

## Run the web app

Requires Node.js 22.23+ and npm.

```bash
npm ci
npm install --prefix .runtime --no-save web-push@4 qrcode@1
npm run build
npm run server
```

For development:

```bash
npm run dev
```

The Fedora deployment listens on `127.0.0.1:5188` and is exposed through Tailscale Funnel at this public HTTPS address:

`https://fedora-1.tail0b4b1a.ts.net/`

Tailscale Funnel is active. Phones can connect over mobile data or another Wi-Fi network without installing Tailscale. The Fedora host must remain powered on and connected to Tailscale for the service to stay available.

## Android app

The Android application ID is `studio.littlehomemade.morrow`. The Android client is configured to use this public API origin:

`https://fedora-1.tail0b4b1a.ts.net`

**The Android app connects to the public HTTPS Funnel URL and does not require Tailscale on the phone or the same Wi-Fi network. The APK contains the API hostname, not server credentials or database data.

### Build locally

Requires Node.js 22+, Android SDK platform 36, Android build tools, and JDK 21.

```bash
npm ci
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

The installable debug APK is written to:

`android/app/build/outputs/apk/debug/app-debug.apk`

To build against another server, set `VITE_API_BASE_URL` when running `npm run build`, then sync Android again:

```bash
VITE_API_BASE_URL=https://your-server.example npm run build
npx cap sync android
```

### GitHub Actions

Every push to `main` and every manual workflow dispatch runs `.github/workflows/android.yml`.

The workflow:
1. Builds the React client and syncs Capacitor.
2. Assembles a debug APK using JDK 21.
3. Checks the APK package ID and app label.
4. Installs the APK on an Android 15 emulator.
5. Launches the app and captures screenshots at 360×800, 320×720 and 390×844.
6. Verifies the captured image dimensions and that each screen is rendered, then uploads the APK and screenshots as workflow artifacts.

The APK is debug-signed for direct testing and sideloading. It is not a Play Store release build. A separately managed release signing key and release pipeline are required for distribution.

### Native app notes

- The Android WebView uses the bundled application assets and contacts the backend over HTTPS.
- The API allows credentialed requests only from the Capacitor origins `https://localhost` and `capacitor://localhost`, plus any explicitly configured `MORROW_ALLOWED_ORIGINS`.
- The Android client uses secure, HTTP-only cross-origin session cookies. Third-party cookies are enabled only inside the app's WebView so the remote session can persist.
- The web service worker is skipped in the native shell. Native push notifications are not configured with Firebase Cloud Messaging.
- Android system bars, keyboard resize behavior, safe-area padding and app icons use the Morrow palette and layout.

## Features

### Messaging
- Persistent direct and group conversations with live Socket.IO delivery.
- Replies, edits, deletion, forwarding, emoji reactions, bookmarks, shared pins, multi-select deletion, timestamps and read receipts.
- Typing indicators, online presence, local drafts and an offline text-message retry queue.
- Scheduled messages and message reminders.
- Image, audio, video and document attachments; voice-note waveform playback, seeking and playback speed control.
- Search across messages and saved messages.

### People and groups
- Account registration, login and sign-out.
- Profiles with photos, status, bio, QR identity cards and shareable public profile pages.
- Daily Notes that expire after 24 hours.
- Group owners and members, invitations, member removal, leaving groups and conversation noticeboards.
- Shared group polls, events, RSVP and availability scheduling.
- Shared checklists, notes, memories, media and link collections.
- Owner-only group announcements.

### Personalization and reliability
- Per-conversation accent colors and backgrounds, notification controls, mute, pin, archive and message expiry.
- Installable PWA shell, static-asset caching and browser Web Push subscriptions.
- Session inventory and session revocation.
- JSON account export and administrator SQLite backups.
- One-time account recovery codes generated from Settings.
- Responsive desktop and phone layouts, safe-area handling, readable typography, reduced-motion support and a layered glass visual system.

## Data and privacy

Runtime data is stored in `data/` and is intentionally excluded from Git:

- `data/morrow.sqlite` — application database.
- `data/.message-key` — randomly generated AES-256-GCM key.
- `data/.vapid-keys.json` — Web Push signing keys.
- `data/uploads/` — encrypted attachment blobs.
- `data/avatars/` — encrypted profile images.
- `data/backups/` — administrator-created SQLite snapshots.

Message text, attachments and profile images are encrypted at rest using AES-256-GCM. Passwords are hashed using Node's scrypt. Session tokens and account recovery codes are stored as hashes.

**Morrow does not currently provide end-to-end encryption.** The server holds the at-rest encryption key and can decrypt stored messages and attachments. Do not treat this preview as a production security product.

Back up the entire `data/` directory together. Without `data/.message-key`, encrypted messages, uploads and profile images cannot be recovered. Keep backups private.

## Known limitations

- Voice and video calling are not implemented. A production calling system needs WebRTC signalling, STUN/TURN connectivity and a call lifecycle. Group calls would need an SFU.
- Native Android push notifications are not connected to FCM. Web Push is for supported browser/PWA contexts.
- Background browser push depends on notification permission and the browser/device push service.
- The offline queue stores text messages only. Attachments are not queued while offline.
- Automatic translation is not connected to a translation provider.
- Recovery uses one-time codes, not email verification or email-based password reset.
- The service is publicly reachable through Tailscale Funnel. Accounts use username/password sessions and basic in-memory login throttling. Registration is open to anyone who can reach the URL. This is a small self-hosted service, not a hardened production security product; keep backups private and avoid storing highly sensitive information.

## Main files

- `src/App.jsx` — React application and interactions.
- `src/PlusFeatures.jsx` — Today, noticeboard, identity-card and availability views.
- `src/network.js` — Native API origin and response URL handling.
- `src/styles.css` — responsive visual system and glass styling.
- `src/pwa.js` and `public/sw.js` — service worker and web push behavior.
- `server/index.js` — HTTP API, SQLite persistence, session auth, encryption, Web Push and Socket.IO.
- `capacitor.config.ts` and `android/` — Android app shell.
- `.github/workflows/android.yml` — CI build and Android emulator smoke test.

## Releases and interactive reader

Every push to `main` runs the Android build and emulator layout smoke test. Successful builds use a monotonically increasing Android version code and publish the tested APK, release manifest and interactive field guide through the GitHub Pages workflow.

The installed app checks the release manifest periodically. It displays a notice when a newer build is available or when the manifest marks the service as degraded. It also checks `/health`, which verifies that the HTTP service can read from SQLite. A failed health check is shown in the app as a service warning.

Android does not allow an ordinary app to silently replace its own package. Morrow opens the APK download and Android still requires the user to confirm installation. The CI debug signing key is retained in a private GitHub Actions cache so consecutive test builds can update the same installation. This is for private sideload testing, not Play Store distribution.

The interactive reader source lives in `docs/`. The update policy is controlled by `public/update-policy.json`; set `status` to `degraded` and provide a short `message` to publish a service notice with the next successful build.
