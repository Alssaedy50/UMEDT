package org.umed2.dictengine

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebSettings
import android.os.Build
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient
import org.json.JSONArray
import org.json.JSONObject
import org.umed2.dictengine.engine.MedicalMorphologyEngine
import org.umed2.dictengine.engine.NativeKnowledgeLinker
import org.umed2.dictengine.engine.NativeOfflineDictionaryEngine
import org.umed2.dictengine.engine.NativeDrugEngine
import org.umed2.dictengine.engine.NativeQuizEngine
import org.umed2.dictengine.engine.NativeEcgEngine
import org.umed2.dictengine.engine.NativeSlideOcclusionEngine
import org.umed2.dictengine.engine.NativeLearningHierarchyEngine
import org.umed2.dictengine.engine.NativeDataPlatformEngine
import org.umed2.dictengine.engine.NativeTelegramBackupEngine
import org.umed2.dictengine.engine.NativeCloudSyncEngine
import org.umed2.dictengine.engine.NativeMediaStorageEngine
import org.umed2.dictengine.engine.NativePharmacologyLinker
import org.umed2.dictengine.engine.TermIdentityEngine
import org.umed2.dictengine.nativebridge.ApkUpdateService
import org.umed2.dictengine.nativebridge.KeystoreCryptoManager
import org.umed2.dictengine.nativebridge.NativeApkUpdater
import org.umed2.dictengine.nativebridge.NativeFileManager
import org.umed2.dictengine.nativebridge.NativeNetworkBridge
import org.umed2.dictengine.nativebridge.NativeSpeechTtsManager
import org.umed2.dictengine.storage.NativeUmedPackageVerifier
import org.umed2.dictengine.storage.NativeUmedtDatabase
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : BridgeActivity() {

    companion object {
        private const val REQ_RECORD_AUDIO_CODE = 7101
        private const val REQ_VOICE_SEARCH_CODE = 7102
    }

    @Volatile
    private var nativeBridgeAttached: Boolean = false
    private var renderProcessRecoveryAttached: Boolean = false
    private var renderProcessRecoveryAttempts: Int = 0
    private var voiceSearchLauncher: ActivityResultLauncher<Intent>? = null
    private lateinit var speechTtsManager: NativeSpeechTtsManager
    private lateinit var offlineDictionaryEngine: NativeOfflineDictionaryEngine
    private lateinit var nativeDatabase: NativeUmedtDatabase
    private var lastRootBackPressAtMs: Long = 0L
    private var backExitToast: Toast? = null
    private val updaterEventSink: (String, String) -> Unit = { eventName, detailJson ->
        dispatchJsEvent(eventName, detailJson)
    }
    private val updaterInstallSink: (File, String, String) -> Unit = { apkFile, version, fileName ->
        NativeApkUpdater.launchApkInstallerOnUi(
            activity = this,
            apkFile = apkFile,
            version = version,
            fileName = fileName,
            dispatchJsEvent = updaterEventSink
        )
    }

    private fun ensureSpeechTtsManager(): NativeSpeechTtsManager {
        if (!::speechTtsManager.isInitialized) {
            speechTtsManager = NativeSpeechTtsManager(
                activity = this,
                dispatchJsEvent = { eventName, detailJson -> dispatchJsEvent(eventName, detailJson) },
                launchFallbackIntent = { intent ->
                    val launcher = voiceSearchLauncher
                    if (launcher != null) {
                        launcher.launch(intent)
                    } else {
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, REQ_VOICE_SEARCH_CODE)
                    }
                }
            )
        }
        return speechTtsManager
    }

    private fun ensureOfflineDictionaryEngine(): NativeOfflineDictionaryEngine {
        if (!::offlineDictionaryEngine.isInitialized) {
            offlineDictionaryEngine = NativeOfflineDictionaryEngine(applicationContext)
        }
        return offlineDictionaryEngine
    }

    private fun ensureNativeDatabase(): NativeUmedtDatabase {
        if (!::nativeDatabase.isInitialized) {
            nativeDatabase = NativeUmedtDatabase(applicationContext)
        }
        return nativeDatabase
    }

    override fun load() {
        // CRITICAL: Register JS interfaces BEFORE super.load() invokes webView.loadUrl()
        // so Android WebView injects window.UMEDAndroidBridge and window.UMEDNativeDownloader
        // into the initial JavaScript context on first launch (without needing a reload).
        try {
            val rawView = findViewById<View>(com.getcapacitor.android.R.id.webview)
            if (rawView is WebView) {
                attachNativeBridgeToWebView(rawView)
            }
        } catch (_: Exception) {
        }
        super.load()
        attachNativeDownloadBridge()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ensureSpeechTtsManager()

        voiceSearchLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { result ->
            ensureSpeechTtsManager().voiceRecognizerActive = false
            try {
                val data = result.data
                if (result.resultCode == RESULT_OK && data != null) {
                    val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                    val spokenText = matches?.firstOrNull()?.trim()
                    if (!spokenText.isNullOrEmpty()) {
                        dispatchJsEvent(
                            "umed-voice-search-result",
                            "{\"text\":${JSONObject.quote(spokenText)}}"
                        )
                        return@registerForActivityResult
                    }
                }
                dispatchJsEvent("umed-voice-search-error", "{\"code\":\"cancelled\"}")
            } catch (_: Exception) {
                dispatchJsEvent(
                    "umed-voice-search-error",
                    "{\"code\":\"error\",\"message\":${JSONObject.quote("تعذر معالجة الصوت الملتقط. حاول مرة أخرى.")}}"
                )
            }
        }

        applySafeSystemBarInsets()
        attachNativeDownloadBridge()
        registerAndroidBackNavigationHandler()

        // Defer TTS engine binding so WebView first paint is never delayed.
        Handler(Looper.getMainLooper()).postDelayed({
            if (isFinishing || isDestroyed) {
                return@postDelayed
            }
            ensureSpeechTtsManager().initNativeTts(false)
        }, 650)
    }

    override fun onStart() {
        super.onStart()
        isActivityVisible = true
        backgroundIdleHandler.removeCallbacks(backgroundIdleStopRunnable)
        attachNativeDownloadBridge()
        NativeApkUpdater.attachHost(
            isForeground = false,
            eventSink = updaterEventSink,
            installSink = updaterInstallSink
        )
    }

    private val backgroundIdleHandler = Handler(Looper.getMainLooper())
    private var isActivityVisible = false
    private val backgroundIdleStopMs = 15L * 60L * 1000L // 15 minutes in background -> auto-stop to free RAM
    private val backgroundIdleStopRunnable = Runnable {
        if (!isActivityVisible && !isFinishing && !isDestroyed) {
            try {
                bridge?.webView?.clearCache(false)
            } catch (_: Exception) {
            }
            finish()
        }
    }

    override fun onResume() {
        super.onResume()
        isActivityVisible = true
        backgroundIdleHandler.removeCallbacks(backgroundIdleStopRunnable)
        try {
            bridge?.webView?.onResume()
        } catch (_: Exception) {
        }
        NativeApkUpdater.attachHost(
            isForeground = true,
            eventSink = updaterEventSink,
            installSink = updaterInstallSink
        )
        NativeApkUpdater.emitCurrentSnapshot(applicationContext)
        consumePendingInstallIntent(intent)
    }

    override fun onPause() {
        NativeApkUpdater.setAppInForeground(false)
        super.onPause()
    }

    override fun onStop() {
        isActivityVisible = false
        try {
            bridge?.webView?.onPause()
        } catch (_: Exception) {
        }
        backgroundIdleHandler.removeCallbacks(backgroundIdleStopRunnable)
        backgroundIdleHandler.postDelayed(backgroundIdleStopRunnable, backgroundIdleStopMs)
        super.onStop()
    }

    @Deprecated("Deprecated in Java")
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (!isActivityVisible && level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
            try {
                bridge?.webView?.clearCache(false)
            } catch (_: Exception) {
            }
            if (level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE && !isFinishing && !isDestroyed) {
                backgroundIdleHandler.removeCallbacks(backgroundIdleStopRunnable)
                finish()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        NativeApkUpdater.attachHost(
            isForeground = true,
            eventSink = updaterEventSink,
            installSink = updaterInstallSink
        )
        consumePendingInstallIntent(intent)
    }

    private fun consumePendingInstallIntent(targetIntent: Intent?) {
        try {
            if (targetIntent?.getBooleanExtra(ApkUpdateService.EXTRA_INSTALL_PENDING_APK, false) == true) {
                targetIntent.removeExtra(ApkUpdateService.EXTRA_INSTALL_PENDING_APK)
                NativeApkUpdater.installPendingApk(this, updaterEventSink)
            }
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        backgroundIdleHandler.removeCallbacks(backgroundIdleStopRunnable)
        NativeApkUpdater.detachHost(updaterEventSink)
        if (::speechTtsManager.isInitialized) {
            speechTtsManager.shutdown()
        }
        if (::nativeDatabase.isInitialized) {
            try {
                nativeDatabase.close()
            } catch (_: Exception) {
            }
        }
        try {
            backExitToast?.cancel()
            backExitToast = null
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    private fun registerAndroidBackNavigationHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                try {
                    val webView = bridge?.webView
                    if (webView == null) {
                        handleRootBackExit()
                        return
                    }
                    webView.evaluateJavascript(
                        "(function(){try{return Boolean(window.__umedtHandleAndroidBack && window.__umedtHandleAndroidBack());}catch(e){return false;}})();"
                    ) { value ->
                        if (value != "true") {
                            handleRootBackExit()
                        }
                    }
                } catch (_: Exception) {
                    handleRootBackExit()
                }
            }
        })
    }

    private fun handleRootBackExit() {
        val now = System.currentTimeMillis()
        if (now - lastRootBackPressAtMs < 2000L) {
            backExitToast?.cancel()
            backExitToast = null
            moveTaskToBack(true)
        } else {
            lastRootBackPressAtMs = now
            backExitToast?.cancel()
            backExitToast = Toast.makeText(this, "اضغط مرة أخرى للخروج", Toast.LENGTH_SHORT).also {
                it.show()
            }
        }
    }

    private fun dispatchJsEvent(eventName: String, detailJson: String) {
        runOnUiThread {
            try {
                val webView = bridge?.webView ?: return@runOnUiThread
                val script = "window.dispatchEvent(new CustomEvent(${JSONObject.quote(eventName)}, { detail: $detailJson }));"
                webView.evaluateJavascript(script, null)
            } catch (_: Exception) {
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_RECORD_AUDIO_CODE) {
            val manager = ensureSpeechTtsManager()
            val langToResume = manager.pendingVoiceLang
            manager.pendingVoiceLang = null
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            if (langToResume != null) {
                if (granted) {
                    manager.launchNativeVoiceSearchOnUi(langToResume)
                } else {
                    dispatchJsEvent(
                        "umed-voice-search-error",
                        "{\"code\":\"permission_denied\",\"message\":${JSONObject.quote("تم رفض صلاحية الميكروفون. فعّل إذن الميكروفون من إعدادات التطبيق لاستخدام البحث الصوتي.")}}"
                    )
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_VOICE_SEARCH_CODE) {
            ensureSpeechTtsManager().voiceRecognizerActive = false
            try {
                if (resultCode == RESULT_OK && data != null) {
                    val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                    val spokenText = matches?.firstOrNull()?.trim()
                    if (!spokenText.isNullOrEmpty()) {
                        dispatchJsEvent(
                            "umed-voice-search-result",
                            "{\"text\":${JSONObject.quote(spokenText)}}"
                        )
                        return
                    }
                }
                dispatchJsEvent("umed-voice-search-error", "{\"code\":\"cancelled\"}")
            } catch (_: Exception) {
                dispatchJsEvent("umed-voice-search-error", "{\"code\":\"error\"}")
            }
        }
    }

    private fun applySafeSystemBarInsets() {
        try {
            WindowCompat.setDecorFitsSystemWindows(window, true)
            @Suppress("DEPRECATION")
            window.statusBarColor = Color.parseColor("#020617")
            @Suppress("DEPRECATION")
            window.navigationBarColor = Color.parseColor("#020617")
            WindowCompat.getInsetsController(window, window.decorView)?.apply {
                isAppearanceLightStatusBars = false
                isAppearanceLightNavigationBars = false
            }
            val contentView = findViewById<View>(android.R.id.content)
            if (contentView != null) {
                contentView.setBackgroundColor(Color.parseColor("#020617"))
                ViewCompat.setOnApplyWindowInsetsListener(contentView) { v, windowInsets ->
                    val sysBars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() or
                            WindowInsetsCompat.Type.displayCutout() or
                            WindowInsetsCompat.Type.ime()
                    )
                    v.setPadding(sysBars.left, sysBars.top, sysBars.right, sysBars.bottom)
                    WindowInsetsCompat.CONSUMED
                }
                ViewCompat.requestApplyInsets(contentView)
            }
        } catch (_: Exception) {
        }
    }

    private fun attachNativeBridgeToWebView(webView: WebView?) {
        if (webView == null) return
        try {
            webView.settings.apply {
                javaScriptEnabled = true
                allowFileAccess = true
                domStorageEnabled = true
                databaseEnabled = true
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                mediaPlaybackRequiresUserGesture = false
            }
            webView.isFocusable = true
            webView.isFocusableInTouchMode = true

            if (!nativeBridgeAttached) {
                val bridgeInstance = UMEDNativeDownloader()
                webView.addJavascriptInterface(bridgeInstance, "UMEDNativeDownloader")
                webView.addJavascriptInterface(bridgeInstance, "UMEDAndroidBridge")
                nativeBridgeAttached = true
            }
        } catch (_: Exception) {
        }
    }

    private fun attachNativeDownloadBridge() {
        try {
            val currentBridge = bridge ?: return
            val webView = currentBridge.webView ?: return
            attachNativeBridgeToWebView(webView)

            if (!renderProcessRecoveryAttached && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                renderProcessRecoveryAttached = true
                webView.webViewClient = object : BridgeWebViewClient(currentBridge) {
                    override fun onRenderProcessGone(
                        view: WebView?,
                        detail: RenderProcessGoneDetail?
                    ): Boolean {
                        if (renderProcessRecoveryAttempts < 1) {
                            renderProcessRecoveryAttempts += 1
                            runOnUiThread {
                                try {
                                    recreate()
                                } catch (_: Exception) {
                                }
                            }
                            return true
                        }
                        return super.onRenderProcessGone(view, detail)
                    }
                }
            }

            webView.setDownloadListener { url, _, contentDisposition, mimetype, _ ->
                try {
                    if (url != null && url.startsWith("data:")) {
                        val commaIndex = url.indexOf(',')
                        if (commaIndex != -1) {
                            val header = url.substring(5, commaIndex)
                            val dataPart = url.substring(commaIndex + 1)
                            var resolvedMime = if (!mimetype.isNullOrEmpty()) mimetype else "application/octet-stream"
                            if (header.contains(";")) {
                                resolvedMime = header.substring(0, header.indexOf(';'))
                            }
                            val fileName = URLUtil.guessFileName(url, contentDisposition, resolvedMime)
                            val base64Payload = if (header.contains("base64")) {
                                Uri.decode(dataPart)
                            } else {
                                val rawBytes = Uri.decode(dataPart).toByteArray(StandardCharsets.UTF_8)
                                Base64.encodeToString(rawBytes, Base64.NO_WRAP)
                            }
                            NativeFileManager.saveBase64FileToDownloads(
                                this@MainActivity,
                                fileName,
                                base64Payload,
                                resolvedMime
                            )
                        }
                    }
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
        }
    }

    inner class UMEDNativeDownloader {

        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun getNativeRuntimeInfo(): String {
            return JSONObject().apply {
                put("language", "kotlin")
                put("migrationPhase", 3)
                put("appId", packageName)
                put(
                    "capabilities",
                    JSONArray(
                        listOf(
                            "keystore",
                            "files",
                            "network",
                            "speech_tts",
                            "offline_dictionary",
                            "sqlite_storage",
                            "umed_package_verifier",
                            "term_identity",
                            "medical_morphology",
                            "knowledge_linker",
                            "pharmacology_linker",
                            "in_app_apk_updater"
                        )
                    )
                )
            }.toString()
        }

        // --- Phase 3: Native Kotlin Medical Morphology, Knowledge Linker & Pharmacology Linker ---

        @JavascriptInterface
        fun decomposeMedicalWordNative(rawWord: String?): String {
            return try {
                MedicalMorphologyEngine.decomposeMedicalWordJson(rawWord)
            } catch (_: Exception) {
                "{}"
            }
        }

        @JavascriptInterface
        fun deriveCompoundTermMorphologyNative(termText: String?): String {
            return try {
                MedicalMorphologyEngine.deriveCompoundTermMorphologyJson(termText)
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun buildEnglishInflectionCandidatesNative(rawWord: String?): String {
            return try {
                MedicalMorphologyEngine.buildEnglishInflectionCandidatesJson(rawWord)
            } catch (_: Exception) {
                "[]"
            }
        }

        @JavascriptInterface
        fun extractInlineBilingualPairsNative(text: String?): String {
            return try {
                MedicalMorphologyEngine.extractInlineBilingualPairsJson(text)
            } catch (_: Exception) {
                "{}"
            }
        }

        @JavascriptInterface
        fun detectTermsInTextNative(text: String?, termsJson: String?): String {
            return try {
                NativeKnowledgeLinker.detectTermsInTextJson(text, termsJson)
            } catch (_: Exception) {
                "[]"
            }
        }

        @JavascriptInterface
        fun reconcileDrugTopicLinksNative(drugsJson: String?, topicsJson: String?): String {
            return try {
                NativePharmacologyLinker.reconcileBidirectionalDrugTopicLinksJson(drugsJson, topicsJson)
            } catch (_: Exception) {
                "{}"
            }
        }

        @JavascriptInterface
        fun resolveSuggestedTopicsForDrugNative(drugJson: String?, topicsJson: String?): String {
            return try {
                NativePharmacologyLinker.resolveSuggestedTopicIdsForDrugJson(drugJson, topicsJson)
            } catch (_: Exception) {
                "[]"
            }
        }

        // --- Phase 2: Native Kotlin Offline Dictionary, Term Identity, SQLite Storage & UMED Package Verifier ---

        @JavascriptInterface
        fun searchOfflineDictionaryNative(query: String?, scope: String?, limit: Int): String {
            return try {
                ensureOfflineDictionaryEngine().searchOfflineDictionariesJson(query, scope, limit)
            } catch (_: Exception) {
                "[]"
            }
        }

        @JavascriptInterface
        fun getOfflineDictionaryStatsNative(): String {
            return try {
                ensureOfflineDictionaryEngine().getStatsJson()
            } catch (_: Exception) {
                "{}"
            }
        }

        @JavascriptInterface
        fun normalizeMedicalTermKeyNative(value: String?): String =
            TermIdentityEngine.normalizeMedicalTermKey(value)

        @JavascriptInterface
        fun nativeDbPut(key: String?, valueJson: String?): Boolean =
            ensureNativeDatabase().putItem(key, valueJson)

        @JavascriptInterface
        fun nativeDbGet(key: String?): String =
            ensureNativeDatabase().getItem(key) ?: ""

        @JavascriptInterface
        fun nativeDbRemove(key: String?): Boolean =
            ensureNativeDatabase().removeItem(key)

        @JavascriptInterface
        fun nativeDbStats(): String =
            ensureNativeDatabase().getStatsJson()

        @JavascriptInterface
        fun verifyUmedPackageBase64Native(base64Payload: String?): String =
            NativeUmedPackageVerifier.inspectUmedPackageBase64(base64Payload)

        @JavascriptInterface
        fun computeSha256HexNative(base64Payload: String?): String =
            NativeUmedPackageVerifier.computeSha256HexFromBase64(base64Payload)

        // --- Phase 1: Native System, Audio, Files, Network, Keystore & Clipboard Bridges ---

        @JavascriptInterface
        fun getSystemFontScale(): Float {
            return try {
                this@MainActivity.resources.configuration.fontScale
            } catch (_: Exception) {
                1.0f
            }
        }

        @JavascriptInterface
        fun setUseSystemFontScale(useSystemFont: Boolean) {
            try {
                this@MainActivity.runOnUiThread {
                    try {
                        val settings = this@MainActivity.bridge?.webView?.settings ?: return@runOnUiThread
                        if (useSystemFont) {
                            val sysScale = this@MainActivity.resources.configuration.fontScale
                            val zoom = max(75, min(130, (sysScale * 100f).roundToInt()))
                            settings.textZoom = zoom
                        } else {
                            settings.textZoom = 100
                        }
                    } catch (_: Exception) {
                    }
                }
            } catch (_: Exception) {
            }
        }

        @JavascriptInterface
        fun hasMicrophonePermission(): Boolean {
            return ContextCompat.checkSelfPermission(
                this@MainActivity,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
        }

        @JavascriptInterface
        fun requestMicrophonePermission(): Boolean {
            if (hasMicrophonePermission()) {
                return true
            }
            ActivityCompat.requestPermissions(
                this@MainActivity,
                arrayOf(Manifest.permission.RECORD_AUDIO),
                REQ_RECORD_AUDIO_CODE
            )
            return false
        }

        @JavascriptInterface
        fun isTtsAvailable(): Boolean = ensureSpeechTtsManager().isTtsAvailable()

        @JavascriptInterface
        fun speakText(text: String?, lang: String?, key: String?): String =
            ensureSpeechTtsManager().speakText(text, lang, key)

        @JavascriptInterface
        fun stopSpeaking() {
            ensureSpeechTtsManager().stopSpeaking()
        }

        @JavascriptInterface
        fun isVoiceSearchAvailable(): Boolean = ensureSpeechTtsManager().isVoiceSearchAvailable()

        @JavascriptInterface
        fun startVoiceSearch(lang: String?): String {
            val res = JSONObject()
            try {
                val resolvedLang = if (!lang.isNullOrBlank()) lang.trim() else "en-US"
                if (!hasMicrophonePermission()) {
                    ensureSpeechTtsManager().pendingVoiceLang = resolvedLang
                    this@MainActivity.runOnUiThread {
                        ActivityCompat.requestPermissions(
                            this@MainActivity,
                            arrayOf(Manifest.permission.RECORD_AUDIO),
                            REQ_RECORD_AUDIO_CODE
                        )
                    }
                    res.put("ok", false)
                    res.put("permissionRequested", true)
                    res.put("message", "يرجى الموافقة على صلاحية الميكروفون لبدء البحث الصوتي...")
                    return res.toString()
                }

                ensureSpeechTtsManager().launchNativeVoiceSearchOnUi(resolvedLang)
                res.put("ok", true)
            } catch (e: Exception) {
                try {
                    res.put("ok", false)
                    res.put("error", e.message ?: "تعذر بدء الإدخال الصوتي")
                } catch (_: Exception) {
                }
            }
            return res.toString()
        }

        @JavascriptInterface
        fun stopVoiceSearch() {
            val manager = ensureSpeechTtsManager()
            manager.pendingVoiceLang = null
            this@MainActivity.runOnUiThread { manager.destroyNativeSpeechRecognizer() }
        }

        @JavascriptInterface
        fun saveBase64FileToDownloads(filename: String?, base64Data: String?, mimeType: String?): String =
            NativeFileManager.saveBase64FileToDownloads(this@MainActivity, filename, base64Data, mimeType)

        @JavascriptInterface
        fun openDownloadedFile(filename: String?, mimeType: String?): String =
            NativeFileManager.openDownloadedFile(this@MainActivity, filename, mimeType)

        @JavascriptInterface
        fun shareDownloadedFile(filename: String?, mimeType: String?, title: String?): String =
            NativeFileManager.shareDownloadedFile(this@MainActivity, filename, mimeType, title)

        @JavascriptInterface
        fun fetchRemoteUrlBase64(urlString: String?): String =
            NativeNetworkBridge.fetchRemoteUrlBase64(urlString)

        @JavascriptInterface
        fun fetchRemoteUrlBase64Async(urlString: String?, callbackId: String?) {
            Thread({
                val resultJson = fetchRemoteUrlBase64(urlString)
                runOnUiThread {
                    try {
                        val wv = bridge?.webView ?: return@runOnUiThread
                        val js = "window.__umedtResolveNativeFetch && window.__umedtResolveNativeFetch(" +
                            "${JSONObject.quote(callbackId ?: "")},${JSONObject.quote(resultJson)});"
                        wv.evaluateJavascript(js, null)
                    } catch (_: Exception) {
                    }
                }
            }, "umedt-remote-fetch").start()
        }

        @JavascriptInterface
        fun uploadMultipartDocument(
            urlString: String?,
            chatId: String?,
            caption: String?,
            filename: String?,
            mimeType: String?,
            base64Payload: String?
        ): String = NativeNetworkBridge.uploadMultipartDocument(
            urlString,
            chatId,
            caption,
            filename,
            mimeType,
            base64Payload
        )

        @JavascriptInterface
        fun listDownloadedFiles(): String =
            NativeFileManager.listDownloadedFiles(this@MainActivity)

        @JavascriptInterface
        fun encryptSecretWithKeystore(plainText: String?): String =
            KeystoreCryptoManager.encryptSecretWithKeystore(plainText)

        @JavascriptInterface
        fun decryptSecretWithKeystore(encryptedPayload: String?): String =
            KeystoreCryptoManager.decryptSecretWithKeystore(encryptedPayload)

        @JavascriptInterface
        fun openExternalUrl(urlString: String?, mimeType: String?): String =
            NativeFileManager.openExternalUrl(this@MainActivity, urlString, mimeType)

        @JavascriptInterface
        fun downloadAndInstallApk(urlString: String?, versionTag: String?, fileName: String?): String =
            NativeApkUpdater.startDownloadAndInstall(
                activity = this@MainActivity,
                urlString = urlString,
                versionTag = versionTag,
                fileName = fileName
            )

        @JavascriptInterface
        fun installPendingApk(): String =
            NativeApkUpdater.installPendingApk(
                activity = this@MainActivity,
                dispatchJsEvent = updaterEventSink
            )

        @JavascriptInterface
        fun pauseApkDownload(): String =
            NativeApkUpdater.pauseDownload(this@MainActivity)

        @JavascriptInterface
        fun getApkDownloadStatus(versionTag: String?, fileName: String?): String =
            NativeApkUpdater.getDownloadStatus(this@MainActivity, versionTag, fileName)

        @JavascriptInterface
        fun checkLatestGithubRelease(ownerRepo: String?): String =
            NativeApkUpdater.checkLatestGithubRelease(ownerRepo)


        @JavascriptInterface
        fun analyzeEcgImageOffline(
            base64Image: String?,
            paperSpeedMmPerSec: Double,
            stripDurationSec: Double
        ): String = NativeEcgEngine.analyzeEcgImageOffline(
            base64Image = base64Image,
            paperSpeedMmPerSec = paperSpeedMmPerSec,
            stripDurationSec = stripDurationSec,
            bandMode = "auto"
        )

        @JavascriptInterface
        fun analyzeEcgImageOfflineWithBand(
            base64Image: String?,
            paperSpeedMmPerSec: Double,
            stripDurationSec: Double,
            bandMode: String?
        ): String = NativeEcgEngine.analyzeEcgImageOffline(
            base64Image = base64Image,
            paperSpeedMmPerSec = paperSpeedMmPerSec,
            stripDurationSec = stripDurationSec,
            bandMode = bandMode ?: "auto"
        )

        @JavascriptInterface
        fun analyzeEcgImageOfflineWithCrop(
            base64Image: String?,
            paperSpeedMmPerSec: Double,
            stripDurationSec: Double,
            bandMode: String?,
            cropTopRatio: Double,
            cropBottomRatio: Double,
            cropLeftRatio: Double,
            cropRightRatio: Double
        ): String = NativeEcgEngine.analyzeEcgImageOffline(
            base64Image = base64Image,
            paperSpeedMmPerSec = paperSpeedMmPerSec,
            stripDurationSec = stripDurationSec,
            bandMode = bandMode ?: "auto",
            cropTopRatio = cropTopRatio,
            cropBottomRatio = cropBottomRatio,
            cropLeftRatio = cropLeftRatio,
            cropRightRatio = cropRightRatio
        )

        @JavascriptInterface
        fun analyzeEcgImageOfflinePro(
            base64Image: String?,
            paperSpeedMmPerSec: Double,
            stripDurationSec: Double,
            bandMode: String?,
            cropTopRatio: Double,
            cropBottomRatio: Double,
            cropLeftRatio: Double,
            cropRightRatio: Double,
            rotationDeg: Double
        ): String = NativeEcgEngine.analyzeEcgImageOffline(
            base64Image = base64Image,
            paperSpeedMmPerSec = paperSpeedMmPerSec,
            stripDurationSec = stripDurationSec,
            bandMode = bandMode ?: "auto",
            cropTopRatio = cropTopRatio,
            cropBottomRatio = cropBottomRatio,
            cropLeftRatio = cropLeftRatio,
            cropRightRatio = cropRightRatio,
            rotationDeg = rotationDeg
        )

        @JavascriptInterface
        fun analyzeEcg12LeadGridOffline(
            base64Image: String?,
            layoutMode: String?,
            paperSpeedMmPerSec: Double,
            cropTopRatio: Double,
            cropBottomRatio: Double,
            cropLeftRatio: Double,
            cropRightRatio: Double,
            rotationDeg: Double
        ): String = NativeEcgEngine.analyzeEcg12LeadGridOffline(
            base64Image = base64Image,
            layoutMode = layoutMode ?: "grid_4x3_rhythm",
            paperSpeedMmPerSec = paperSpeedMmPerSec,
            cropTopRatio = cropTopRatio,
            cropBottomRatio = cropBottomRatio,
            cropLeftRatio = cropLeftRatio,
            cropRightRatio = cropRightRatio,
            rotationDeg = rotationDeg,
            context = applicationContext
        )

        @JavascriptInterface
        fun detectEcgLayoutOffline(base64Image: String?): String =
            NativeEcgEngine.detectEcgLayoutOffline(base64Image)

        @JavascriptInterface
        fun detectSlideTextMasksOffline(base64Image: String?): String =
            NativeSlideOcclusionEngine.detectSlideTextMasksOffline(base64Image)

        @JavascriptInterface
        fun setScreenOrientation(mode: String?) {
            val m = (mode ?: "unspecified").lowercase().trim()
            runOnUiThread {
                try {
                    requestedOrientation = when (m) {
                        "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                        else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                    }
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun cancelApkDownload(): String =
            NativeApkUpdater.cancelDownload(this@MainActivity)

        private fun readClipboardTextOnMainThread(): String {
            return try {
                val cm = this@MainActivity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                if (cm == null || !cm.hasPrimaryClip()) return ""
                val clip = cm.primaryClip ?: return ""
                if (clip.itemCount == 0) return ""
                val sb = StringBuilder()
                for (i in 0 until clip.itemCount) {
                    val item = clip.getItemAt(i) ?: continue
                    var raw: CharSequence? = item.text
                    if (raw.isNullOrEmpty()) {
                        raw = item.coerceToText(this@MainActivity)
                    }
                    if (!raw.isNullOrEmpty()) {
                        if (sb.isNotEmpty()) sb.append('\n')
                        sb.append(raw)
                    }
                }
                sb.toString()
            } catch (_: Exception) {
                ""
            }
        }


        @JavascriptInterface
        fun normalizeDrugBarcodeNative(rawBarcode: String?): String {
            return NativeDrugEngine.normalizeBarcode(rawBarcode)
        }

        @JavascriptInterface
        fun lookupDrugIdsByBarcodeNative(drugsJson: String?, rawBarcode: String?): String {
            return NativeDrugEngine.lookupDrugIdsByBarcode(drugsJson, rawBarcode)
        }

        @JavascriptInterface
        fun searchDrugIdsNative(
            drugsJson: String?,
            query: String?,
            drugClass: String?,
            favoritesOnly: Boolean
        ): String {
            return NativeDrugEngine.searchDrugIds(drugsJson, query, drugClass, favoritesOnly)
        }

        @JavascriptInterface
        fun evaluateQuizQuestionAnswerNative(
            questionJson: String?,
            userResponseJson: String?
        ): Boolean {
            return NativeQuizEngine.evaluateQuizQuestionAnswer(questionJson, userResponseJson)
        }

        @JavascriptInterface
        fun normalizeQuestionStemKeyNative(raw: String?): String {
            return NativeQuizEngine.normalizeQuestionStemKey(raw)
        }

        @JavascriptInterface
        fun computeQuestionIdentityFingerprintNative(questionJson: String?): String {
            return NativeQuizEngine.computeQuestionIdentityFingerprint(questionJson)
        }

        @JavascriptInterface
        fun isQuestionContentEquivalentNative(
            existingJson: String?,
            incomingJson: String?
        ): Boolean {
            return NativeQuizEngine.isQuestionContentEquivalent(existingJson, incomingJson)
        }

        @JavascriptInterface
        fun scoreQuizAttemptNative(totalQuestions: Int, answersJson: String?): String {
            return NativeQuizEngine.scoreQuizAttemptJson(totalQuestions, answersJson)
        }

        @JavascriptInterface
        fun resolveEffectiveTopicHierarchyNative(
            topicJson: String?,
            availableSubjectsJson: String?
        ): String {
            return NativeLearningHierarchyEngine.resolveEffectiveTopicHierarchyJson(
                topicJson,
                availableSubjectsJson
            )
        }

        @JavascriptInterface
        fun splitBilingualHeadingNative(rawHeading: String?): String {
            return NativeLearningHierarchyEngine.splitBilingualHeadingJson(rawHeading)
        }

        @JavascriptInterface
        fun normalizeAcademicBookResourceNative(rawJson: String?): String {
            return NativeLearningHierarchyEngine.normalizeAcademicBookResourceJson(rawJson)
        }

        @JavascriptInterface
        fun normalizeAcademicExamPackageNative(rawJson: String?): String {
            return NativeLearningHierarchyEngine.normalizeAcademicExamPackageJson(rawJson)
        }

        @JavascriptInterface
        fun normalizeMediaAssetRecordNative(rawJson: String?): String {
            return NativeLearningHierarchyEngine.normalizeMediaAssetRecordJson(rawJson)
        }

        @JavascriptInterface
        fun compareSemverNative(a: String?, b: String?): Int {
            return NativeDataPlatformEngine.compareSemver(a, b)
        }

        @JavascriptInterface
        fun compareDataVersionsNative(a: String?, b: String?): Int {
            return NativeDataPlatformEngine.compareDataVersions(a, b)
        }

        @JavascriptInterface
        fun checkManifestCompatibilityNative(
            manifestJson: String?,
            appVersion: String?,
            dbSchemaVersion: Int
        ): String {
            return NativeDataPlatformEngine.checkManifestCompatibilityJson(
                manifestJson,
                appVersion,
                dbSchemaVersion
            )
        }

        @JavascriptInterface
        fun validateSafeZipEntryPathNative(rawFileName: String?, maxPathDepth: Int): String {
            return NativeDataPlatformEngine.validateSafeZipEntryPathJson(rawFileName, maxPathDepth)
        }

        @JavascriptInterface
        fun normalizePemStringNative(rawPem: String?, preferredLabel: String?): String {
            return NativeDataPlatformEngine.normalizePemString(rawPem, preferredLabel)
        }

        @JavascriptInterface
        fun normalizeManifestUrlNative(inputUrl: String?): String {
            return NativeDataPlatformEngine.normalizeManifestUrl(inputUrl)
        }

        @JavascriptInterface
        fun computeSha256HexFromBase64Native(base64Payload: String?): String {
            return NativeDataPlatformEngine.computeSha256HexFromBase64(base64Payload)
        }

        @JavascriptInterface
        fun maskBotTokenForDisplayNative(token: String?): String {
            return NativeTelegramBackupEngine.maskBotTokenForDisplay(token)
        }

        @JavascriptInterface
        fun redactBotTokenFromTextNative(text: String?, token: String?): String {
            return NativeTelegramBackupEngine.redactBotTokenFromText(text, token)
        }

        @JavascriptInterface
        fun stripBinaryMediaFromTopicsForBackupNative(topicsJson: String?): String {
            return NativeTelegramBackupEngine.stripBinaryMediaFromTopicsForBackupJson(topicsJson)
        }

        @JavascriptInterface
        fun stripBinaryMediaFromBooksForBackupNative(booksJson: String?): String {
            return NativeTelegramBackupEngine.stripBinaryMediaFromBooksForBackupJson(booksJson)
        }

        @JavascriptInterface
        fun isTelegramScheduleDueByElapsedHoursNative(
            schedule: String?,
            customIntervalHours: Double,
            elapsedHours: Double
        ): Boolean {
            return NativeTelegramBackupEngine.isScheduleDueByElapsedHours(
                schedule,
                customIntervalHours,
                elapsedHours
            )
        }

        @JavascriptInterface
        fun canonicalizeForHashNative(entityType: String?, entityJson: String?): String {
            return NativeCloudSyncEngine.canonicalizeForHash(entityType, entityJson)
        }

        @JavascriptInterface
        fun computeDeterministicFastHashHexNative(canonicalText: String?): String {
            return NativeCloudSyncEngine.computeDeterministicFastHashHex(canonicalText)
        }

        @JavascriptInterface
        fun computeEntitySha256HexNative(entityType: String?, entityJson: String?): String {
            return NativeCloudSyncEngine.computeEntitySha256Hex(entityType, entityJson)
        }

        @JavascriptInterface
        fun deduplicateTopicMediaAndAttachmentsNative(topicJson: String?): String {
            return NativeCloudSyncEngine.deduplicateTopicMediaAndAttachmentsJson(topicJson)
        }

        @JavascriptInterface
        fun normalizeMediaMimeTypeNative(
            explicitMime: String?,
            fileName: String?,
            urlOrContent: String?
        ): String {
            return NativeMediaStorageEngine.normalizeMediaMimeType(
                explicitMime,
                fileName,
                urlOrContent
            )
        }

        @JavascriptInterface
        fun detectExternalMediaKindNative(
            rawUrl: String?,
            explicitMime: String?,
            explicitFileName: String?
        ): String {
            return NativeMediaStorageEngine.detectExternalMediaKindJson(
                rawUrl,
                explicitMime,
                explicitFileName
            )
        }

        @JavascriptInterface
        fun isDownloadableMediaUrlNative(
            rawUrl: String?,
            explicitMime: String?,
            explicitFileName: String?
        ): Boolean {
            return NativeMediaStorageEngine.isDownloadableMediaUrl(
                rawUrl,
                explicitMime,
                explicitFileName
            )
        }

        @JavascriptInterface
        fun readClipboardText(): String {
            return try {
                if (Looper.myLooper() == Looper.getMainLooper()) {
                    return readClipboardTextOnMainThread()
                }
                val resultHolder = arrayOf("")
                val latch = CountDownLatch(1)
                this@MainActivity.runOnUiThread {
                    try {
                        resultHolder[0] = readClipboardTextOnMainThread()
                    } finally {
                        latch.countDown()
                    }
                }
                latch.await(1500, TimeUnit.MILLISECONDS)
                resultHolder[0]
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun writeClipboardText(text: String?): Boolean {
            return try {
                val safeText = text ?: ""
                if (Looper.myLooper() == Looper.getMainLooper()) {
                    val cm = this@MainActivity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        ?: return false
                    cm.setPrimaryClip(ClipData.newPlainText("UMEDT", safeText))
                    return true
                }
                val okHolder = booleanArrayOf(false)
                val latch = CountDownLatch(1)
                this@MainActivity.runOnUiThread {
                    try {
                        val cm = this@MainActivity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        if (cm != null) {
                            cm.setPrimaryClip(ClipData.newPlainText("UMEDT", safeText))
                            okHolder[0] = true
                        }
                    } catch (_: Exception) {
                    } finally {
                        latch.countDown()
                    }
                }
                latch.await(1500, TimeUnit.MILLISECONDS)
                okHolder[0]
            } catch (_: Exception) {
                false
            }
        }
    }
}
