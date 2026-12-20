package org.umed2.dictengine.ui

import android.app.Activity
import android.view.View
import android.view.ViewGroup
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import org.umed2.dictengine.engine.NativeOfflineDictionaryEngine
import org.umed2.dictengine.storage.NativeUmedtDatabase
import org.umed2.dictengine.ui.screens.NativeDictionaryQuickScreen
import org.umed2.dictengine.ui.screens.NativeDrugsDictionaryScreen
import org.umed2.dictengine.ui.screens.NativeKotlinHubScreen
import org.umed2.dictengine.ui.screens.NativeMindMapsLibraryScreen
import org.umed2.dictengine.ui.screens.NativeStudyQuizScreen
import org.umed2.dictengine.ui.screens.NativeTopicsHubScreen
import org.umed2.dictengine.ui.theme.UmedtTheme

class NativeComposeHost(
    private val activity: Activity,
    private val offlineEngineProvider: () -> NativeOfflineDictionaryEngine,
    private val databaseProvider: () -> NativeUmedtDatabase,
    private val onSpeak: (String) -> Unit,
    private val onCopy: (String) -> Unit
) {
    private val activeScreen = mutableStateOf(NativeComposeScreen.NONE)
    private var composeView: ComposeView? = null

    fun isOpen(): Boolean = activeScreen.value != NativeComposeScreen.NONE

    fun openScreen(route: String?): Boolean {
        val target = NativeComposeScreen.fromRoute(route)
        if (target == NativeComposeScreen.NONE) return false
        activity.runOnUiThread {
            ensureComposeViewAttached()
            activeScreen.value = target
            composeView?.visibility = View.VISIBLE
            composeView?.bringToFront()
        }
        return true
    }

    fun closeScreen() {
        activity.runOnUiThread {
            activeScreen.value = NativeComposeScreen.NONE
            composeView?.visibility = View.GONE
        }
    }

    fun handleBackPress(): Boolean {
        if (!isOpen()) return false
        closeScreen()
        return true
    }

    private fun ensureComposeViewAttached() {
        if (composeView != null) return
        val contentRoot = activity.findViewById<ViewGroup>(android.R.id.content) ?: return
        val view = ComposeView(activity).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            visibility = View.GONE
            isClickable = true
            isFocusable = true
            setContent {
                UmedtTheme {
                    when (activeScreen.value) {
                        NativeComposeScreen.DICTIONARY -> {
                            NativeDictionaryQuickScreen(
                                offlineEngine = offlineEngineProvider(),
                                onSpeak = onSpeak,
                                onCopy = onCopy,
                                onOpenHub = { activeScreen.value = NativeComposeScreen.HUB },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.DRUGS -> {
                            NativeDrugsDictionaryScreen(
                                nativeDatabase = databaseProvider(),
                                onSpeak = onSpeak,
                                onCopy = onCopy,
                                onOpenHub = { activeScreen.value = NativeComposeScreen.HUB },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.TOPICS -> {
                            NativeTopicsHubScreen(
                                nativeDatabase = databaseProvider(),
                                onSpeak = onSpeak,
                                onCopy = onCopy,
                                onOpenHub = { activeScreen.value = NativeComposeScreen.HUB },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.STUDY -> {
                            NativeStudyQuizScreen(
                                nativeDatabase = databaseProvider(),
                                onSpeak = onSpeak,
                                onOpenHub = { activeScreen.value = NativeComposeScreen.HUB },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.LIBRARY -> {
                            NativeMindMapsLibraryScreen(
                                nativeDatabase = databaseProvider(),
                                onSpeak = onSpeak,
                                onCopy = onCopy,
                                onOpenHub = { activeScreen.value = NativeComposeScreen.HUB },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.HUB -> {
                            NativeKotlinHubScreen(
                                packageName = activity.packageName,
                                offlineEngine = offlineEngineProvider(),
                                nativeDatabase = databaseProvider(),
                                onOpenDictionary = { activeScreen.value = NativeComposeScreen.DICTIONARY },
                                onOpenDrugs = { activeScreen.value = NativeComposeScreen.DRUGS },
                                onOpenTopics = { activeScreen.value = NativeComposeScreen.TOPICS },
                                onOpenStudy = { activeScreen.value = NativeComposeScreen.STUDY },
                                onOpenLibrary = { activeScreen.value = NativeComposeScreen.LIBRARY },
                                onClose = { closeScreen() }
                            )
                        }
                        NativeComposeScreen.NONE -> Unit
                    }
                }
            }
        }
        contentRoot.addView(view)
        composeView = view
    }
}
