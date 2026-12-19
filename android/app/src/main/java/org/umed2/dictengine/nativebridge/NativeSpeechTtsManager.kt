package org.umed2.dictengine.nativebridge

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.media.AudioAttributes
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.util.Locale

/**
 * Native Android Text-to-Speech (with Google TTS fallback) and
 * Speech-to-Text recognizer (in-app SpeechRecognizer with RecognizerIntent fallback).
 */
class NativeSpeechTtsManager(
    private val activity: Activity,
    private val dispatchJsEvent: (eventName: String, detailJson: String) -> Unit,
    private val launchFallbackIntent: (Intent) -> Unit
) {

    private var nativeTts: TextToSpeech? = null
    @Volatile
    private var nativeTtsReady: Boolean = false
    @Volatile
    private var nativeTtsTriedGoogleFallback: Boolean = false
    @Volatile
    private var pendingTtsText: String? = null
    @Volatile
    private var pendingTtsLang: String? = null
    @Volatile
    private var pendingTtsKey: String? = null

    private var nativeSpeechRecognizer: SpeechRecognizer? = null
    @Volatile
    var pendingVoiceLang: String? = null
    @Volatile
    var voiceRecognizerActive: Boolean = false

    fun initNativeTts(forceGoogleEngine: Boolean) {
        if (nativeTts != null && nativeTtsReady && !forceGoogleEngine) {
            return
        }
        try {
            nativeTts?.let { existing ->
                try {
                    existing.stop()
                    existing.shutdown()
                } catch (_: Exception) {
                }
                nativeTts = null
                nativeTtsReady = false
            }

            val listener = TextToSpeech.OnInitListener { status ->
                val tts = nativeTts
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    nativeTtsReady = true
                    try {
                        tts.setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                        tts.setSpeechRate(0.92f)
                        tts.setPitch(1.0f)
                        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(utteranceId: String?) {
                                dispatchJsEvent(
                                    "umed-native-tts-start",
                                    "{\"key\":${JSONObject.quote(utteranceId ?: "")}}"
                                )
                            }

                            override fun onDone(utteranceId: String?) {
                                dispatchJsEvent(
                                    "umed-native-tts-end",
                                    "{\"key\":${JSONObject.quote(utteranceId ?: "")}}"
                                )
                            }

                            @Deprecated("Deprecated in Java")
                            override fun onError(utteranceId: String?) {
                                dispatchJsEvent(
                                    "umed-native-tts-end",
                                    "{\"key\":${JSONObject.quote(utteranceId ?: "")},\"error\":true}"
                                )
                            }

                            override fun onError(utteranceId: String?, errorCode: Int) {
                                dispatchJsEvent(
                                    "umed-native-tts-end",
                                    "{\"key\":${JSONObject.quote(utteranceId ?: "")},\"error\":true}"
                                )
                            }
                        })
                    } catch (_: Exception) {
                    }
                    val queuedText = pendingTtsText
                    val queuedLang = pendingTtsLang
                    val queuedKey = pendingTtsKey
                    pendingTtsText = null
                    pendingTtsLang = null
                    pendingTtsKey = null
                    if (!queuedText.isNullOrBlank()) {
                        speakInternal(queuedText, queuedLang, queuedKey)
                    }
                } else {
                    nativeTtsReady = false
                    nativeTts?.let { failed ->
                        try {
                            failed.shutdown()
                        } catch (_: Exception) {
                        }
                        nativeTts = null
                    }
                    if (!forceGoogleEngine && !nativeTtsTriedGoogleFallback) {
                        nativeTtsTriedGoogleFallback = true
                        activity.runOnUiThread { initNativeTts(true) }
                    }
                }
            }

            nativeTts = if (forceGoogleEngine) {
                TextToSpeech(activity.applicationContext, listener, "com.google.android.tts")
            } else {
                TextToSpeech(activity.applicationContext, listener)
            }
        } catch (_: Exception) {
            nativeTtsReady = false
            nativeTts = null
            if (!forceGoogleEngine && !nativeTtsTriedGoogleFallback) {
                nativeTtsTriedGoogleFallback = true
                activity.runOnUiThread { initNativeTts(true) }
            }
        }
    }

    fun isTtsAvailable(): Boolean {
        if (nativeTts == null) {
            activity.runOnUiThread { initNativeTts(false) }
        }
        return true
    }

    fun speakText(text: String?, lang: String?, key: String?): String {
        val res = JSONObject()
        try {
            if (text.isNullOrBlank()) {
                res.put("ok", false)
                res.put("error", "النص فارغ")
                return res.toString()
            }
            val trimmedText = text.trim()
            if (nativeTts == null || !nativeTtsReady) {
                pendingTtsText = trimmedText
                pendingTtsLang = lang
                pendingTtsKey = key
                if (nativeTts == null) {
                    activity.runOnUiThread { initNativeTts(false) }
                }
                res.put("ok", true)
                res.put("queued", true)
                return res.toString()
            }
            activity.runOnUiThread {
                val started = speakInternal(trimmedText, lang, key)
                if (!started) {
                    dispatchJsEvent(
                        "umed-native-tts-end",
                        "{\"key\":${JSONObject.quote(key ?: "")},\"error\":true}"
                    )
                }
            }
            res.put("ok", true)
        } catch (e: Exception) {
            try {
                res.put("ok", false)
                res.put("error", e.message ?: "خطأ في محرك النطق")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }

    fun stopSpeaking() {
        try {
            pendingTtsText = null
            pendingTtsLang = null
            pendingTtsKey = null
            nativeTts?.stop()
        } catch (_: Exception) {
        }
    }

    private fun speakInternal(text: String?, lang: String?, key: String?): Boolean {
        val tts = nativeTts
        if (tts == null || !nativeTtsReady || text.isNullOrBlank()) {
            return false
        }
        return try {
            val targetLocale = resolveLocale(lang)
            val langRes = tts.setLanguage(targetLocale)
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                val fallbackRes = if (targetLocale.language.equals("ar", ignoreCase = true)) {
                    tts.setLanguage(Locale("ar"))
                } else {
                    tts.setLanguage(Locale.ENGLISH)
                }
                if (fallbackRes == TextToSpeech.LANG_MISSING_DATA || fallbackRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.getDefault())
                }
            }
            tts.setSpeechRate(0.92f)
            tts.setPitch(1.0f)
            val utteranceId = if (!key.isNullOrBlank()) {
                key.trim()
            } else {
                "umedt-tts-${System.currentTimeMillis()}"
            }
            val params = Bundle().apply {
                putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
            }
            val speakStatus = tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, params, utteranceId)
            if (speakStatus != TextToSpeech.SUCCESS && !nativeTtsTriedGoogleFallback) {
                nativeTtsTriedGoogleFallback = true
                pendingTtsText = text.trim()
                pendingTtsLang = lang
                pendingTtsKey = key
                activity.runOnUiThread { initNativeTts(true) }
                return true
            }
            speakStatus == TextToSpeech.SUCCESS
        } catch (_: Exception) {
            false
        }
    }

    private fun resolveLocale(lang: String?): Locale {
        if (lang.isNullOrBlank()) {
            return Locale.US
        }
        val normalized = lang.trim().replace('_', '-')
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                val parsed = Locale.forLanguageTag(normalized)
                if (!parsed.language.isNullOrEmpty()) {
                    return parsed
                }
            }
        } catch (_: Exception) {
        }
        return if (normalized.lowercase(Locale.ROOT).startsWith("ar")) {
            Locale("ar", "SA")
        } else {
            Locale.US
        }
    }

    fun isVoiceSearchAvailable(): Boolean {
        return try {
            if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                return true
            }
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            val activities = activity.packageManager.queryIntentActivities(intent, 0)
            activities.isNotEmpty()
        } catch (_: Exception) {
            false
        }
    }

    fun destroyNativeSpeechRecognizer() {
        voiceRecognizerActive = false
        nativeSpeechRecognizer?.let { recognizer ->
            try {
                recognizer.cancel()
            } catch (_: Exception) {
            }
            try {
                recognizer.destroy()
            } catch (_: Exception) {
            }
            nativeSpeechRecognizer = null
        }
    }

    private fun buildVoiceRecognizerIntent(resolvedLang: String): Intent {
        return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, resolvedLang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, resolvedLang)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.packageName)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            putExtra(
                RecognizerIntent.EXTRA_PROMPT,
                if (resolvedLang.lowercase(Locale.ROOT).startsWith("ar")) {
                    "انطق الكلمة أو المصطلح بالعربية..."
                } else {
                    "Speak the English word or medical term..."
                }
            )
        }
    }

    fun launchVoiceIntentFallback(resolvedLang: String) {
        activity.runOnUiThread {
            try {
                destroyNativeSpeechRecognizer()
                val intent = buildVoiceRecognizerIntent(resolvedLang)
                voiceRecognizerActive = true
                dispatchJsEvent(
                    "umed-voice-search-started",
                    "{\"engine\":\"intent_dialog\",\"lang\":${JSONObject.quote(resolvedLang)}}"
                )
                launchFallbackIntent(intent)
            } catch (_: ActivityNotFoundException) {
                voiceRecognizerActive = false
                dispatchJsEvent(
                    "umed-voice-search-error",
                    "{\"code\":\"not_available\",\"message\":${JSONObject.quote("لا توجد خدمة تعرّف على الصوت مفعّلة على هذا الجهاز. فعّل تطبيق Google أو خدمات الكلام من إعدادات الهاتف.")}}"
                )
            } catch (_: Exception) {
                voiceRecognizerActive = false
                dispatchJsEvent(
                    "umed-voice-search-error",
                    "{\"code\":\"launch_failed\",\"message\":${JSONObject.quote("تعذر فتح خدمة الإدخال الصوتي على هذا الجهاز.")}}"
                )
            }
        }
    }

    fun launchNativeVoiceSearchOnUi(resolvedLang: String) {
        activity.runOnUiThread {
            try {
                nativeTts?.let { tts ->
                    try {
                        tts.stop()
                    } catch (_: Exception) {
                    }
                }
                destroyNativeSpeechRecognizer()

                if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                    val recognizer = SpeechRecognizer.createSpeechRecognizer(activity)
                    nativeSpeechRecognizer = recognizer
                    recognizer.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) {
                            voiceRecognizerActive = true
                            dispatchJsEvent(
                                "umed-voice-search-started",
                                "{\"engine\":\"native_in_app\",\"lang\":${JSONObject.quote(resolvedLang)}}"
                            )
                        }

                        override fun onBeginningOfSpeech() {
                            voiceRecognizerActive = true
                        }

                        override fun onRmsChanged(rmsdB: Float) = Unit
                        override fun onBufferReceived(buffer: ByteArray?) = Unit
                        override fun onEndOfSpeech() = Unit

                        override fun onError(error: Int) {
                            destroyNativeSpeechRecognizer()
                            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                                dispatchJsEvent(
                                    "umed-voice-search-error",
                                    "{\"code\":\"no_speech\",\"message\":${JSONObject.quote("لم يتم التقاط أي صوت. اضغط زر الميكروفون وتحدث بوضوح.")}}"
                                )
                                return
                            }
                            if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                                dispatchJsEvent(
                                    "umed-voice-search-error",
                                    "{\"code\":\"permission_denied\",\"message\":${JSONObject.quote("يرجى السماح بصلاحية الميكروفون من إعدادات التطبيق لاستخدام الإدخال الصوتي.")}}"
                                )
                                return
                            }
                            if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
                                dispatchJsEvent(
                                    "umed-voice-search-error",
                                    "{\"code\":\"network\",\"message\":${JSONObject.quote("تعذر التعرف على الصوت. تحقق من اتصال الإنترنت أو حزمة الصوت الأوفلاين على هاتفك.")}}"
                                )
                                return
                            }
                            launchVoiceIntentFallback(resolvedLang)
                        }

                        override fun onResults(results: Bundle?) {
                            destroyNativeSpeechRecognizer()
                            val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val first = matches?.firstOrNull()?.trim()
                            if (!first.isNullOrEmpty()) {
                                dispatchJsEvent(
                                    "umed-voice-search-result",
                                    "{\"text\":${JSONObject.quote(first)}}"
                                )
                                return
                            }
                            dispatchJsEvent(
                                "umed-voice-search-error",
                                "{\"code\":\"no_speech\",\"message\":${JSONObject.quote("لم يتم التقاط كلمة واضحة. حاول مرة أخرى.")}}"
                            )
                        }

                        override fun onPartialResults(partialResults: Bundle?) {
                            val partials = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            val first = partials?.firstOrNull()?.trim()
                            if (!first.isNullOrEmpty()) {
                                dispatchJsEvent(
                                    "umed-voice-search-partial",
                                    "{\"text\":${JSONObject.quote(first)}}"
                                )
                            }
                        }

                        override fun onEvent(eventType: Int, params: Bundle?) = Unit
                    })

                    val listenIntent = buildVoiceRecognizerIntent(resolvedLang)
                    voiceRecognizerActive = true
                    dispatchJsEvent(
                        "umed-voice-search-started",
                        "{\"engine\":\"native_in_app\",\"lang\":${JSONObject.quote(resolvedLang)}}"
                    )
                    recognizer.startListening(listenIntent)
                    return@runOnUiThread
                }
            } catch (_: Exception) {
                destroyNativeSpeechRecognizer()
            }
            launchVoiceIntentFallback(resolvedLang)
        }
    }

    fun shutdown() {
        try {
            destroyNativeSpeechRecognizer()
        } catch (_: Exception) {
        }
        try {
            nativeTts?.let { tts ->
                tts.stop()
                tts.shutdown()
            }
            nativeTts = null
            nativeTtsReady = false
        } catch (_: Exception) {
        }
    }
}
