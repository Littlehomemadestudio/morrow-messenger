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

The hosted Morrow instance runs at this public HTTPS address:

`https://morrow-messenger-ha8z.zai-ai.site/`

It is served from the packaged Morrow server (Node HTTP API, SQLite, Socket.IO). Set `MORROW_DATA_DIR` to keep the SQLite database, uploads and keys on a persistent volume; otherwise data lives in `data/` next to the server. Self-hosting on another machine works the same way: build the client, run `npm run server` behind any HTTPS endpoint.

## Android app

The Android application ID is `studio.littlehomemade.morrow`. The Android package is a thin remote-web shell: it opens the hosted Morrow website in a WebView and shows no bundled UI.

**The Android app connects to the public hosted URL and does not require Tailscale or a specific Wi-Fi network. The APK contains the website address, not server credentials or database data.**

The shell requests `INTERNET`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` and `CAMERA` so in-app voice and video calls work in the WebView, and it enables third-party cookies so the cross-site session persists.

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

A second, dependency-free APK shell lives in `webview-apk/`. It is a standalone WebView package (no Capacitor, no Gradle) that simply points at the hosted website; `webview-apk/build.sh` compiles, dexes, packages and signs it with aapt2/d8/apksigner.

### GitHub Actions

Every push to `main` or the UI-redesign branch pattern, every pull request targeting `main`, and every manual workflow dispatch runs `.github/workflows/android.yml`. The pipeline builds the APK, runs Android emulator smoke checks, and runs a separate Playwright browser suite against an isolated API database. The browser suite verifies registration, settings scrolling, theme persistence, distinct sender/receiver bubble styling, responsive widths, primary navigation, and browser runtime errors. Publishing the reader and Android update feed remains restricted to `main` and requires all test jobs to pass.

The workflow:
1. Builds the React client and syncs Capacitor.
2. Assembles a debug APK using JDK 21.
3. Checks the APK package ID and app label.
4. Installs the APK on an Android 15 emulator.
5. Launches the app and captures screenshots at 360×800, 320×720 and 390×844.
6. Verifies the captured image dimensions and that each screen is rendered, then uploads the APK and screenshots as workflow artifacts.

The APK is debug-signed for direct testing and sideloading. It is not a Play Store release build. A separately managed release signing key and release pipeline are required for distribution.

### Native app notes

- The Android WebView loads the hosted website directly (Capacitor `server.url`); bundled assets are only a fallback shell.
- The API answers cross-origin requests from **any** origin (CORS is open): it echoes the caller's origin back with `Access-Control-Allow-Credentials: true`, so the hosted site, the Android shell and third-party clients all work without origin allow-lists. `MORROW_ALLOWED_ORIGINS` is no longer used.
- Session cookies use `SameSite=None; Secure` whenever the request origin differs from the serving host (native WebView, third-party clients) and `SameSite=Lax` for same-site browsers.
- The web service worker is skipped in the native shell. Native push notifications are not configured with Firebase Cloud Messaging.
- Android system bars, keyboard resize behavior, safe-area padding and app icons use the Morrow palette and layout.
- The hosted site injects a small "Made with Z.ai" badge in the bottom-right corner. When the badge is present the app lifts all bottom-anchored UI (navigation dock, composer, toasts, call controls) so nothing is hidden underneath it; self-hosted installs without the badge keep the original spacing.

## Features

### Messaging
- Persistent direct and group conversations with live Socket.IO delivery.
- 1:1 voice and video calls with ringing, mute, camera controls, missed-call history entries and automatic recovery from brief connection drops.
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

- Calls are 1:1 voice and video (WebRTC peer-to-peer with STUN, optional TURN). Group calls would still need an SFU. Set `MORROW_TURN_URL`, `MORROW_TURN_USERNAME` and `MORROW_TURN_CREDENTIAL` on the server to add a TURN relay for restrictive networks.
- Native Android push notifications are not connected to FCM. Web Push is for supported browser/PWA contexts.
- Background browser push depends on notification permission and the browser/device push service.
- The offline queue stores text messages only. Attachments are not queued while offline.
- Automatic translation is not connected to a translation provider.
- Recovery uses one-time codes, not email verification or email-based password reset.
- The service is publicly reachable. Accounts use username/password sessions and basic in-memory login throttling. Registration is open to anyone who can reach the URL, and CORS is open to any origin by design. This is a small self-hosted service, not a hardened production security product; keep backups private and avoid storing highly sensitive information.

## Testing calls

`scripts/test-calls.mjs` is an end-to-end signalling test: it registers two users, connects two real Socket.IO clients and walks the full call lifecycle (answered call with ICE relay and renegotiation, decline, cancel, busy, offline callee, invalid payloads, disconnect grace, call history).

```bash
npm run build
MORROW_DATA_DIR=/tmp/morrow-test PORT=3111 MORROW_HOST=127.0.0.1 node server/index.js &
TEST_BASE=http://127.0.0.1:3111 node scripts/test-calls.mjs
```

## Main files

- `src/Call.jsx` — 1:1 voice/video call engine, ringing and recovery, plus the call screen overlay.
- `src/CallPreview.jsx` — visual-development harness for the call screens, rendered only when a build sets `VITE_CALL_PREVIEW=1`.
- `src/App.jsx` — React application and interactions.
- `src/PlusFeatures.jsx` — Today, noticeboard, identity-card and availability views.
- `src/network.js` — Native API origin and response URL handling.
- `src/styles.css` — responsive visual system and glass styling.
- `src/call-screen.css` — call screen styles and the badge-clearance rules that lift bottom-anchored UI above the published site's badge.
- `src/pwa.js` and `public/sw.js` — service worker and web push behavior.
- `server/index.js` — HTTP API, SQLite persistence, session auth, encryption, Web Push, Socket.IO and WebRTC call signalling.
- `capacitor.config.ts` and `android/` — Android app shell.
- `webview-apk/` — standalone WebView APK shell that points at the hosted website.
- `.github/workflows/android.yml` — CI build and Android emulator smoke test.

## Releases and interactive reader

Every push to `main` runs the Android build and emulator layout smoke test. Successful builds use a monotonically increasing Android version code and publish the tested APK, release manifest and interactive field guide through the GitHub Pages workflow.

The installed app checks the release manifest periodically. It displays a notice when a newer build is available or when the manifest marks the service as degraded. It also checks `/health`, which verifies that the HTTP service can read from SQLite. A failed health check is shown in the app as a service warning.

Android does not allow an ordinary app to silently replace its own package. Morrow opens the APK download and Android still requires the user to confirm installation. The CI debug signing key is retained in a private GitHub Actions cache so consecutive test builds can update the same installation. This is for private sideload testing, not Play Store distribution.

The interactive reader source lives in `docs/`. The update policy is controlled by `public/update-policy.json`; set `status` to `degraded` and provide a short `message` to publish a service notice with the next successful build.
