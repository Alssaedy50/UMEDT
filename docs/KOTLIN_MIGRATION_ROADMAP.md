# UMEDT Gradual Kotlin Migration Roadmap

This roadmap tracks the incremental **Strangler-Fig** migration of **UMEDT** (`org.umed2.dictengine`) from the Capacitor/TypeScript WebView architecture to native **Kotlin + Jetpack Compose** without losing any existing feature, user data, or release signing compatibility.

## Core Invariants (Must Never Break)
- **Application ID & Release Signing:** `org.umed2.dictengine` with V1+V2+V3 release signing preserved so every update installs cleanly over existing user devices.
- **Zero Feature Loss:** Every feature (189K medical lexicon, hybrid translator, topics/blocks/subjects hierarchy, drugs dictionary, interactive mind maps, flashcards, quiz center, PDF reader/export, voice notes, medical drawing, Telegram backup, cloud library sync, UMED packages) remains 100% functional at every commit.
- **Automated Verification:** `npm run lint`, `npm test`, `assembleDebug`, and signed `assembleRelease` must pass on every stage.

## Migration Phases

### Phase 1 — Kotlin Build Toolchain & Native Android Bridge Layer (Completed)
- Enabled `org.jetbrains.kotlin.android` (Kotlin `2.1.20`, JVM 21) and `androidx.core:core-ktx` in `android/build.gradle` and `android/app/build.gradle`.
- Migrated the entire 1,629-line `MainActivity.java` into modular, idiomatic Kotlin:
  - `MainActivity.kt` — Capacitor `BridgeActivity` host, safe system-bar insets, Android back-press handler, WebView JS interface registration (`UMEDNativeDownloader` & `UMEDAndroidBridge`), clipboard bridge, and `getNativeRuntimeInfo()` capability probe.
  - `nativebridge/KeystoreCryptoManager.kt` — Hardware-backed Android Keystore `AES/GCM/NoPadding` (`aks_v1:`) secret encryption/decryption.
  - `nativebridge/NativeFileManager.kt` — `Download/UMEDT` MediaStore/legacy storage persistence, mirror verification, `FileProvider` open/share, and external URL/data intent routing.
  - `nativebridge/NativeNetworkBridge.kt` — CORS-free remote base64 fetcher (with redirect hopping and 25 MB cap) and chunked multipart/form-data uploader.
  - `nativebridge/NativeSpeechTtsManager.kt` — Native `TextToSpeech` (with Google TTS fallback) and `SpeechRecognizer` (with `RecognizerIntent` fallback).
- Updated `scripts/verify-release-readiness.ts` to validate all Kotlin native modules.

### Phase 2 — Native Kotlin Storage, UMED Package & Offline Lexicon Engine (Next)
- Introduce Kotlin Coroutines + Room/SQLite storage layer alongside existing WebView storage with bidirectional JSON/ZIP snapshot compatibility.
- Migrate offline dictionary indexing, fast prefix/fuzzy search, and `.json`/`.zip` UMED package verification into native Kotlin services exposed via `UMEDAndroidBridge`.

### Phase 3 — Native Kotlin Medical Morphology, Translation & Knowledge Linker
- Port `medicalMorphologyAffixes`, `hybridTranslator`, `knowledgeLinker`, and `pharmacologyLinkService` to pure Kotlin modules with unit tests.

### Phase 4 — Jetpack Compose UI Shell & Progressive Screen Migration
- Enable Jetpack Compose in `android/app/build.gradle` and introduce a hybrid host allowing individual tabs/screens to switch to native Compose while unmigrated screens stay on WebView:
  1. Settings & Import Groups
  2. Dictionary & Term Detail Sheet
  3. Drugs Dictionary & Drug Profile
  4. Topics Hub & Content Block Reader/Editor
  5. Flashcards & Quiz Center
  6. Interactive Mind Maps, PDF Reader & Medical Drawing
  7. Library, Cloud Sync & Telegram Backup
- Remove the Capacitor WebView dependency only after 100% functional parity and data migration are verified.
