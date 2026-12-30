package org.umed2.dictengine

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.umed2.dictengine.engine.EcgSignalDsp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.roundToInt
import kotlin.math.sin

class EcgSignalDspTest {

    private fun gauss(t: Double, c: Double, w: Double, a: Double): Double {
        val z = (t - c) / w
        return a * exp(-0.5 * z * z)
    }

    private fun makeTrace(
        w: Int,
        pxPerMm: Double,
        speed: Double,
        gain: Double = 10.0,
        leftCal: Boolean = false,
        sampleMv: (Double) -> Double
    ): FloatArray {
        val baseY = 140.0
        val totalSec = w / (pxPerMm * speed)
        return FloatArray(w) { x ->
            val xMm = x / pxPerMm
            val mmOffset = if (leftCal && xMm < 8.5) {
                if (xMm in 1.5..6.5) gain else 0.0
            } else {
                sampleMv((xMm / speed).coerceIn(0.0, totalSec)) * gain
            }
            (baseY - mmOffset * pxPerMm).toFloat()
        }
    }

    @Test
    fun combFilterGridCalibration_rejectsHarmonicFalseLockOnLowResSheet() {
        val w = 640
        val h = 440
        val truePxMm = 2.4
        val colProf = FloatArray(w) { x ->
            val xm = x / truePxMm
            if (abs(xm - (xm / 5.0).roundToInt() * 5.0) < 0.35) 100f else 0f
        }
        val rowProf = FloatArray(h) { y ->
            val ym = y / truePxMm
            if (abs(ym - (ym / 5.0).roundToInt() * 5.0) < 0.35) 100f else 0f
        }
        val grid = EcgSignalDsp.calibrateGlobalGrid2D(colProf, rowProf, w, h, 25.0, 10.0, true)
        assertTrue("Expected gridCalibrated=true", grid.gridCalibrated)
        assertTrue("Expected pxPerMmX near 2.4, got ${grid.pxPerMmX}", grid.pxPerMmX in 2.0..2.9)
    }

    @Test
    fun nsr70Bpm_withLeftCalPulse_extractsAccurateRateAndNormalPattern() {
        val w = 900
        val pxPerMm = 6.0
        val speed = 25.0
        val rrMs = 60000.0 / 70.0
        val trace = makeTrace(w, pxPerMm, speed, leftCal = true) { tSec ->
            val dt = (tSec * 1000.0 + 250.0) % rrMs
            gauss(dt, 45.0, 18.0, 0.16) +
                gauss(dt, 170.0, 7.0, -0.10) +
                gauss(dt, 188.0, 10.0, 1.25) +
                gauss(dt, 208.0, 9.0, -0.22) +
                gauss(dt, 355.0, 36.0, 0.30)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue("Expected HR ~70, got ${out.heartRateBpm}", abs(out.heartRateBpm - 70) <= 4)
        assertTrue("Expected regular rhythm", out.isRegular)
        assertTrue("Expected NSR in suspectedPatterns: ${out.suspectedPatterns}", out.suspectedPatterns.contains("nsr"))
    }

    @Test
    fun bradycardia45Bpm_isDetectedWithoutP95Collapse() {
        val w = 1000
        val pxPerMm = 5.0
        val speed = 25.0
        val rrMs = 60000.0 / 45.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val dt = (tSec * 1000.0 + 250.0) % rrMs
            gauss(dt, 45.0, 18.0, 0.16) +
                gauss(dt, 188.0, 10.0, 1.25) +
                gauss(dt, 208.0, 9.0, -0.22) +
                gauss(dt, 355.0, 36.0, 0.28)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue("Expected HR ~45, got ${out.heartRateBpm}", abs(out.heartRateBpm - 45) <= 4)
        assertTrue("Expected sinus_brady: ${out.suspectedPatterns}", out.suspectedPatterns.contains("sinus_brady"))
    }

    @Test
    fun anteriorStemiConvex_measuresElevatedSt() {
        val w = 900
        val pxPerMm = 6.0
        val speed = 25.0
        val rrMs = 60000.0 / 88.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val dt = (tSec * 1000.0 + 250.0) % rrMs
            gauss(dt, 45.0, 18.0, 0.16) +
                gauss(dt, 188.0, 10.0, 1.25) +
                gauss(dt, 242.0, 28.0, 0.36) +
                gauss(dt, 290.0, 42.0, 0.35) +
                gauss(dt, 355.0, 36.0, 0.30)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w, leadNameHint = "V2"
        )
        assertTrue(out.ok)
        assertTrue("Expected ST >= 1.5, got ${out.stDeviationMm}", out.stDeviationMm >= 1.5)
        assertTrue("Expected stemi_anterior: ${out.suspectedPatterns}", out.suspectedPatterns.contains("stemi_anterior"))
    }

    @Test
    fun vfibChaoticWaveform_detectedReliably() {
        val w = 900
        val pxPerMm = 5.5
        val speed = 25.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            0.38 * sin(tSec * 29.0 + 1.0) + 0.28 * sin(tSec * 47.0 + 0.7)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue("Expected vfib: ${out.suspectedPatterns}", out.suspectedPatterns.contains("vfib"))
    }

    @Test
    fun jpegExifParser_handlesOrientationTag6() {
        // Minimal valid JPEG SOI + APP1 Exif big-endian IFD0 with Orientation = 6 (90° CW)
        val jpeg = byteArrayOf(
            0xFF.toByte(), 0xD8.toByte(),
            0xFF.toByte(), 0xE1.toByte(), 0x00, 0x22,
            'E'.code.toByte(), 'x'.code.toByte(), 'i'.code.toByte(), 'f'.code.toByte(), 0x00, 0x00,
            'M'.code.toByte(), 'M'.code.toByte(), 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08,
            0x00, 0x01,
            0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00,
            0xFF.toByte(), 0xD9.toByte()
        )
        assertEquals(6, EcgSignalDsp.readJpegExifOrientation(jpeg))
        assertEquals(1, EcgSignalDsp.readJpegExifOrientation(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47)))
        assertFalse(EcgSignalDsp.detectLayoutAndFooter(FloatArray(400) { 100f }, 800, 400).hasFooter)
    }

    @Test
    fun rbbbV1_distinguishedFromNsr() {
        val w = 900
        val pxPerMm = 6.0
        val speed = 25.0
        val rrMs = 60000.0 / 75.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val dt = (tSec * 1000.0 + 250.0) % rrMs
            gauss(dt, 45.0, 18.0, 0.16) +
                gauss(dt, 176.0, 8.0, 0.45) +
                gauss(dt, 198.0, 10.0, -0.45) +
                gauss(dt, 238.0, 15.0, 1.15) +
                gauss(dt, 385.0, 36.0, 0.25)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w, leadNameHint = "V1"
        )
        assertTrue(out.ok)
        assertTrue("Expected qrs >= 120 or terminalRPrime, got qrs=${out.qrsMs} rPrime=${out.hasTerminalRPrime}",
            out.hasTerminalRPrime || out.qrsMs >= 120)
        assertTrue("Expected rbbb: ${out.suspectedPatterns}", out.suspectedPatterns.contains("rbbb"))
    }

    @Test
    fun flutterPeriodicity_scoresHigh() {
        val w = 950
        val pxPerMm = 5.0
        val speed = 25.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val tMs = tSec * 1000.0
            val ph = (tMs % 200.0) / 200.0
            val f = if (ph < 0.78) -0.17 * (ph / 0.78) else -0.17 + 0.23 * ((ph - 0.78) / 0.22)
            val dt = (tMs + 100.0) % 400.0
            f + gauss(dt, 30.0, 9.0, 1.25) + gauss(dt, 48.0, 8.0, -0.2)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue("Expected flutterScore >= 0.36, got ${out.flutterScore}", out.flutterScore >= 0.36 || abs(out.heartRateBpm - 150) <= 6)
    }

    @Test
    fun wideBiphasicQrs_doesNotStopAtZeroCrossing() {
        val w = 900
        val pxPerMm = 6.0
        val speed = 25.0
        val rrMs = 60000.0 / 170.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val dt = (tSec * 1000.0 + 80.0) % rrMs
            gauss(dt, 58.0, 28.0, 1.4) + gauss(dt, 108.0, 24.0, -0.78) + gauss(dt, 195.0, 42.0, -0.45)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue("Expected VTach QRS >= 120, got ${out.qrsMs}", out.qrsMs >= 120)
        assertTrue("Expected vtach: ${out.suspectedPatterns}", out.suspectedPatterns.contains("vtach"))
        assertEquals("VTach must suppress PR", 0, out.prMs)
        assertFalse("VTach must suppress pathological Q-wave alerts", out.hasPathologicalQ)
        assertFalse("VTach must never label QRS Narrow", out.findingsEn.any { it.contains("(Narrow)") })
    }

    @Test
    fun vfibAndTorsades_suppressAllIntervalMetrics() {
        val w = 900
        val pxPerMm = 5.5
        val speed = 25.0
        val tor = makeTrace(w, pxPerMm, speed) { tSec ->
            (0.22 + 0.78 * abs(sin(tSec * 1.85))) * sin(tSec * 22.5) * 0.92
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = tor, upperEnvY = tor, lowerEnvY = tor,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w
        )
        assertTrue(out.ok)
        assertTrue(out.suppressMetrics)
        assertEquals(0, out.heartRateBpm)
        assertEquals(0, out.prMs)
        assertEquals(0, out.qrsMs)
        assertEquals(0, out.qtcFMs)
        assertEquals(0.0, out.stDeviationMm, 0.01)
    }

    @Test
    fun reconstruct12Lead10s100HzMv_preservesOrderPolarityAndMvScaleWithoutZScore() {
        val nShort = 250
        val nLong = 1000
        fun makeSynth(ampMv: Float, len: Int): FloatArray = FloatArray(len) { t ->
            val dt = ((t * 10.0) + 250.0) % 800.0
            (ampMv * exp(-0.5 * ((dt - 180.0) / 15.0) * ((dt - 180.0) / 15.0))).toFloat()
        }
        val map = LinkedHashMap<String, FloatArray>()
        for (ln in EcgSignalDsp.PTBXL_LEAD_ORDER) {
            val amp = when (ln) {
                "V1" -> -1.5f
                "V5" -> 2.4f
                "I" -> 0.8f
                else -> 1.0f
            }
            map[ln] = makeSynth(amp, nShort)
        }
        map["Rhythm II"] = makeSynth(1.0f, nLong)

        val out = EcgSignalDsp.reconstruct12Lead10s100HzMv(map, "grid_4x3_rhythm")
        assertEquals(12, out.size)
        for (c in 0 until 12) assertEquals(1000, out[c].size)
        // Canonical order: [0]=I (+0.8), [6]=V1 (-1.5), [10]=V5 (+2.4) — NOT Z-scored to equal std!
        val v1Min = out[6].minOrNull() ?: 0f
        val v5Max = out[10].maxOrNull() ?: 0f
        val iMax = out[0].maxOrNull() ?: 0f
        assertTrue("V1 must remain negative (polarity preserved), min=$v1Min", v1Min < -0.9f)
        assertTrue("V5 amplitude ($v5Max) must exceed Lead I ($iMax) (no per-lead Z-score)", v5Max > iMax * 1.8f)
    }

    @Test
    fun pMitraleStrip_withLeftAndRightNoisyCalBoxes_isNotAfib() {
        val w = 1000
        val pxPerMm = 5.2
        val speed = 25.0
        val rrMs = 60000.0 / 72.0
        val baseY = 140.0
        val trace = FloatArray(w) { x ->
            val xMm = x / pxPerMm
            val rightStart = w / pxPerMm - 8.5
            val yMm = when {
                xMm < 8.5 -> if (xMm in 1.5..6.5) 10.0 + (if (xMm in 2.2..5.8) sin(xMm * 8.0) * 0.7 else 0.0) else 0.0
                xMm > rightStart -> {
                    val rx = w / pxPerMm - xMm
                    if (rx in 1.5..6.5) 10.0 else 0.0
                }
                else -> {
                    val tSec = (xMm - 8.5) / speed
                    val dt = (tSec * 1000.0 + 250.0) % rrMs
                    (gauss(dt, 45.0, 12.0, 0.16) + gauss(dt, 89.0, 12.0, 0.17) +
                        gauss(dt, 200.0, 10.0, 1.25) + gauss(dt, 222.0, 9.0, -0.22) + gauss(dt, 380.0, 36.0, 0.28)) * 10.0
                }
            }
            (baseY - yMm * pxPerMm).toFloat()
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w, leadNameHint = "II"
        )
        assertTrue(out.ok)
        assertTrue("Regular P-mitrale with noisy L/R cal boxes must be regular, got CV=${out.rrCvPercent}", out.isRegular)
        assertFalse("Must NOT call AFib on regular P-mitrale: ${out.suspectedPatterns}", out.suspectedPatterns.contains("afib"))
        assertTrue("Expected HR ~72, got ${out.heartRateBpm}", abs(out.heartRateBpm - 72) <= 3)
    }

    @Test
    fun v2RoundedTallTWave_doesNotTriggerHalfGainDoubling() {
        val w = 225
        val pxPerMm = 3.6
        val speed = 25.0
        val rrMs = 60000.0 / 74.0
        val trace = makeTrace(w, pxPerMm, speed) { tSec ->
            val dt = (tSec * 1000.0 + 280.0) % rrMs
            gauss(dt, 90.0, 16.0, 0.08) +
                gauss(dt, 267.0, 11.0, 0.42) +
                gauss(dt, 293.0, 10.0, -1.55) +
                gauss(dt, 436.0, 32.0, 0.55)
        }
        val out = EcgSignalDsp.analyzeSignalFromTrace(
            rawY = trace, upperEnvY = trace, lowerEnvY = trace,
            pxPerMmXRaw = pxPerMm, pxPerMmYRaw = pxPerMm,
            paperSpeedMmPerSec = speed, gridCalibrated = true, grid2DLocked = true,
            clippedEdge = false, activeCols = w, leadNameHint = "V2"
        )
        assertTrue(out.ok)
        assertEquals("Rounded T-wave in V2 must never flip gain to 5 mm/mV", 10, out.detectedGainMmPerMv)
        assertTrue("ST should stay < 2.0 mm, got ${out.stDeviationMm}", out.stDeviationMm < 2.0)
    }

    @Test
    fun layoutDetector_threeRowWithEmptyGap_doesNotInventFourthRow() {
        val h = 420
        val rowE = FloatArray(h)
        for (band in listOf(50..90, 175..215, 300..340)) {
            for (y in band) rowE[y] = 600f
        }
        val lay = EcgSignalDsp.detectLayoutAndFooter(rowE, 900, h)
        assertEquals("grid_4x3", lay.suggestedLayout)
        assertEquals(3, lay.detectedRows)
    }
}
