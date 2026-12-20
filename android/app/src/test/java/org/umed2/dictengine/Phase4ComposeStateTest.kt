package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.ui.NativeComposeRouterState
import org.umed2.dictengine.ui.NativeComposeScreen

class Phase4ComposeStateTest {

    @Test
    fun composeRouteResolution_mapsKnownAliases() {
        assertEquals(NativeComposeScreen.DICTIONARY, NativeComposeScreen.fromRoute("dictionary"))
        assertEquals(NativeComposeScreen.DICTIONARY, NativeComposeScreen.fromRoute("morphology"))
        assertEquals(NativeComposeScreen.HUB, NativeComposeScreen.fromRoute("hub"))
        assertEquals(NativeComposeScreen.HUB, NativeComposeScreen.fromRoute("settings"))
        assertEquals(NativeComposeScreen.NONE, NativeComposeScreen.fromRoute("unknown-route"))
        assertEquals(NativeComposeScreen.NONE, NativeComposeScreen.fromRoute(null))
    }

    @Test
    fun composeRouterState_handlesOpenSwitchAndCloseCleanly() {
        val router = NativeComposeRouterState()
        assertFalse(router.isOpen())
        assertFalse(router.close())

        assertTrue(router.open("dictionary"))
        assertTrue(router.isOpen())
        assertEquals(NativeComposeScreen.DICTIONARY, router.currentScreen)

        assertTrue(router.open("hub"))
        assertEquals(NativeComposeScreen.HUB, router.currentScreen)

        assertFalse(router.open("invalid"))
        assertEquals(NativeComposeScreen.HUB, router.currentScreen)

        assertTrue(router.close())
        assertFalse(router.isOpen())
        assertEquals(NativeComposeScreen.NONE, router.currentScreen)
    }
}
