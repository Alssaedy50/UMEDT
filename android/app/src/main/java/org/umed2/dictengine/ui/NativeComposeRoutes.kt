package org.umed2.dictengine.ui

import java.util.Locale

enum class NativeComposeScreen(val routeKey: String) {
    NONE("none"),
    DICTIONARY("dictionary"),
    DRUGS("drugs"),
    TOPICS("topics"),
    STUDY("study"),
    LIBRARY("library"),
    HUB("hub");

    companion object {
        fun fromRoute(route: String?): NativeComposeScreen {
            val normalized = (route ?: "").trim().lowercase(Locale.ROOT)
            return when (normalized) {
                "dictionary", "dict", "search", "morphology" -> DICTIONARY
                "drugs", "drug", "pharmacology", "medications" -> DRUGS
                "topics", "topic", "articles", "blocks", "subjects" -> TOPICS
                "study", "quiz", "flashcards", "exam" -> STUDY
                "library", "mindmaps", "mindmap", "sync", "backup", "telegram" -> LIBRARY
                "hub", "settings", "kotlin", "runtime", "status" -> HUB
                else -> NONE
            }
        }
    }
}

class NativeComposeRouterState(initial: NativeComposeScreen = NativeComposeScreen.NONE) {
    var currentScreen: NativeComposeScreen = initial
        private set

    fun open(route: String?): Boolean {
        val target = NativeComposeScreen.fromRoute(route)
        if (target == NativeComposeScreen.NONE) return false
        currentScreen = target
        return true
    }

    fun close(): Boolean {
        if (currentScreen == NativeComposeScreen.NONE) return false
        currentScreen = NativeComposeScreen.NONE
        return true
    }

    fun isOpen(): Boolean = currentScreen != NativeComposeScreen.NONE
}
