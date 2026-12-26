# Sidel — Android APK version

A downloadable Android version of **Sidel**, Murtaza's mobile-first private messaging app.

- **Premium light theme, electric-blue and cyan accents.** Tagline: *“Private conversations. No unnecessary noise.”* Footer: *“Made by Murtaza”*.
- **Package:** `com.murtaza.chatspark` • **Version:** 1.0.0
- **Built with:** React Native / Expo SDK 58 (no web page in a browser — this is a real Android app).
- **Encryption:** ECDH P-256 + AES-256-GCM, keys generated and kept on the device. This is **not** the Signal double-ratchet — see “Honest limits” below.

## What works

| Feature | Status |
|---|---|
| Sign up / sign in with username + password (no email or phone) | ✅ |
| Conversations list, search, unread badges | ✅ |
| One-to-one chat, message bubbles | ✅ |
| Typing indicator (“typing…”) | ✅ |
| Read receipts (✓ sent, ✓✓ delivered, ✓✓ read) | ✅ |
| Disappearing messages (Off / After seen / 1 hour / 24 hours / 7 days) | ✅ |
| Profile photo — tap your avatar in Settings to change it | ✅ |
| In-app notification banner when a message arrives | ✅ |
| Delete a message for everyone | ✅ |
| Delete a conversation (for me) | ✅ |
| Block / unblock, blocked list in Settings | ✅ |
| Profile & safety numbers, display name + bio | ✅ |
| Settings, mute a chat, sign out, new-device key setup | ✅ |
| Presence (online / last seen) | ✅ |
| Voice / video calls (Supabase mode only) | ✅ |

## Local mode vs Supabase mode

The app has **two modes**. It picks one automatically at startup.

### 1. Local / demo mode — no keys, works immediately (default)

If there is no `.env` file with Supabase values, the app runs in **local mode**:

- Accounts and messages are stored **only on that phone** (AsyncStorage).
- You can test everything immediately: create an account, tap **“Load a demo chat”**, or create a **second account on the same phone** (sign out → Create account) and message between the two accounts.
- The demo contact is **Aisha** — sign in as `aisha` with password `demo1234` to reply from her side. That is demo data only, on your phone.
- **It cannot message a second phone.** That is the whole point of mode 2.

### 2. Supabase mode — real messaging between two phones (free tier)

If `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are set in `.env`, the app talks to Supabase (Postgres + Realtime) instead, and two phones using the **same Supabase project** can message each other. Messages are still encrypted on-device first — Supabase only ever stores ciphertext, IV and ephemeral public keys.

Free-tier limits to know about (checked December 2026): Supabase Free gives 500 MB database, 1 GB file storage, 50,000 monthly users, 2 active projects — and **pauses a project after 1 week with no activity** (resume it from the Supabase dashboard).

---

## Voice & video calls (Supabase mode only)

Open any chat and tap **📞** for a voice call or **📹** for a video call. The other phone rings with an Accept / Decline card — but only while the app is open on that phone.

**How it works:** the audio/video itself goes directly phone to phone over WebRTC — it never passes through Supabase. The two phones only use Supabase to find each other: the caller writes an "offer" row to the `call_signals` table, the callee answers it, and both sides swap ICE candidates there until the connection is up. Either side hanging up writes an "end" row. Each phone deletes the signals addressed to it once read, and offers older than 2 minutes are ignored.

**What you need for it to work:**
- Both phones on the **Supabase-connected build** (Step 4 below). In local mode the call buttons explain this and do nothing — one phone alone cannot reach another.
- The SQL in [`supabase/schema.sql`](supabase/schema.sql) must have been run — it creates the `call_signals` table (same prerequisite as the profile-photo column/bucket).
- The **app open on both phones**. There are no push notifications in this build, so a closed app cannot ring. The caller rings for 60 seconds, then the call gives up with no answer.
- Microphone (and camera for video) permission, asked for when the call starts. If it was denied, the call screen says so and tells you where to allow it.

**Honest limits:**
- **Calls are not end-to-end encrypted like chat messages.** The media is encrypted in transit with DTLS-SRTP (WebRTC's own encryption), but it is *not* double-encrypted with the app's ECDH keys, and the call signalling (who called whom, when, and the network addresses in the ICE candidates) is visible to the server as metadata. Do not describe calls as end-to-end encrypted.
- **No TURN server.** Calls use the free Google STUN server (`stun:stun.l.google.com:19302`) only. On networks with symmetric NATs (some mobile carriers, strict corporate Wi-Fi) the two phones may not be able to reach each other directly and the call will fail. That is a known limit, not a bug.
- **A new APK is needed.** Calling uses a native library (`react-native-webrtc`) and new Android permissions (camera, microphone), so it cannot arrive over the air — install the fresh APK from the next green build.

---

## Profile photos, disappearing after seen, in-app notifications

**Profile photo:** tap your avatar at the top of Settings (or "Add a profile photo" under it) and pick a square photo from the gallery. In Supabase mode the photo is uploaded to the public `avatars` Storage bucket and its URL is saved on your profile, so the other phone sees it in the chat list and in chats. In local mode the photo stays on that phone only. Needs the SQL in [`supabase/schema.sql`](supabase/schema.sql) to have been run — it adds the `avatar_url` column and the bucket. Tap "Remove photo" to go back to initials.

**Disappearing after seen:** in a chat, ⋮ → Disappearing → "After seen". A new message disappears shortly after the other person has seen it (30 seconds after it is marked read, so it stays readable for a moment). With a timer, messages delete when the timer ends. Messages sent before the mode was switched are not affected.

**In-app notifications:** when a message arrives from another account while you are in the app, a banner drops down at the top with the sender's name and a preview — tap it to open the chat. It respects the "In-app notifications" switch in Settings and never fires for muted chats or for the chat you are already looking at. This is in-app only: with the app closed, nothing runs and no banner can appear. Real push notifications (app closed) still need a push service, which this free build does not have — see "Honest limits".

## How to get the APK — phone steps

You need three free accounts, all creatable from a phone browser. No computer, no Android Studio, no payment.

### Step 0 — What you need on the phone
- A GitHub account (free) — github.com
- An Android phone to install the APK on (the build itself runs on GitHub's servers, not on your phone)
- Optionally, a Supabase account (free) — only if you want real two-phone messaging; skip it for the first test

### Step 1 — Put this code on GitHub
1. On github.com, create a new **public** repository called `chat-spark-android`. (Public = free unlimited GitHub Actions minutes. A private repo gets 2,000 free minutes a month, and one APK build takes about 10–20 minutes, so public is the safe free choice.)
2. Upload this whole folder into that repository. From a phone, the easiest way is the GitHub website's **“Add file → Upload files”** button, folder by folder — or use the GitHub mobile app. **Do not upload `node_modules/`** (it is huge and git-ignored) and **do not upload a real `.env`** if you made one — only `.env.example` belongs in the repo.
3. Make sure the branch is called `main`.

### Step 2 — Trigger the build (it starts automatically)
- Pushing to `main` starts the **“Build Android APK”** workflow automatically. You can also start it by hand: repo → **Actions** tab → **Build Android APK** → **Run workflow**.
- Wait about 10–20 minutes. The first build is the slowest.
- If a step fails, open that run, tap the failed step, and read the red error lines — the most common cause is a file missing from the upload (check `package.json`, `app.json`, `src/`, `.github/workflows/build-apk.yml` are all there).

### Step 3 — Download the APK
1. Repo → **Actions** tab → the latest green **“Build Android APK”** run.
2. Scroll to **Artifacts** → tap **`chat-spark-apk`** — it downloads a `.zip` file.
3. Unzip it on the Android phone (the Files app can do this). Inside is `chat-spark-1.0.0.apk`.
4. Tap the `.apk` → **Install**. When Android asks, allow **“Install unknown apps”** for the browser / Files app you are installing from. That permission is per-app, one tap, and only affects installs from that app.
5. Open **Sidel**, create an account, and try the demo chat.

### Step 4 — (Optional) Turn on real two-phone messaging with Supabase
Do this **after** the local APK works. All of it is doable from a phone browser, free.

1. Go to supabase.com → create a free account → **New project** (pick any name, set a database password, pick the nearest region). Wait for it to finish setting up.
2. In the Supabase dashboard, open **SQL Editor → New query**, paste the whole contents of [`supabase/schema.sql`](supabase/schema.sql), and tap **Run**. That creates the `profiles`, `conversations`, `messages`, `typing`, `blocks` and `call_signals` tables.
3. In Supabase, open **Project Settings → API** and copy two values:
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL`
   - **anon public key** → `EXPO_PUBLIC_SUPABASE_ANON_KEY` (use the **anon** key — never the `service_role` key)
4. In your GitHub repo, add a file named `.env` at the project root with those two lines (same format as [`.env.example`](.env.example)).
   - **Note:** a `.env` file in the repo would be visible to anyone who can see the repo. The anon key is designed to be public-ish, but keep the repo public only if you are comfortable with that, and never put the `service_role` key anywhere in the app.
5. Push that change (or trigger the workflow again). The next APK will be in **Supabase mode** — the Chats screen will say so at the top. Both phones must install **that** APK and create accounts on it; accounts created in local mode do not transfer.

---

## Alternative: EAS Build (optional, needs an Expo account)

`eas.json` is included, configured for **APK** builds (`android.buildType: "apk"`, profiles `development` / `preview` / `production`). If you prefer EAS to the GitHub Gradle route:

1. Create a free account on expo.dev, install the EAS CLI, and run `eas init` in this folder (it fills in the real `extra.eas.projectId` in `app.json`).
2. Run `eas build --platform android --profile preview` — that builds an APK in Expo's cloud and gives you a download link / QR code.

The GitHub workflow above is the default because it needs **no Expo account and no token**. EAS free builds are also free, but they need an `EXPO_TOKEN` secret in GitHub if you run them from Actions, and the free plan has a monthly build quota.

## For developers (computer)

```bash
npm install          # install dependencies
npm run typecheck    # TypeScript check (tsc --noEmit)
npm run web          # run in a browser for a quick look (local mode)
npm run export       # production web export, for preview only
npx expo prebuild --platform android --clean   # generate android/ (git-ignored)
```

A local Android build needs Android Studio + Java 17 — that is exactly what the GitHub workflow does for you in the cloud, so you do not need it on your own machine.

## Small updates without reinstalling (over-the-air updates)

Sidel uses **Expo Updates (OTA)**. Once the one-time setup below is done, most changes reach phones that already have the app installed as a **small update inside the app** — no uninstall, no new APK download.

- **Updates automatically:** screens, colours, text, animations, chat layout, login screen — anything that is only JavaScript.
- **Still needs a new APK:** a new native feature, a new permission, a new native library, or an Expo SDK upgrade. Those change the app itself, not just its JavaScript.
- **How it works:** when the app opens, it quietly checks for a new update (`App.tsx`, `expo-updates`). If one is there, it downloads it in the background and restarts the app once so the new version runs. If the check fails — no internet, no update server yet — nothing happens: the app just opens normally with the version it already has. It never shows an error and never blocks you from chatting.

### One-time setup still needed (Expo account)

This part is **not done yet**, and only Murtaza can do it — it needs his own free Expo account:

1. Go to **https://expo.dev** and create a free account (sign up with email or GitHub).
2. On his computer (or in a terminal where he is signed in), run:
   ```bash
   npx eas-cli login
   npx eas-cli init --id <the project id Expo gives him>
   ```
   `eas init` links this project to his Expo account and fills in the missing pieces automatically: the project ID in `app.json` (`extra.eas.projectId`) and the update address (`updates.url` — `https://u.expo.dev/<project-id>`). **Do not invent or guess a project ID** — the real one only exists after the project is created on expo.dev.
3. After that, publish an update instead of building a new APK whenever the change is JavaScript-only:
   ```bash
   npx eas-cli update --branch production --message "What changed"
   ```
   The next APK build after linking must be installed once (it is the first build that knows where to look for updates). After that, JavaScript-only updates arrive on their own.

Until step 2 is done, the update code is installed and ready but switched off by itself (`Updates.isEnabled` is false with no update URL), so the app behaves exactly as before and every change still ships as a new APK.

## Wabi-inspired splash + onboarding (new)

The splash screen and login are a Wabi-style experience, built with
React Native Skia + Reanimated + Gesture Handler (Expo SDK 58):

- Peach-and-cream canvas, large Playfair Display serif headline
  ("A new era of private chat is here."), "Made by Murtaza" footer.
- A **liquid-glass bubble** that genuinely refracts the headline and
  bubbles behind it — a Skia `RuntimeEffect` fragment shader
  (`src/wabi.tsx`, `GLASS_SHADER`) sampling the backdrop with a spherical
  lens model and chromatic aberration. It is real distortion, not a blur.
  If the shader ever fails to compile on a device, the bubble falls back
  to plain frosted glass — that is NOT liquid glass and must be fixed.
- Five floating glossy bubbles that drift slowly and can be dragged with
  a finger (they spring home on release); the hero bubble chases the
  finger with spring physics.
- **Swipe up** (or tap) to enter: the login card rises with the finger
  and springs into place. Returning users with a saved session skip the
  swipe and enter automatically after the intro.
- Only the splash + login changed. Chats, messages, settings, crypto
  (`crypto.ts`), the data layer (`store.ts`) and Supabase are untouched,
  and the sign-in / create-account behaviour is exactly the same.

Because Skia, Reanimated and Gesture Handler are **native** libraries,
this change cannot arrive over the air — it needs a fresh APK install.
The GitHub workflow builds it automatically on push; the first build
after these libraries are added also compiles their C++ (Skia,
Reanimated, Worklets) with the NDK, which Android Gradle Plugin
downloads automatically, so that build takes longer than usual.

## Honest limits — read before sharing the APK

- **Android only.** iPhone users **in India cannot install an app downloaded from a website** — Apple only allows that in the EU (and alternative marketplaces in the EU, Japan and Brazil). iPhone users need the App Store or TestFlight, which needs a $99/year Apple Developer account. There is no free way around that from this project.
- **Debug APK, not a Play Store release.** The workflow builds a debug APK signed with Android's standard debug key. It installs fine from a website, but it is **not** a Play Store release (that needs a release keystore, an AAB instead of an APK, and a $25 one-time Google Play developer account). Anyone who installs it will see Android's “unknown developer” warning — that is normal for sideloading.
- **Big changes still need a new APK.** Small (JavaScript-only) changes update over the air once the Expo account setup above is done. Native changes — new libraries, permissions, SDK upgrades — still need a new build and a fresh APK install.
- **Encryption is not Signal.** ECDH P-256 + AES-256-GCM with a long-term identity key, as in the original Sidel. If a device's private key is ever extracted, past messages to that key can be read. Metadata (who messaged whom, when) is visible to the server / Supabase.
- **Passwords are demo-grade.** Passwords are stored as SHA-256(salt + password). That is not bcrypt/argon2 and there is no server-side verification. Do not reuse a password you use anywhere else, and do not treat this as a production-grade secure messenger.
- **Supabase demo policies are permissive.** The SQL in `supabase/schema.sql` lets the anon key read/write the tables, because Sidel accounts are username + password, not Supabase Auth email accounts. Messages are ciphertext-only, but metadata is visible to anyone with the anon key. For a real production app, switch to Supabase Auth + restrictive row-level security first.
- **Push notifications are not included.** Muting a chat hides its badge in the app. Real push needs Expo Push / FCM setup and is not part of this free build.
- **Free tiers sleep / pause.** Render is not used here; Supabase Free pauses after a week of no activity, GitHub Actions free minutes apply on private repos. The APK itself keeps working offline in local mode regardless.
- **New device = new key.** Your encryption key never leaves the device it was created on. Sign in on a new phone and you will be asked to create a new key; messages sent to your old key stay locked on that old device.

## Project layout

```
chat-spark-android/
├── App.tsx                     # Root screen switcher (splash / auth / chats / chat / settings)
├── app.json                    # Expo config — name, slug, version, android package
├── eas.json                    # EAS Build profiles — all APK, not AAB
├── package.json                # Scripts: start / typecheck / export / prebuild
├── .env.example                # Supabase values to copy into .env (no real keys)
├── .github/workflows/build-apk.yml   # Free Gradle APK build on GitHub Actions
├── assets/icon.png.b64.part-*    # Main icon, split into 14 small pieces (reassembled in the workflow)
├── supabase/schema.sql         # Tables + demo policies for Supabase mode
└── src/
    ├── theme.ts                # Light premium palette (tokens, radii, shadows, animation durations), tagline, footer
    ├── types.ts                # User / message / conversation types
    ├── crypto.ts               # ECDH P-256 + AES-256-GCM (noble), SecureStore keys
    ├── supabase.ts             # Supabase client — null when not configured
    ├── store.ts                # Data layer: local (AsyncStorage) + Supabase, one API
    ├── ui.tsx                  # Avatar, buttons, fields, formatting helpers
    ├── screens.tsx             # Key setup, Chats, Chat, New chat, Settings (+ thin Splash/Auth wrappers)
    ├── calls.ts                # Call signalling over Supabase + WebRTC peer connection (STUN only, no TURN)
    ├── CallScreen.tsx          # Full-screen voice / video call UI (mute, camera, timer, hang up)
    ├── wabi.tsx                # Wabi splash + onboarding: Skia liquid-glass shader, bubbles, swipe-up
    ├── auth-form.tsx           # Sign-in / create-account form (same behaviour, restyled card)
    └── anim.tsx                # Shared Animated-API helpers (fades, springs, wave background)
```

## What still needs Murtaza

Nothing is published and no APK file exists yet — a cloud build can only run from **his** GitHub account. 24 of the files are already in the public repo `murtaza7474/chat-spark-android`. Only **one file** is still missing, and only he can add it, because the GitHub App has no Workflows permission: `.github/workflows/build-apk.yml` — upload it on github.com (open `.github`, then `workflows`, then Add file → Upload files → Commit changes). The build starts on its own once it is there.

Two files that used to be on that list are no longer needed: `package-lock.json` is not committed (the workflow runs `npm install` and generates it), and the main icon `assets/icon.png` is rebuilt in the workflow from 14 small pieces (`assets/icon.png.b64.part-*`, 40 KB each) that Jarvis pushes himself.
