# 🚀 Mis Gastos — Deploy Guide (iOS / TestFlight / App Store)

This document is the **single source of truth** for shipping a build of
**Mis Gastos** to the Apple App Store and TestFlight. Follow the steps
literally; do not skip ahead.

> ⚠️ **The build MUST run from your own Mac** (not a cloud sandbox).
> Apple's signing flow requires interactive 2-factor authentication
> tied to your physical Apple ID; remote agents cannot fulfil it.

---

## ✅ Pre-flight checklist (already done in this repo)

| Item | Status | Where |
|---|---|---|
| `expo.name = "Mis Gastos"` | ✅ | `app.json` |
| `expo.version = "1.0.3"` | ✅ | `app.json` |
| `expo.ios.buildNumber = "3"` | ✅ | `app.json` |
| `expo.android.versionCode = 3` | ✅ | `app.json` |
| iOS permission strings (camera, mic, photos, speech, local network) | ✅ | `app.json` `ios.infoPlist` + `assets/i18n/{en,es,zh,ar}.json` |
| Bundle Display Name localized (4 locales) | ✅ | `app.json` `expo.locales` |
| `expo-image-manipulator` resize 1024 px + JPEG quality 0.5 | ✅ | `app/index.tsx` `compressAsset()` |
| Legal consent gate (first-run modal) | ✅ | `src/components/LegalConsentModal.tsx` |
| Account-deletion endpoint (Apple 5.1.1(v)) | ✅ | `POST /api/account/delete` |
| Apple `appleId` / `teamId` / `ascAppId` | ✅ | `eas.json` `submit.production.ios` |
| **EAS `projectId`** | ⏳ | **STEP 1 below** |

---

## STEP 1 — Initialise the EAS project (one-time, ~2 min)

This produces the **`projectId` UUID** the rest of the flow depends on.

```bash
# On your Mac
cd /path/to/your/repo/frontend
npm install -g eas-cli
eas login                                 # log in with the Expo account that
                                          # will own this app
eas init                                  # prints a UUID and patches app.json
                                          # automatically with
                                          # expo.extra.eas.projectId AND
                                          # expo.updates.url
```

After `eas init` finishes:

```bash
git status                                # you should see app.json modified
git add app.json && git commit -m "chore(eas): inject real projectId"
git push
```

---

## STEP 2 — Register the iOS app on App Store Connect (one-time, ~5 min)

1. Open <https://appstoreconnect.apple.com> → **My Apps** → **+ → New App**.
2. Fill in:
   - **Platforms:** iOS
   - **Name:** `Mis Gastos`
   - **Primary Language:** Spanish (Spain) (or whichever you launch first)
   - **Bundle ID:** `com.gastos.app`  *(MUST match `app.json` `ios.bundleIdentifier`)*
   - **SKU:** any unique slug, e.g. `gastos-app-001`
   - **User Access:** Full Access
3. **Click "App Information"** → copy the numeric **"Apple ID"** (10-digit number).
   - Verify it equals **`6773538068`** (the value already in `eas.json`).
   - If it does not, edit `eas.json` `submit.production.ios.ascAppId` accordingly.

---

## STEP 3 — Upload the App Store Connect API key to Expo (one-time, ~3 min)

This is the **most sensitive credential**. It lives in Expo's encrypted
credential store; it **never** goes in git or this README.

1. <https://appstoreconnect.apple.com> → **Users and Access** → **Integrations** → **App Store Connect API** tab.
2. Click **"+"** → name the key `EAS Submit` → Access **"App Manager"** → **Generate**.
3. **Download the `.p8` file IMMEDIATELY** (Apple shows it only once).
4. Note the **Key ID** (10 chars) and **Issuer ID** (UUID).
5. On your Mac:

```bash
cd /path/to/your/repo/frontend
eas credentials
# In the menu:
#   → iOS
#   → production
#   → "Set up App Store Connect API Key"
#   → Paste the path to the .p8 file
#   → Paste Key ID
#   → Paste Issuer ID
```

Expo stores it server-side; subsequent `eas submit` invocations reuse it
automatically.

---

## STEP 4 — Build the iOS binary (~20-30 min, runs in Expo cloud)

```bash
cd /path/to/your/repo/frontend
eas build --platform ios --profile production
```

What happens:

1. EAS uploads the JS bundle + native template to its servers.
2. A macOS worker provisions signing certificates (auto-managed if first run).
3. Xcode produces an `.ipa` file.
4. EAS uploads the `.ipa` to your Expo dashboard.

When it finishes, you'll see a link like:
`https://expo.dev/accounts/<you>/projects/frontend/builds/<uuid>`.

---

## STEP 5 — Submit to App Store Connect / TestFlight (~3 min)

```bash
eas submit --platform ios --latest --profile production
```

What happens:

1. EAS pulls the latest finished build.
2. Uses the ASC API key from STEP 3 to upload the `.ipa` to Apple.
3. Apple takes 10-30 min to process it on their side.
4. You receive an email **"Build 1.0.3 (3) is ready to test"**.

---

## STEP 6 — Distribute via TestFlight (~5 min)

1. App Store Connect → your app → **TestFlight** tab.
2. Wait until the build shows **"Ready to Test"** (after Apple processing).
3. Add a tester group → invite emails (your own first).
4. On your iPhone install the **TestFlight** app from the App Store, sign in
   with the same Apple ID, and accept the invitation.
5. Open TestFlight → tap **"Install"** next to *Mis Gastos*.

iOS will display the new permission prompts (camera, microphone, local
network) the FIRST time each feature is used, with the localized
justification strings we already configured in `app.json`.

---

## 🔄 Repeating a release

For every subsequent release:

```bash
# 1. Bump the version + buildNumber in app.json
#    (or rely on autoIncrement in eas.json — both work).
# 2. Build:
eas build  --platform ios --profile production
# 3. Submit:
eas submit --platform ios --latest --profile production
```

That's it. Steps 1-3 of this guide are **one-time** setup.

---

## 🩺 Troubleshooting cheat sheet

| Symptom | Fix |
|---|---|
| `Invalid project ID` | You skipped `eas init` (STEP 1). |
| `No Apple Team found` | The Apple ID is not enrolled in the Developer Program, or you're using a personal team — buy the $99/yr membership. |
| `Bundle identifier already exists` | Someone else registered `com.gastos.app`. Pick a different one (e.g. `com.<you>.gastos`) and update `app.json` + App Store Connect. |
| `Authentication credentials are missing or incorrect` | Re-run `eas credentials` and reseed the ASC API key. |
| `Asset validation failed: missing icon` | The 1024x1024 `assets/images/icon.png` is missing or has alpha channel. |
| `Privacy manifest required` | Add `PrivacyInfo.xcprivacy` (search Apple docs — required since May 2024 for some SDKs). |

---

## 📞 If you get stuck

Push the **error log** (with the `eas build` UUID) to this repo and ping
back. The build logs live at:
`https://expo.dev/accounts/<you>/projects/frontend/builds/<uuid>`.

---

_Last updated: bumped to v1.0.3 build 3 — permissions and ASO localization complete._
