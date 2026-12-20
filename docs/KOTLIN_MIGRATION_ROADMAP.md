# UMEDT Gradual Kotlin Migration Roadmap

This roadmap tracks the incremental **Strangler-Fig** migration of **UMEDT** (`org.umed2.dictengine`) from the Capacitor/TypeScript WebView architecture to native **Kotlin + Jetpack Compose** without losing any existing feature, user data, or release signing compatibility.

## Core Invariants (Must Never Break)
- **Application ID & Release Signing:** `org.umed2.dictengine` with V1+V2+V3 release signing preserved so every update installs cleanly over existing user devices.
- **Zero Feature Loss:** Every feature (189K medical lexicon, hybrid translator, topics/blocks/subjects hierarchy, drugs dictionary, interactive mind maps, flashcards, quiz center, PDF reader/export, voice notes, medical drawing, Telegram backup, cloud library sync, UMED packages) remains 100% functional at every commit.
- **Automated Verification:** `npm run lint`, `npm test`, `./gradlew testDebugUnitTest`, `assembleDebug`, and signed `assembleRelease` must pass on every stage.

## Migration Phases

### Phase 1 — Kotlin Build Toolchain & Native Android Bridge Layer (Completed — Build #803)
- Enabled `org.jetbrains.kotlin.android` (Kotlin `2.1.20`, JVM 21) and `androidx.core:core-ktx` in `android/build.gradle` and `android/app/build.gradle`.
- Migrated `MainActivity.java` into modular, idiomatic Kotlin:
  - `MainActivity.kt`
  - `nativebridge/KeystoreCryptoManager.kt`
  - `nativebridge/NativeFileManager.kt`
  - `nativebridge/NativeNetworkBridge.kt`
  - `nativebridge/NativeSpeechTtsManager.kt`

### Phase 2 — Native Kotlin Storage, UMED Package Verifier & Offline Lexicon Engine (Completed — Build #805)
- Built `engine/TermIdentityEngine.kt` with 1:1 parity for canonical medical term normalization (`NFKC`, apostrophe/dash unification, Arabic diacritic/letter normalization) and English/Arabic match scoring.
- Built `engine/NativeOfflineDictionaryEngine.kt` reading bundled WHO UMD and General English shards directly from APK assets with thread-safe `ConcurrentHashMap` caching and native ART search acceleration wired seamlessly into `src/services/offlineDictionaryService.ts` (with automatic fallback on Web/Node).
- Built `storage/NativeUmedtDatabase.kt` (`SQLiteOpenHelper` `umedt_native_v2.db`) providing durable native KV snapshots and a verified installed-package registry.
- Built `storage/NativeUmedPackageVerifier.kt` providing native SHA-256 verification, SQLite binary magic-header rejection, zip-slip path traversal protection, and `schema_version == 2` manifest inspection.
- Added JUnit unit tests (`Phase2KotlinEngineTest.kt`) and wired `./gradlew testDebugUnitTest` into `.github/workflows/android-apk-release.yml`.

### Phase 3 — Native Kotlin Medical Morphology, Translation & Knowledge Linker (Completed — Build #807)
- Built `engine/MedicalMorphologyAffixes.kt` (220 built-in Greek/Latin prefixes, roots, and suffixes) and `engine/MedicalMorphologyEngine.kt` (`decomposeMedicalWord` with elided-vowel recovery, `deriveCompoundTermMorphology`, `buildEnglishInflectionCandidates`, `extractInlineBilingualPairsFromText`) with native JS bridge acceleration in `src/engine/hybridTranslator.ts` (seamless fallback on Web/Node).
- Built `engine/NativeKnowledgeLinker.kt` (`detectTermsInTextJson`) with rarest English token & rarest 3-char Arabic anchor indexing.
- Built `engine/NativePharmacologyLinker.kt` (`normalizeToken`, `hasWholePhraseMatch`, `reconcileBidirectionalDrugTopicLinksJson`, `resolveSuggestedTopicIdsForDrugJson`).
- Exposed all Phase 3 native bridges in `MainActivity.kt` (`migrationPhase = 3`) and added JUnit unit tests in `Phase3KotlinEngineTest.kt`.

### Phase 4a — Jetpack Compose UI Shell, Hybrid Host & First Native Screens (Completed)
- Enabled Jetpack Compose (`org.jetbrains.kotlin.plugin.compose:2.1.20`, Compose BOM `2025.02.00`, Material 3) in `android/build.gradle` and `android/app/build.gradle`.
- Built `ui/theme/UmedtTheme.kt`, `ui/NativeComposeRoutes.kt`, and `ui/NativeComposeHost.kt` (non-intrusive `ComposeView` hybrid overlay attached cleanly to `MainActivity` with native Android Back button support).
- Built first two native Jetpack Compose screens:
  - `ui/screens/NativeDictionaryQuickScreen.kt` (instant offline 189K search + live Medical Morphology Breakdown + native TTS pronunciation & clipboard copy).
  - `ui/screens/NativeKotlinHubScreen.kt` (live Kotlin runtime status, SQLite stats, offline dictionary cache stats, capabilities overview, and launcher).
- Exposed `isNativeComposeAvailable`, `openNativeComposeScreen`, and `closeNativeComposeScreen` in `MainActivity.kt` (`migrationPhase = 4`), added Android-only launcher card in `src/components/SettingsView.tsx`, and added `Phase4ComposeStateTest.kt`.

### Phase 4b — Native Drugs Dictionary, Full Drug Profile & R8 Shrinking (Completed)
- Built `engine/NativeDrugRepository.kt` (full `DrugRecord` parser, GS1/EAN/Arabic-digit barcode normalization, offline multi-field search) and `ui/screens/NativeDrugsDictionaryScreen.kt` (full Drugs list, class/favorites filter chips, and complete clinical Drug Profile monograph with Boxed Warning, ADME, dosage, interactions, special populations, toxicity/antidote, TTS & clipboard).
- Wired automatic SQLite mirroring of user drugs in `src/services/drugStorageService.ts` and added Android-only Drugs Compose launcher in `src/components/SettingsView.tsx` and `NativeKotlinHubScreen.kt`.
- Enabled R8 code & resource shrinking (`minifyEnabled true`, `shrinkResources true`) in `android/app/build.gradle` with safe Capacitor & `@JavascriptInterface` keep rules in `android/app/proguard-rules.pro`.

### Phase 4c — Native Topics Hub, Academic Blocks & Content Block Reader (Completed)
- Built `engine/NativeTopicsRepository.kt` (1:1 schema parity for `TopicArticle`, `MedicalBlock`, `MedicalSubject`, `TopicSection`, `TopicContentBlock`, `TopicLinkItem`, and `TopicAttachmentItem`) and `ui/screens/NativeTopicsHubScreen.kt` (Continue Reading card, Block & Subject hierarchy filters, full-text search across headings/paragraphs/blocks, and full Topic Article Reader with High-Yield/Clinical/Warning/Exam-Trap callouts, structured tables, links, attachments, TTS & clipboard).
- Kept existing WebView Topics Hub, storage, media, and backup services 100% untouched; added on-demand SQLite mirroring on Android launcher tap in `SettingsView.tsx` and `NativeKotlinHubScreen.kt`.
- Expanded `Phase4ComposeStateTest.kt` and `verify-release-readiness.ts`.

### Phase 4d — Native Flashcards & Quiz Center (Completed)
- Built `engine/NativeStudyQuizRepository.kt` (1:1 schema parity for `DictionaryTerm` flashcards, `UnifiedQuizQuestion`, and `QuizAttempt`, with accurate answer evaluation across `single_choice`, `multiple_select`, `true_false`, `image_based`, `fill_blank`, and `short_answer`) and `ui/screens/NativeStudyQuizScreen.kt` (interactive flip flashcards with live morphology breakdown + TTS, and full Quiz Center runner with difficulty filters, instant explanations, and score summary).
- Kept all existing WebView Flashcards, Quiz Center, and storage code 100% untouched; added on-demand SQLite mirroring on Android launcher tap in `SettingsView.tsx` and `NativeKotlinHubScreen.kt`.
- Expanded `Phase4ComposeStateTest.kt` and `verify-release-readiness.ts`.

### Phase 4e — Progressive Migration of Remaining Screens to Jetpack Compose (Next)
- Incrementally migrate remaining tabs into native Compose screens while keeping WebView parity:
  1. Interactive Mind Maps, PDF Reader & Medical Drawing
  2. Library, Cloud Sync & Telegram Backup
- Remove the Capacitor WebView dependency only after 100% functional parity and data migration are verified.
