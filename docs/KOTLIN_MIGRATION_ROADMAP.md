# UMEDT Gradual Kotlin Migration Roadmap

This roadmap tracks the incremental **Strangler-Fig** migration of **UMEDT** (`org.umed2.dictengine`) from the Capacitor/TypeScript WebView architecture to native **Kotlin Gradle DSL & Kotlin backend engines** behind the exact existing React/Tailwind UI without losing any existing feature, user data, or release signing compatibility.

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

### Phase 3 — Native Kotlin Medical Morphology, Translation & Knowledge Linker (Completed)
- Built `engine/MedicalMorphologyAffixes.kt` (220 built-in Greek/Latin prefixes, roots, and suffixes) and `engine/MedicalMorphologyEngine.kt` (`decomposeMedicalWord`, `deriveCompoundTermMorphology`, `buildEnglishInflectionCandidates`, `extractInlineBilingualPairsFromText`) with native JS bridge acceleration in `src/engine/hybridTranslator.ts` (seamless fallback on Web/Node).
- Built `engine/NativeKnowledgeLinker.kt` (`detectTermsInTextJson`) with rarest English token & rarest 3-char Arabic anchor indexing.
- Built `engine/NativePharmacologyLinker.kt` (`normalizeToken`, `hasWholePhraseMatch`, `reconcileBidirectionalDrugTopicLinksJson`, `resolveSuggestedTopicIdsForDrugJson`).
- Exposed all Phase 3 native bridges in `MainActivity.kt` (`migrationPhase = 3`) and added JUnit unit tests in `Phase3KotlinEngineTest.kt`.

### Phase 4 — Gradle Kotlin DSL & Native Drugs/Barcode Engine (Completed)
- Migrated Android Gradle build scripts from Groovy (`settings.gradle`, `build.gradle`, `app/build.gradle`) to Kotlin DSL (`settings.gradle.kts`, `build.gradle.kts`, `app/build.gradle.kts`).
- Built `engine/NativeDrugEngine.kt` (1:1 parity for barcode normalization, GTIN-13/GTIN-14 lookup, and 12-tier offline drug search) and wired `drugStorageService.ts` directly to Kotlin on Android behind the exact existing UI.

### Phase 5 — Native Kotlin Quiz Engine & Evaluation (Completed)
- Built `engine/NativeQuizEngine.kt` with 1:1 parity for all 7 quiz question types (`single_choice`, `true_false`, `image_based`, `multiple_select`, `matching`, `fill_blank`, `short_answer`), stem key normalization, deterministic identity fingerprinting, content equivalence checks, and attempt scoring.
- Exposed `evaluateQuizQuestionAnswerNative`, `normalizeQuestionStemKeyNative`, `computeQuestionIdentityFingerprintNative`, `isQuestionContentEquivalentNative`, and `scoreQuizAttemptNative` in `MainActivity.kt` and wired `src/services/quizEngineService.ts` directly to Kotlin on Android behind the exact existing UI (with seamless Web/Node fallback).
- Added unit tests in `NativeQuizEngineTest.kt`.

### Phase 6 — Native Kotlin Learning Hierarchy & Resource Normalization Engine (Completed)
- Built `engine/NativeLearningHierarchyEngine.kt` with 1:1 parity for topic hierarchy resolution/healing (`resolveEffectiveTopicHierarchy`), bilingual heading splitting (`splitBilingualHeading`), and normalization of academic books, exam packages, and media asset records.
- Exposed all 5 native bridge methods in `MainActivity.kt` and wired `src/services/learningHierarchyService.ts` directly to Kotlin on Android behind the exact existing UI (with seamless Web/Node fallback).
- Added unit tests in `NativeLearningHierarchyEngineTest.kt`.

### Phase 7 — Native Kotlin Data Platform Security & Versioning Engine (Completed)
- Built `engine/NativeDataPlatformEngine.kt` with 1:1 parity for SemVer/CalVer comparison, manifest schema/minAppVersion compatibility checks, Zip Slip & dangerous archive extension guarding, PEM key normalization, GitHub/CDN manifest URL normalization, and native SHA-256 hashing.
- Exposed all 7 native bridge methods in `MainActivity.kt` and wired `src/services/dataPlatformService.ts` directly to Kotlin on Android behind the exact existing UI (with seamless Web/Node fallback).
- Added unit tests in `NativeDataPlatformEngineTest.kt`.

### Phase 8 — Native Kotlin Telegram Backup Sanitization & Schedule Engine (Completed)
- Built `engine/NativeTelegramBackupEngine.kt` with 1:1 parity for bot token masking/redaction, inline binary media stripping for topics and books prior to backup packaging, and scheduled backup due-time evaluation.
- Exposed all 5 native bridge methods in `MainActivity.kt` and wired `src/services/telegramBackupService.ts` directly to Kotlin on Android behind the exact existing UI (with seamless Web/Node fallback).
- Added unit tests in `NativeTelegramBackupEngineTest.kt`.

### Phase 9 — Native Kotlin Cloud Library Sync & Media Classification Engines (Completed — Final Backend Milestone)
- Built `engine/NativeCloudSyncEngine.kt` with 1:1 parity for canonical JSON serialization, fast deterministic hashing, cryptographic SHA-256 entity digests, and topic media/attachment deduplication (`src/services/cloudLibrarySyncService.ts`).
- Built `engine/NativeMediaStorageEngine.kt` with 1:1 parity for MIME normalization, external media kind/embed detection (YouTube/Vimeo/Google Drive/direct media), and downloadable URL validation (`src/services/mediaStorageService.ts`).
- Exposed all 7 native bridge methods in `MainActivity.kt`, added JUnit tests in `NativeCloudSyncEngineTest.kt` and `NativeMediaStorageEngineTest.kt`, and closed the Kotlin backend engine migration while preserving 100% of the exact original React + Tailwind UI.
