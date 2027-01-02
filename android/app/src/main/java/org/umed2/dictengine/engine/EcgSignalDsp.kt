package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.cbrt
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * Pure Kotlin JVM Classical Biomedical ECG DSP Core (Zero Android / OpenCV dependencies).
 * Mirrors `src/services/ecgDspCore.ts` 1-for-1 for exact cross-platform parity & JUnit testability.
 */
object EcgSignalDsp {

    data class GridCalibration(
        val gridCalibrated: Boolean,
        val grid2DLocked: Boolean,
        val pxPerMmX: Double,
        val pxPerMmY: Double,
        val corrX: Double,
        val corrY: Double
    )

    data class LayoutDetection(
        val suggestedLayout: String,
        val detectedRows: Int,
        val cropTopRatio: Double,
        val cropBottomRatio: Double,
        val hasFooter: Boolean
    )

    data class ViterbiTrace(
        val rawY: FloatArray,
        val upperEnvY: FloatArray,
        val lowerEnvY: FloatArray,
        val traceState: IntArray,
        val clippedEdge: Boolean,
        val activeCols: Int,
        val baseState: Float
    )

    data class DifferentialItem(
        val id: String,
        val score: Int,
        val tier: String,
        val label: String? = null,
        val subtitle: String? = null
    )

    data class SignalOutput(
        val ok: Boolean,
        val error: String? = null,
        val widthMm: Double,
        val durationSec: Double,
        val paperSpeedMmPerSec: Double,
        val gridCalibrated: Boolean,
        val grid2DLocked: Boolean,
        val clippedEdge: Boolean,
        val pxPerMm: Double,
        val pxPerMmY: Double,
        val detectedGainMmPerMv: Int,
        val heartRateBpm: Int,
        val isRegular: Boolean,
        val rrCvPercent: Double,
        val pWaveRatio: Double,
        val pAmpMm: Double,
        val prMs: Int,
        val prVarMs: Double,
        val qrsMs: Int,
        val qrsNetMm: Double,
        val qrsMaxPosMm: Double = 0.0,
        val qrsMinNegMm: Double = 0.0,
        val hasTerminalRPrime: Boolean,
        val qtMs: Int,
        val qtcMs: Int,
        val qtcFMs: Int,
        val tToRRatio: Double,
        val tAmpMm: Double = 0.0,
        val stDeviationMm: Double,
        val stShape: String,
        val flutterScore: Double,
        val pvcCount: Int,
        val pacCount: Int,
        val pacerSpikeCount: Int = 0,
        val hasPacerSpikes: Boolean = false,
        val hasDeltaWave: Boolean = false,
        val hasPathologicalQ: Boolean = false,
        val suppressMetrics: Boolean = false,
        val signal100HzMv: FloatArray = FloatArray(0),
        val rPeaksCount: Int,
        val rPeaksCol: IntArray,
        val rPeaksMm: DoubleArray,
        val samplesMmY: DoubleArray,
        val smoothTraceY: FloatArray,
        val findingsAr: List<String>,
        val findingsEn: List<String>,
        val suspectedPatterns: List<String>,
        val differentialScores: List<DifferentialItem>,
        val signalQualityPercent: Int
    )

    fun round1(v: Double): Double = (v * 10.0).roundToInt() / 10.0
    fun round2(v: Double): Double = (v * 100.0).roundToInt() / 100.0
    fun round4(v: Double): Double = (v * 10000.0).roundToInt() / 10000.0

    private fun medianOf(values: List<Double>): Double {
        if (values.isEmpty()) return 0.0
        val sorted = values.sorted()
        val mid = sorted.size / 2
        return if (sorted.size % 2 == 1) sorted[mid] else (sorted[mid - 1] + sorted[mid]) * 0.5
    }

    /**
     * Zero-dependency JPEG EXIF Orientation parser (APP1 TIFF IFD0 tag 0x0112 -> 1..8).
     */
    fun readJpegExifOrientation(bytes: ByteArray): Int {
        if (bytes.size < 16 || (bytes[0].toInt() and 0xFF) != 0xFF || (bytes[1].toInt() and 0xFF) != 0xD8) {
            return 1
        }
        var offset = 2
        while (offset + 4 < bytes.size) {
            if ((bytes[offset].toInt() and 0xFF) != 0xFF) return 1
            val marker = bytes[offset + 1].toInt() and 0xFF
            if (marker == 0xDA || marker == 0xD9) break
            val segLen = ((bytes[offset + 2].toInt() and 0xFF) shl 8) or (bytes[offset + 3].toInt() and 0xFF)
            if (segLen < 2 || offset + 2 + segLen > bytes.size) break
            if (marker == 0xE1 && segLen >= 16) {
                val hdrOff = offset + 4
                val isExif = bytes[hdrOff] == 'E'.code.toByte() &&
                    bytes[hdrOff + 1] == 'x'.code.toByte() &&
                    bytes[hdrOff + 2] == 'i'.code.toByte() &&
                    bytes[hdrOff + 3] == 'f'.code.toByte() &&
                    bytes[hdrOff + 4].toInt() == 0 && bytes[hdrOff + 5].toInt() == 0
                if (isExif) {
                    val tiff = hdrOff + 6
                    if (tiff + 8 > bytes.size) return 1
                    val little = bytes[tiff] == 'I'.code.toByte() && bytes[tiff + 1] == 'I'.code.toByte()
                    fun u16(p: Int): Int = if (little) {
                        (bytes[p].toInt() and 0xFF) or ((bytes[p + 1].toInt() and 0xFF) shl 8)
                    } else {
                        ((bytes[p].toInt() and 0xFF) shl 8) or (bytes[p + 1].toInt() and 0xFF)
                    }
                    fun u32(p: Int): Int = if (little) {
                        (bytes[p].toInt() and 0xFF) or
                            ((bytes[p + 1].toInt() and 0xFF) shl 8) or
                            ((bytes[p + 2].toInt() and 0xFF) shl 16) or
                            ((bytes[p + 3].toInt() and 0xFF) shl 24)
                    } else {
                        ((bytes[p].toInt() and 0xFF) shl 24) or
                            ((bytes[p + 1].toInt() and 0xFF) shl 16) or
                            ((bytes[p + 2].toInt() and 0xFF) shl 8) or
                            (bytes[p + 3].toInt() and 0xFF)
                    }
                    val ifdOff = u32(tiff + 4)
                    val dirStart = tiff + ifdOff
                    if (dirStart + 2 > bytes.size || ifdOff < 8) return 1
                    val entryCount = u16(dirStart).coerceAtMost(64)
                    for (i in 0 until entryCount) {
                        val eOff = dirStart + 2 + i * 12
                        if (eOff + 12 > bytes.size) break
                        if (u16(eOff) == 0x0112) {
                            val orient = u16(eOff + 8)
                            return if (orient in 1..8) orient else 1
                        }
                    }
                }
            }
            offset += 2 + segLen
        }
        return 1
    }

    /**
     * Physical-prior 1D Comb-Filter Autocorrelation Grid Pitch Detector.
     */
    fun detectGridPitchCombFilter(
        profile: FloatArray,
        minLag: Int,
        maxLag: Int,
        expectedLagPx: Double = -1.0,
        minCorr: Double = 0.24
    ): Pair<Double, Double> {
        val n = profile.size
        val lo = max(5, minLag)
        val hi = min(n / 3, maxLag)
        if (n < 60 || hi <= lo) return Pair(-1.0, 0.0)

        // 3-tap smoothing eliminates half-integer pixel grid beating (e.g. 5.5 px/mm -> 27.5 px)
        val smoothed = DoubleArray(n) { i ->
            val a = if (i > 0) profile[i - 1].toDouble() else profile[i].toDouble()
            val b = profile[i].toDouble()
            val c = if (i < n - 1) profile[i + 1].toDouble() else profile[i].toDouble()
            0.25 * a + 0.5 * b + 0.25 * c
        }

        val detrendRadius = max(8, min(n / 6, (hi * 1.2).roundToInt()))
        val prefix = DoubleArray(n + 1)
        for (i in 0 until n) prefix[i + 1] = prefix[i] + smoothed[i]

        val centered = DoubleArray(n)
        var meanAbs = 0.0
        for (i in 0 until n) {
            val a = max(0, i - detrendRadius)
            val b = min(n - 1, i + detrendRadius)
            val localMean = (prefix[b + 1] - prefix[a]) / (b - a + 1)
            val c = smoothed[i] - localMean
            centered[i] = c
            meanAbs += abs(c)
        }
        if (meanAbs / n < 0.08) return Pair(-1.0, 0.0)

        var zeroLag = 0.0
        for (v in centered) zeroLag += v * v
        if (zeroLag <= 1e-3) return Pair(-1.0, 0.0)

        val acfLen = min(n - 1, max(hi + 4, min((n * 0.65).toInt(), hi * 3 + 4)))
        val acf = DoubleArray(acfLen + 1)
        for (lag in 1..acfLen) {
            val limit = n - lag
            var sum = 0.0
            for (i in 0 until limit) sum += centered[i] * centered[i + lag]
            acf[lag] = sum / (zeroLag * (limit.toDouble() / n.toDouble()))
        }

        var bestLag = -1
        var bestRawCorr = -1.0
        var bestScore = -1.0

        for (lag in lo..hi) {
            val c1 = acf[lag]
            if (c1 < minCorr * 0.55) continue

            var wSum = 0.55
            var comb = 0.55 * c1
            if (lag * 2 <= acfLen) {
                comb += 0.30 * max(-0.2, acf[lag * 2])
                wSum += 0.30
            }
            if (lag * 3 <= acfLen) {
                comb += 0.15 * max(-0.2, acf[lag * 3])
                wSum += 0.15
            }
            comb /= wSum

            val fineLag = (lag / 5.0).roundToInt()
            var fineBonus = 0.0
            if (fineLag in 2 until lo && fineLag <= acfLen) {
                val fBest = max(
                    acf[fineLag],
                    max(
                        if (fineLag > 2) acf[fineLag - 1] else 0.0,
                        if (fineLag + 1 <= acfLen) acf[fineLag + 1] else 0.0
                    )
                )
                if (fBest > 0.12) fineBonus = min(0.18, fBest * 0.25)
            }

            var priorMult = 1.0
            if (expectedLagPx > 5.0) {
                val ratio = lag.toDouble() / expectedLagPx
                if (ratio < 0.38 || ratio > 2.45) priorMult = 0.45
                else if (ratio < 0.55 || ratio > 1.85) priorMult = 0.80
            }

            val total = (comb + fineBonus) * priorMult
            if (total > bestScore && c1 >= minCorr) {
                bestScore = total
                bestRawCorr = c1
                bestLag = lag
            }
        }

        if (bestLag <= 0) return Pair(-1.0, max(0.0, bestRawCorr))

        // 5:1 Small-to-Large Box Promotion: if bestLag locked onto 1 mm fine lines while 5*bestLag is the bold 5 mm large box, promote it!
        if (bestLag * 5 <= hi && bestLag * 5 <= acfLen) {
            var superLag = bestLag * 5
            var superAcf = -1.0
            for (cand in max(lo, bestLag * 5 - 3)..min(hi, bestLag * 5 + 3)) {
                if (cand <= acfLen && acf[cand] > superAcf) {
                    superAcf = acf[cand]
                    superLag = cand
                }
            }
            if (superAcf >= max(minCorr, bestRawCorr * 0.80)) {
                bestLag = superLag
                bestRawCorr = superAcf
            }
        }

        // Verify whether bestLag has a genuine 1 mm sub-grid at bestLag/5
        val fineCheck = (bestLag / 5.0).roundToInt()
        val hasFiveToOneSubgrid = fineCheck in 2..acfLen && max(
            acf[fineCheck],
            max(if (fineCheck > 2) acf[fineCheck - 1] else 0.0, if (fineCheck + 1 <= acfLen) acf[fineCheck + 1] else 0.0)
        ) >= 0.18

        // Harmonic aliasing guard: snap to fundamental lag/4, lag/3, lag/2 if strong
        for (div in intArrayOf(4, 3, 2)) {
            val sub = (bestLag.toDouble() / div.toDouble()).roundToInt()
            if (sub >= lo) {
                var subBestLag = sub
                var subBestAcf = -1.0
                for (cand in max(lo, sub - 2)..min(hi, sub + 2)) {
                    if (acf[cand] > subBestAcf) {
                        subBestAcf = acf[cand]
                        subBestLag = cand
                    }
                }
                val subFine = (subBestLag / 5.0).roundToInt()
                val subHasFine = subFine in 2..acfLen && acf[subFine] >= 0.18
                val reqRatio = if (hasFiveToOneSubgrid && !subHasFine) 0.92 else 0.58
                if (subBestAcf >= max(minCorr, bestRawCorr * reqRatio)) {
                    bestLag = subBestLag
                    bestRawCorr = subBestAcf
                    break
                }
            }
        }

        // Parabolic sub-pixel interpolation
        var refinedLag = bestLag.toDouble()
        if (bestLag in (lo + 1) until hi) {
            val yL = acf[bestLag - 1]
            val yC = acf[bestLag]
            val yR = acf[bestLag + 1]
            val denom = yL - 2.0 * yC + yR
            if (abs(denom) > 1e-6) {
                refinedLag = bestLag + ((0.5 * (yL - yR)) / denom).coerceIn(-0.45, 0.45)
            }
        }

        return Pair(refinedLag / 5.0, bestRawCorr.coerceIn(0.0, 1.0))
    }

    fun calibrateGlobalGrid2D(
        colProfile: FloatArray,
        rowProfile: FloatArray,
        w: Int,
        h: Int,
        paperSpeedMmPerSec: Double,
        expectedDurationSec: Double,
        is12LeadGrid: Boolean
    ): GridCalibration {
        val safeSpeed = paperSpeedMmPerSec.coerceIn(10.0, 50.0)
        val safeDur = expectedDurationSec.coerceIn(1.5, 16.0)
        val speedFactor = safeSpeed / 25.0
        val estWidthMm = safeSpeed * safeDur
        val estPxPerMm = w.toDouble() / estWidthMm
        val expectedLagPx = estPxPerMm * 5.0

        val minWidthMm = if (is12LeadGrid) 160.0 else 50.0
        val maxWidthMm = if (is12LeadGrid) 340.0 * max(1.0, speedFactor * 1.1) else max(285.0, estWidthMm * 1.25)

        val minLagX = max(6, floor((w / maxWidthMm) * 5.0).toInt())
        val maxLagX = min(w / if (is12LeadGrid) 10 else 6, ceil((w / minWidthMm) * 5.0).toInt())
        val minLagY = max(6, floor(min(minLagX.toDouble(), h / 45.0)).toInt())
        val maxLagY = min(h / 3, ceil(max(maxLagX * 1.35, h / 5.0)).toInt())

        val (resX, corrX) = detectGridPitchCombFilter(colProfile, minLagX, maxLagX, if (is12LeadGrid) expectedLagPx else -1.0, 0.24)
        val (resY, corrY) = detectGridPitchCombFilter(rowProfile, minLagY, maxLagY, if (resX > 0) resX * 5.0 else if (is12LeadGrid) expectedLagPx else -1.0, 0.20)

        var gridCalibrated = false
        var grid2DLocked = false
        var pxPerMmX = estPxPerMm
        var pxPerMmY = estPxPerMm

        // 2x harmonic rejection guard for 12-lead sheets: true pitch stays within 0.62x..1.48x of 250mm estimate
        val minValid = max(1.2, if (is12LeadGrid) estPxPerMm * 0.62 else w.toDouble() / maxWidthMm)
        val maxValid = min(48.0, if (is12LeadGrid) estPxPerMm * 1.48 else w.toDouble() / minWidthMm)

        if (resX in minValid..maxValid) {
            pxPerMmX = resX
            pxPerMmY = resX
            gridCalibrated = true
            if (resY in (minValid * 0.8)..(maxValid * 1.25)) {
                val ratio = resY / resX
                if (ratio in 0.80..1.25) {
                    pxPerMmY = resY
                    grid2DLocked = true
                }
            }
        } else if (resY in minValid..maxValid && corrY >= 0.34) {
            pxPerMmX = resY
            pxPerMmY = resY
            gridCalibrated = true
        }

        return GridCalibration(gridCalibrated, grid2DLocked, pxPerMmX, pxPerMmY, corrX, corrY)
    }

    fun detectLayoutAndFooter(rowEnergy: FloatArray, w: Int, h: Int): LayoutDetection {
        if (h < 60 || w < 80) {
            return LayoutDetection("single", 1, 0.04, 0.96, false)
        }
        val smoothWin = max(2, h / 70)
        val smooth = FloatArray(h)
        var maxE = 0f
        for (y in 0 until h) {
            var sum = 0f
            var cnt = 0
            val a = max(0, y - smoothWin)
            val b = min(h - 1, y + smoothWin)
            for (yy in a..b) {
                sum += rowEnergy[yy]
                cnt++
            }
            val v = sum / max(1, cnt)
            smooth[y] = v
            if (v > maxE) maxE = v
        }
        if (maxE <= 1f) return LayoutDetection("grid_4x3_rhythm", 4, 0.04, 0.94, false)

        var footerStart = h
        var hasFooter = false
        val footSearchStart = (h * 0.82).toInt()
        var gapStart = -1
        for (y in footSearchStart until (h - 4)) {
            if (smooth[y] < maxE * 0.10f) {
                if (gapStart < 0) gapStart = y
            } else if (gapStart >= 0 && y - gapStart >= max(4, (h * 0.02).toInt())) {
                val rem = h - y
                if (rem <= h * 0.12) {
                    var bandsAbove = 0
                    var inB = false
                    var bs = 0
                    for (yy in (h * 0.02).toInt() until gapStart) {
                        if (smooth[yy] >= maxE * 0.18f) {
                            if (!inB) { inB = true; bs = yy }
                        } else if (inB) {
                            if (yy - bs >= max(6, (h * 0.04).toInt())) bandsAbove++
                            inB = false
                        }
                    }
                    if (inB && gapStart - bs >= max(6, (h * 0.04).toInt())) bandsAbove++
                    if (bandsAbove >= 4 || rem <= h * 0.08) {
                        footerStart = gapStart
                        hasFooter = true
                    }
                }
                break
            } else {
                gapStart = -1
            }
        }

        val usableH = footerStart
        val thresh = maxE * 0.18f
        val bands = mutableListOf<Triple<Int, Int, Double>>()
        var inBand = false
        var bStart = 0
        var bEnergy = 0.0
        var totalBandEnergy = 0.0
        for (y in (h * 0.02).toInt() until usableH) {
            if (smooth[y] >= thresh) {
                if (!inBand) {
                    inBand = true
                    bStart = y
                    bEnergy = 0.0
                }
                bEnergy += smooth[y].toDouble()
            } else if (inBand) {
                if (y - bStart >= max(6, (h * 0.04).toInt())) {
                    bands.add(Triple(bStart, y, bEnergy))
                    totalBandEnergy += bEnergy
                }
                inBand = false
            }
        }
        if (inBand && usableH - bStart >= max(6, (h * 0.04).toInt())) {
            bands.add(Triple(bStart, usableH, bEnergy))
            totalBandEnergy += bEnergy
        }
        val realBands = if (totalBandEnergy > 0.0) bands.filter { it.third >= totalBandEnergy * 0.025 } else bands

        // Secondary baseline-peak detector for closely-spaced 4-row / 6-row sheets
        val minPeakDist = max(12, (usableH * 0.105).roundToInt())
        val winR = max(4, (usableH * 0.032).roundToInt())
        val peakFloor = maxE * 0.34f
        val rawPeaks = mutableListOf<Pair<Int, Float>>()
        val yStart = (h * 0.02).toInt()
        for (y in yStart until usableH) {
            val v = smooth[y]
            if (v < peakFloor) continue
            var isMax = true
            val kLo = max(yStart, y - winR)
            val kHi = min(usableH - 1, y + winR)
            for (k in kLo..kHi) {
                if (smooth[k] > v) { isMax = false; break }
            }
            if (!isMax) continue
            if (rawPeaks.isEmpty() || y - rawPeaks.last().first >= minPeakDist) {
                if (rawPeaks.isNotEmpty()) {
                    var minBetween = v
                    for (k in (rawPeaks.last().first + 1) until y) {
                        if (smooth[k] < minBetween) minBetween = smooth[k]
                    }
                    if (minBetween >= min(rawPeaks.last().second, v) * 0.78f) {
                        if (v > rawPeaks.last().second) rawPeaks[rawPeaks.lastIndex] = Pair(y, v)
                        continue
                    }
                }
                rawPeaks.add(Pair(y, v))
            } else if (v > rawPeaks.last().second) {
                rawPeaks[rawPeaks.lastIndex] = Pair(y, v)
            }
        }

        val realRows = if (realBands.size >= 3) realBands.size else max(realBands.size, rawPeaks.size)
        val rowCenters = when {
            realBands.size >= 3 -> realBands.map { ((it.first + it.second) * 0.5).roundToInt() }
            rawPeaks.size >= 2 -> rawPeaks.map { it.first }
            else -> realBands.map { ((it.first + it.second) * 0.5).roundToInt() }
        }
        var estRowH = if (realRows >= 2) (usableH - (h * 0.04).roundToInt()) / realRows else usableH
        if (rowCenters.size >= 2) {
            val diffs = (1 until rowCenters.size).map { rowCenters[it] - rowCenters[it - 1] }.sorted()
            val medDiff = diffs[diffs.size / 2]
            if (medDiff in (h * 0.085).toInt()..(h * 0.36).toInt()) estRowH = medDiff
        }
        val effectiveTop = when {
            rowCenters.size >= 2 -> max(0, rowCenters.first() - (estRowH * 0.56).roundToInt())
            realBands.isNotEmpty() -> max(0, realBands.first().first - (h * 0.06).roundToInt())
            else -> (h * 0.04).roundToInt()
        }
        var lastActiveY = 0
        for (y in (usableH - 1) downTo (h * 0.70).toInt()) {
            if (smooth[y] >= maxE * 0.15f) { lastActiveY = y; break }
        }
        val baseBot = when {
            rowCenters.size >= 2 -> min(usableH, rowCenters.last() + (estRowH * 0.46).roundToInt())
            realBands.isNotEmpty() -> min(usableH, realBands.last().second + (h * 0.05).roundToInt())
            else -> usableH
        }
        val effectiveBot = if (!hasFooter && lastActiveY >= (h * 0.90).toInt()) {
            min(h, max(baseBot, lastActiveY + (h * 0.03).roundToInt()))
        } else baseBot

        val aspect = w.toDouble() / max(1, h).toDouble()
        val topR = (effectiveTop.toDouble() / h.toDouble()).coerceIn(0.01, 0.14)
        val maxBotR = if (!hasFooter && lastActiveY >= (h * 0.90).toInt()) 0.99 else 0.98
        val botR = ((if (hasFooter) footerStart - h * 0.01 else effectiveBot.toDouble()) / h.toDouble()).coerceIn(0.72, maxBotR)

        return when {
            aspect >= 2.7 && realRows <= 1 -> LayoutDetection("single", 1, topR, botR, hasFooter)
            realRows >= 7 -> LayoutDetection("grid_6x2_rhythm", 7, topR, botR, hasFooter)
            realRows >= 6 && realBands.size >= 6 && aspect < 1.55 -> LayoutDetection("grid_4x3_3rhythm", 6, topR, botR, hasFooter)
            realRows >= 4 -> LayoutDetection("grid_4x3_rhythm", realRows, topR, botR, hasFooter)
            realRows == 3 -> LayoutDetection("grid_4x3", 3, topR, botR, hasFooter)
            else -> LayoutDetection(if (realRows <= 1) "single" else "grid_4x3", max(1, realRows), topR, botR, hasFooter)
        }
    }

    fun estimateAutoDeskewDeg(ink: FloatArray, w: Int, h: Int): Double {
        if (w < 80 || h < 60) return 0.0
        val stepX = max(2, w / 140)
        val stepY = max(2, h / 100)
        var bestDeg = 0.0
        var bestVar = -1.0
        var zeroVar = 0.0
        val hist = DoubleArray(h)
        val cx = w * 0.5

        var deg = -8.0
        while (deg <= 8.01) {
            hist.fill(0.0)
            val tanA = tan(Math.toRadians(deg))
            var y = 0
            while (y < h) {
                val off = y * w
                var x = 0
                while (x < w) {
                    val v = ink[off + x]
                    if (v >= 28f) {
                        val ry = (y + (x - cx) * tanA).roundToInt()
                        if (ry in 0 until h) hist[ry] += v.toDouble()
                    }
                    x += stepX
                }
                y += stepY
            }
            var sum = 0.0
            var sumSq = 0.0
            for (v in hist) {
                sum += v
                sumSq += v * v
            }
            val mean = sum / h.toDouble()
            val variance = sumSq / h.toDouble() - mean * mean
            if (abs(deg) < 0.01) zeroVar = variance
            if (variance > bestVar) {
                bestVar = variance
                bestDeg = deg
            }
            deg += 0.5
        }
        return if (bestVar > zeroVar * 1.06 && abs(bestDeg) >= 0.5) bestDeg else 0.0
    }

    fun suppressDisconnectedLabelsPure(
        colInk: FloatArray,
        w: Int,
        states: Int,
        baseState: Float,
        pxPerMmX: Double,
        pxPerMmY: Double
    ) {
        val total = w * states
        val visited = BooleanArray(total)
        val queue = IntArray(min(total, 16384))
        val distThresh = max(4.5f, states * 0.14f)
        val maxTextW = max(20, (w * 0.10).roundToInt())
        val minSpikeH = max(6, (pxPerMmY * 2.2).roundToInt())
        val maxSpikeW = max(4, (pxPerMmX * 1.1).roundToInt())

        for (x0 in 0 until w) {
            val xOff0 = x0 * states
            for (s0 in 0 until states) {
                val startIdx = xOff0 + s0
                if (visited[startIdx] || colInk[startIdx] <= 26f) continue
                var head = 0
                var tail = 0
                queue[tail++] = startIdx
                visited[startIdx] = true

                var minX = x0; var maxX = x0
                var minS = s0; var maxS = s0
                var sumS = 0.0; var area = 0
                val comp = ArrayList<Int>(64)

                while (head < tail) {
                    val cur = queue[head++]
                    val cx = cur / states
                    val cs = cur - cx * states
                    if (cx < minX) minX = cx
                    if (cx > maxX) maxX = cx
                    if (cs < minS) minS = cs
                    if (cs > maxS) maxS = cs
                    sumS += cs
                    area++
                    if (comp.size < 4096) comp.add(cur)

                    for (dx in -1..1) {
                        val nx = cx + dx
                        if (nx !in 0 until w) continue
                        val nOff = nx * states
                        for (ds in -1..1) {
                            if (dx == 0 && ds == 0) continue
                            val ns = cs + ds
                            if (ns !in 0 until states) continue
                            val nIdx = nOff + ns
                            if (!visited[nIdx] && colInk[nIdx] > 26f) {
                                visited[nIdx] = true
                                if (tail < queue.size) queue[tail++] = nIdx
                            }
                        }
                    }
                }
                val compW = maxX - minX + 1
                val compH = maxS - minS + 1
                val cy = (sumS / max(1, area)).toFloat()
                val distFromBase = abs(cy - baseState)
                val touchesBaseline = minS <= baseState + 2.5f && maxS >= baseState - 2.5f
                val looksLikeQrsSpike = (compH >= minSpikeH && compW <= maxSpikeW) ||
                    (compH.toDouble() / max(1, compW).toDouble() >= 2.2)
                if (looksLikeQrsSpike || touchesBaseline) continue

                val isDust = area <= 4 && distFromBase >= 3.0f
                val isText = distFromBase >= distThresh && compW <= maxTextW && comp.size < 4096
                if (isDust || isText) {
                    for (idx in comp) colInk[idx] = 0f
                }
            }
        }
    }

    fun trackWaveformViterbi(
        ink: FloatArray,
        w: Int,
        h: Int,
        bandTop: Int,
        bandBottom: Int,
        pxPerMmX: Double,
        pxPerMmY: Double,
        labelCleaner: ((FloatArray, Int, Int, Float) -> Boolean)? = null
    ): ViterbiTrace {
        val safeTop = bandTop.coerceIn(0, max(0, h - 10))
        val safeBot = bandBottom.coerceIn(safeTop + 8, h - 1)
        val actualBandH = safeBot - safeTop + 1
        val states = min(actualBandH, 240)
        val stateToY = FloatArray(states) { s ->
            safeTop + (s.toFloat() / max(1, states - 1)) * (actualBandH - 1)
        }

        val colInk = FloatArray(w * states)
        var activeCols = 0
        for (x in 0 until w) {
            var colMax = 0f
            val xOff = x * states
            for (s in 0 until states) {
                val yC = stateToY[s].roundToInt().coerceIn(safeTop, safeBot)
                val yP = max(safeTop, yC - 1)
                val yN = min(safeBot, yC + 1)
                val v = max(ink[yC * w + x], 0.65f * max(ink[yP * w + x], ink[yN * w + x]))
                colInk[xOff + s] = v
                if (v > colMax) colMax = v
            }
            if (colMax > 26f) activeCols++
        }

        val bestStates = ArrayList<Int>(w)
        for (x in 0 until w) {
            val xOff = x * states
            var bS = -1
            var bV = 22f
            for (s in 0 until states) {
                val v = colInk[xOff + s]
                if (v > bV) {
                    bV = v
                    bS = s
                }
            }
            if (bS >= 0) bestStates.add(bS)
        }
        bestStates.sort()
        val baseState = if (bestStates.size > 2) bestStates[bestStates.size / 2].toFloat() else states / 2f

        val cleanedByNative = labelCleaner?.invoke(colInk, w, states, baseState) ?: false
        if (!cleanedByNative) {
            suppressDisconnectedLabelsPure(colInk, w, states, baseState, pxPerMmX, pxPerMmY)
        }

        val dpPrev = FloatArray(states) { s -> colInk[s] - 0.45f * abs(s - baseState) }
        val dpCurr = FloatArray(states)
        val backPtr = ShortArray(w * states)
        val maxJump = min(64, max(20, (states * 0.58f).roundToInt()))
        val jumpPenalty = 0.65f
        val blankStepPenalty = 3.8f

        for (x in 1 until w) {
            val xOff = x * states
            var colHasInk = false
            for (s in 0 until states) {
                if (colInk[xOff + s] > 20f) {
                    colHasInk = true
                    break
                }
            }
            val pen = if (colHasInk) jumpPenalty else blankStepPenalty
            for (s in 0 until states) {
                val emit = colInk[xOff + s] - 0.05f * abs(s - baseState)
                val pStart = max(0, s - maxJump)
                val pEnd = min(states - 1, s + maxJump)
                var bestVal = -1e12f
                var bestPrev = s
                for (p in pStart..pEnd) {
                    val diff = abs(s - p)
                    val jumpCost = if (diff <= 6) pen * diff else pen * 6f + 0.11f * (diff - 6)
                    val cost = dpPrev[p] - jumpCost
                    if (cost > bestVal) {
                        bestVal = cost
                        bestPrev = p
                    }
                }
                dpCurr[s] = bestVal + emit
                backPtr[xOff + s] = bestPrev.toShort()
            }
            System.arraycopy(dpCurr, 0, dpPrev, 0, states)
        }

        var bestEndState = 0
        var bestEndScore = dpPrev[0]
        for (s in 1 until states) {
            if (dpPrev[s] > bestEndScore) {
                bestEndScore = dpPrev[s]
                bestEndState = s
            }
        }

        val rawY = FloatArray(w)
        val upperEnvY = FloatArray(w)
        val lowerEnvY = FloatArray(w)
        val traceState = IntArray(w)
        var curS = bestEndState
        var edgeClippedCols = 0
        val bandMargin = max(2.5f, actualBandH * 0.025f)

        for (x in w - 1 downTo 0) {
            traceState[x] = curS
            val yVal = stateToY[curS]
            rawY[x] = yVal
            if (yVal <= safeTop + bandMargin || yVal >= safeBot - bandMargin) {
                edgeClippedCols++
            }
            val yc = yVal.roundToInt().coerceIn(safeTop, safeBot)
            var topTip = yc
            var botTip = yc
            if (ink[yc * w + x] > 24f ||
                (yc > safeTop && ink[(yc - 1) * w + x] > 24f) ||
                (yc < safeBot && ink[(yc + 1) * w + x] > 24f)
            ) {
                var gap = 0
                for (yy in yc - 1 downTo safeTop) {
                    if (ink[yy * w + x] > 24f) {
                        topTip = yy
                        gap = 0
                    } else {
                        gap++
                        if (gap > 1) break
                    }
                }
                gap = 0
                for (yy in yc + 1..safeBot) {
                    if (ink[yy * w + x] > 24f) {
                        botTip = yy
                        gap = 0
                    } else {
                        gap++
                        if (gap > 1) break
                    }
                }
            }
            upperEnvY[x] = topTip.toFloat()
            lowerEnvY[x] = botTip.toFloat()
            if (x > 0) curS = backPtr[x * states + curS].toInt()
        }

        return ViterbiTrace(
            rawY = rawY,
            upperEnvY = upperEnvY,
            lowerEnvY = lowerEnvY,
            traceState = traceState,
            clippedEdge = (edgeClippedCols.toFloat() / max(1, w).toFloat()) >= 0.14f,
            activeCols = activeCols,
            baseState = baseState
        )
    }

    fun analyzeSignalFromTrace(
        rawY: FloatArray,
        upperEnvY: FloatArray,
        lowerEnvY: FloatArray,
        pxPerMmXRaw: Double,
        pxPerMmYRaw: Double,
        paperSpeedMmPerSec: Double,
        gridCalibrated: Boolean,
        grid2DLocked: Boolean,
        clippedEdge: Boolean,
        activeCols: Int,
        leadNameHint: String? = null
    ): SignalOutput {
        val w = rawY.size
        val safeSpeed = paperSpeedMmPerSec.coerceIn(10.0, 50.0)
        val pxPerMmX = max(0.5, pxPerMmXRaw)
        val pxPerMmY = max(0.5, pxPerMmYRaw)
        val widthMm = (w.toDouble() / pxPerMmX).coerceIn(20.0, 420.0)
        val durationSec = (widthMm / safeSpeed).coerceIn(0.8, 18.0)
        val msPerPx = (1000.0 / safeSpeed) / pxPerMmX

        if (w < 24 || activeCols < w * 0.05) {
            return makeError("No clear ECG waveform detected. Adjust Crop or Tilt to isolate one lead.", widthMm, durationSec, safeSpeed)
        }

        // Merge sharp vertical ink envelope apexes into trace
        val sortedRaw = rawY.copyOf().also { it.sort() }
        val globalBaseY = sortedRaw[sortedRaw.size / 2]
        val tipY = FloatArray(w) { x ->
            val upDist = abs(upperEnvY[x] - globalBaseY)
            val dnDist = abs(lowerEnvY[x] - globalBaseY)
            val ext = if (upDist >= dnDist) upperEnvY[x] else lowerEnvY[x]
            if (abs(ext - globalBaseY) > abs(rawY[x] - globalBaseY) + 0.8f &&
                abs(ext - rawY[x]) <= max(6f, (pxPerMmY * 9.0).toFloat())
            ) ext else rawY[x]
        }

        // Peak-preserving 3-point impulse denoiser
        val medY = FloatArray(w)
        medY[0] = tipY[0]
        medY[w - 1] = tipY[w - 1]
        for (x in 1 until w - 1) {
            val a = tipY[x - 1]; val b = tipY[x]; val c = tipY[x + 1]
            val localMed = max(min(a, b), min(max(a, b), c))
            val envOk = abs(b - upperEnvY[x]) < 1.5f || abs(b - lowerEnvY[x]) < 1.5f
            medY[x] = if (envOk && abs(b - localMed) >= 1.8f) b else localMed
        }

        val smoothY = FloatArray(w) { x ->
            val a = max(0, x - 1); val b = min(w - 1, x + 1)
            val sharp = abs(medY[x] - medY[a]) >= 2.0f || abs(medY[x] - medY[b]) >= 2.0f
            if (sharp) medY[x] else (medY[a] + 2f * medY[x] + medY[b]) * 0.25f
        }

        // Stage 1 wide ~1.05s sliding median baseline
        val stage1Radius = max(18, min((w * 0.48).toInt(), (0.525 * safeSpeed * pxPerMmX).roundToInt()))
        val stepMed = max(1, (stage1Radius * 2) / 90)
        val baseline1 = FloatArray(w)
        val medBuf = ArrayList<Float>(100)
        for (x in 0 until w) {
            medBuf.clear()
            val s = max(0, x - stage1Radius)
            val e = min(w - 1, x + stage1Radius)
            var k = s
            while (k <= e) {
                medBuf.add(smoothY[k])
                k += stepMed
            }
            medBuf.sort()
            baseline1[x] = medBuf[medBuf.size / 2]
        }

        val signalPx = FloatArray(w) { x -> baseline1[x] - smoothY[x] }
        val sortedSig = signalPx.copyOf().also { it.sort() }
        val p02 = sortedSig[(w * 0.02).toInt().coerceIn(0, w - 1)]
        val p98 = sortedSig[(w * 0.98).toInt().coerceIn(0, w - 1)]
        val p2pPx = max(4f, p98 - p02)
        val rawP2pMm = p2pPx / pxPerMmY.toFloat()
        val vertPxMm = when {
            grid2DLocked && rawP2pMm in 1.8f..36f -> pxPerMmY
            gridCalibrated && rawP2pMm in 2.2f..30f -> pxPerMmY
            rawP2pMm in 4.0f..22f -> pxPerMmY
            else -> p2pPx.toDouble() / 13.5
        }
        val signalMmRaw = FloatArray(w) { x -> (signalPx[x] / vertPxMm).toFloat().coerceIn(-28f, 35f) }
        // Boundary & Label Guard: suppress printed lead-label text spikes on left 5.5% and vertical dividers on right 5.0%
        val isMultiLeadCell = !leadNameHint.isNullOrEmpty() && leadNameHint != "Rhythm II"
        if (isMultiLeadCell) {
            val lGuard = max(1, (w * 0.055).toInt())
            val rGuard = min(w - 1, (w * 0.95).toInt())
            val refL = signalMmRaw[lGuard]
            val refR = signalMmRaw[rGuard]
            for (x in 0 until lGuard) {
                if (abs(signalMmRaw[x]) > 4.5f && abs(signalMmRaw[x] - refL) > 3.5f) signalMmRaw[x] = 0f
            }
            for (x in (rGuard + 1) until w) {
                if (abs(signalMmRaw[x]) > 4.5f && abs(signalMmRaw[x] - refR) > 3.5f) signalMmRaw[x] = 0f
            }
        }

        // True rectangular Calibration Pulse detector (flat plateau ~65-420ms, sharp vertical edges, near 5/10/20 mm)
        data class CalPulse(val found: Boolean, val xMin: Int, val xMax: Int, val heightMm: Double)
        fun detectCalPulse(startX: Int, endX: Int, isRightEdge: Boolean = false): CalPulse {
            val minW = max(3, (0.065 * safeSpeed * pxPerMmX).roundToInt())
            val maxW = max(minW + 4, (0.42 * safeSpeed * pxPerMmX).roundToInt())
            val stepSpan = max(1, min(3, (0.035 * safeSpeed * pxPerMmX).roundToInt()))
            val xHi = min(w - 1, endX)
            var runStart = -1
            for (x in max(1, startX)..xHi) {
                val isHigh = signalMmRaw[x] >= 2.8f
                val isLast = x == xHi
                if (isHigh) {
                    if (runStart < 0) runStart = x
                }
                if (runStart >= 0 && (!isHigh || isLast)) {
                    val runEnd = if (isHigh && isLast) x + 1 else x
                    val len = runEnd - runStart
                    if (len in minW..maxW) {
                        val iS = runStart + max(1, (len * 0.18).toInt())
                        val iE = runEnd - max(1, ceil(len * 0.18).toInt())
                        val plat = ArrayList<Double>(len)
                        for (k in iS until iE) plat.add(signalMmRaw[k].toDouble())
                        if (plat.size >= 3) {
                            val pMed = medianOf(plat)
                            val devs = plat.map { abs(it - pMed) }.sorted()
                            val mad = devs[devs.size / 2]
                            val p85Dev = devs[((devs.size - 1) * 0.85).roundToInt().coerceIn(0, devs.lastIndex)]
                            val leftLow = if (runStart >= 2) min(signalMmRaw[runStart - 1], signalMmRaw[max(0, runStart - 2)]).toDouble() else 0.0
                            val atRightBoundary = isRightEdge && runEnd >= w - 2
                            val rightLow = if (atRightBoundary) 0.0 else if (runEnd < w - 1) min(signalMmRaw[runEnd], signalMmRaw[min(w - 1, runEnd + 1)]).toDouble() else 0.0
                            val riseIn = max(signalMmRaw[min(runEnd - 1, runStart + stepSpan - 1)], signalMmRaw[min(runEnd - 1, runStart + stepSpan)]).toDouble()
                            val fallIn = max(signalMmRaw[max(runStart, runEnd - stepSpan)], signalMmRaw[max(runStart, runEnd - stepSpan - 1)]).toDouble()
                            val sharpLeft = runStart < 2 || (riseIn - leftLow) >= max(2.6, pMed * 0.58)
                            val sharpRight = atRightBoundary || (fallIn - rightLow) >= max(2.6, pMed * 0.58)
                            val flatOk = mad <= max(0.45, pMed * 0.08) && p85Dev <= max(0.85, pMed * 0.14)
                            if (flatOk && sharpLeft && sharpRight && pMed >= 3.5 && pMed - leftLow >= 2.8 && (atRightBoundary || pMed - rightLow >= 2.8)) {
                                return CalPulse(true, runStart, runEnd - 1, pMed)
                            }
                        }
                    }
                    runStart = -1
                }
            }
            return CalPulse(false, -1, -1, 0.0)
        }

        var calPulseEndCol = 0
        var trimRight = w
        var detectedGain = 10
        val isShortLeadCellForCal = w.toDouble() / max(1.0, safeSpeed * pxPerMmX) <= 4.0
        val allowLeftCal = !isShortLeadCellForCal || leadNameHint.isNullOrEmpty() ||
            leadNameHint in setOf("Rhythm II", "I", "II", "III", "aVR", "aVL", "aVF")
        val allowRightCal = !isShortLeadCellForCal || leadNameHint.isNullOrEmpty() ||
            leadNameHint in setOf("Rhythm II", "V4", "V5", "V6")
        val leftScanEnd = min((w * 0.24).toInt(), (18.0 * pxPerMmX).roundToInt())
        val leftPulse = if (allowLeftCal) detectCalPulse(0, leftScanEnd) else CalPulse(false, -1, -1, 0.0)
        if (leftPulse.found) {
            calPulseEndCol = min((w * 0.28).toInt(), leftPulse.xMax + max(2, (0.06 * safeSpeed * pxPerMmX).roundToInt()))
            detectedGain = when {
                leftPulse.heightMm in 4.0..6.2 -> 5
                leftPulse.heightMm in 17.0..23.0 -> 20
                else -> 10
            }
        }
        val rightScanStart = max(calPulseEndCol + (10.0 * pxPerMmX).roundToInt(), w - min((w * 0.24).toInt(), (18.0 * pxPerMmX).roundToInt()))
        val rightPulse = if (allowRightCal) detectCalPulse(rightScanStart, w - 1, isRightEdge = true) else CalPulse(false, -1, -1, 0.0)
        if (rightPulse.found) {
            trimRight = max(calPulseEndCol + 16, rightPulse.xMin - max(2, (0.06 * safeSpeed * pxPerMmX).roundToInt()))
            if (!leftPulse.found) {
                detectedGain = when {
                    rightPulse.heightMm in 4.0..6.2 -> 5
                    rightPulse.heightMm in 17.0..23.0 -> 20
                    else -> 10
                }
            }
        }

        val gainScale = when (detectedGain) {
            5 -> 2.0f
            20 -> 0.5f
            else -> 1.0f
        }
        var signalMm = FloatArray(w) { x ->
            if ((leftPulse.found && x < calPulseEndCol) || (rightPulse.found && x >= trimRight)) {
                0f
            } else {
                (signalMmRaw[x] * gainScale).coerceIn(-28f, 35f)
            }
        }

        // Pan-Tompkins++ steep-slope QRS detector
        val diffSpan = max(1, min(3, (0.014 * safeSpeed * pxPerMmX).roundToInt()))
        val diffSq = FloatArray(w)
        for (x in diffSpan until w - diffSpan) {
            val d = (signalMm[x + diffSpan] - signalMm[x - diffSpan]) / (2f * diffSpan)
            diffSq[x] = d * d
        }
        val intWin = max(3, (0.095 * safeSpeed * pxPerMmX).roundToInt())
        val integrated = FloatArray(w)
        var runSum = 0f
        for (x in 0 until w) {
            runSum += diffSq[x]
            if (x >= intWin) runSum -= diffSq[x - intWin]
            integrated[x] = runSum / intWin
        }

        val isCellLead = !leadNameHint.isNullOrEmpty() && leadNameHint != "Rhythm II"
        val marginLeft = if (isCellLead) (w * 0.11).roundToInt() else (w * 0.03).roundToInt()
        val marginRight = if (isCellLead) (w * 0.07).roundToInt() else (w * 0.04).roundToInt()
        val activeStart = min(max(calPulseEndCol, marginLeft), max(0, trimRight - 4))
        val activeEnd = max(activeStart + 4, min(trimRight, w - marginRight))
        var maxInt = 0f
        val activeIntVals = ArrayList<Float>(activeEnd - activeStart)
        for (x in activeStart until activeEnd) {
            val v = integrated[x]
            if (v > maxInt) maxInt = v
            activeIntVals.add(v)
        }
        activeIntVals.sort()
        val p50Int = activeIntVals[(activeIntVals.size * 0.50).toInt().coerceIn(0, activeIntVals.lastIndex)]
        val p75Int = activeIntVals[(activeIntVals.size * 0.75).toInt().coerceIn(0, activeIntVals.lastIndex)]
        val p95Int = activeIntVals[(activeIntVals.size * 0.95).toInt().coerceIn(0, activeIntVals.lastIndex)]
        val p98Int = activeIntVals[(activeIntVals.size * 0.98).toInt().coerceIn(0, activeIntVals.lastIndex)]
        val robustPeak = max(p95Int, p98Int * 0.92f)
        val threshold = max(0.015f, p75Int + (robustPeak - p75Int) * 0.20f)

        val minPeakDistPx = max(8, (0.20 * safeSpeed * pxPerMmX).roundToInt())
        val tWaveWindowPx = (0.38 * safeSpeed * pxPerMmX).roundToInt()

        data class CandPeak(val x: Int, val signedVal: Float, val absVal: Float, val energy: Float)
        val rawCands = ArrayList<CandPeak>()
        var xi = activeStart
        while (xi < activeEnd) {
            if (integrated[xi] > threshold) {
                val s = max(activeStart, xi - intWin)
                val e = min(activeEnd - 1, xi + (intWin * 1.4).roundToInt())
                var bestX = xi; var bestAbs = abs(signalMm[xi]); var bestEn = integrated[xi]
                for (k in s..e) {
                    if (integrated[k] > bestEn) bestEn = integrated[k]
                    val a = abs(signalMm[k])
                    if (a > bestAbs) {
                        bestAbs = a
                        bestX = k
                    }
                }
                if (bestAbs >= 1.1f) {
                    val cand = CandPeak(bestX, signalMm[bestX], bestAbs, bestEn)
                    if (rawCands.isEmpty() || bestX - rawCands.last().x >= minPeakDistPx) {
                        rawCands.add(cand)
                    } else {
                        val prev = rawCands.last()
                        if (cand.energy > prev.energy * 1.15f || (abs(cand.energy - prev.energy) <= prev.energy * 0.15f && cand.absVal > prev.absVal)) {
                            rawCands[rawCands.lastIndex] = cand
                        }
                    }
                }
                xi = e + 1
            } else {
                xi++
            }
        }

        var dominantPolarity = 1f
        if (rawCands.isNotEmpty()) {
            var posS = 0f; var negS = 0f
            for (c in rawCands) {
                if (c.signedVal >= 0f) posS += c.absVal else negS += c.absVal
            }
            dominantPolarity = if (posS >= negS) 1f else -1f
        }

        val peakObjs = ArrayList<CandPeak>()
        for (c in rawCands) {
            if (peakObjs.isNotEmpty()) {
                val prev = peakObjs.last()
                val dt = c.x - prev.x
                if (dt < tWaveWindowPx && c.energy < prev.energy * 0.46f && c.absVal < prev.absVal * 0.78f) continue
                if (dt < tWaveWindowPx && prev.energy < c.energy * 0.42f && prev.absVal < c.absVal * 0.75f) {
                    peakObjs[peakObjs.lastIndex] = c
                    continue
                }
            }
            peakObjs.add(c)
        }

        // Defense-in-depth: reject flat-top calibration boxes (10mm x 5mm) sitting in outer strip edges
        fun isCalBoxPeak(x: Int): Boolean {
            val relPos = (x - activeStart).toDouble() / max(1, activeEnd - activeStart).toDouble()
            if (relPos > 0.16 && relPos < 0.86) return false
            val pkVal = signalMm[x]
            val pkAbs = abs(pkVal)
            if (pkAbs < 4.0f) return false
            val sgn = if (pkVal >= 0f) 1f else -1f
            val tol = max(0.85f, pkAbs * 0.14f)
            var lEdge = x
            while (lEdge > activeStart && abs(signalMm[lEdge - 1] - pkVal) <= tol) lEdge--
            var rEdge = x
            while (rEdge < activeEnd - 1 && abs(signalMm[rEdge + 1] - pkVal) <= tol) rEdge++
            val platWidthMs = (rEdge - lEdge + 1) * msPerPx
            val minPlatMs = if (safeSpeed >= 40.0) 45.0 else 90.0
            if (platWidthMs < minPlatMs) return false
            val dropSpan = max(2, (0.045 * safeSpeed * pxPerMmX).roundToInt())
            val lDrop = if (lEdge - dropSpan >= activeStart) (pkVal - signalMm[lEdge - dropSpan]) * sgn else pkAbs
            val rDrop = if (rEdge + dropSpan < activeEnd) (pkVal - signalMm[rEdge + dropSpan]) * sgn else pkAbs
            return lDrop >= pkAbs * 0.55f && rDrop >= pkAbs * 0.55f
        }
        val filteredPeakObjs = peakObjs.filter { !isCalBoxPeak(it.x) }
        val usedPeakObjs = if (filteredPeakObjs.size >= 2) filteredPeakObjs else peakObjs

        val medAbsAll = if (usedPeakObjs.size >= 3) medianOf(usedPeakObjs.map { it.absVal.toDouble() }) else 2.0
        var peakColsList = if (usedPeakObjs.size >= 3) {
            val medEn = medianOf(usedPeakObjs.map { it.energy.toDouble() })
            usedPeakObjs.filter { it.absVal >= medAbsAll * 0.34 && it.energy >= medEn * 0.20 }.map { it.x }
        } else usedPeakObjs.map { it.x }

        // Missed-beat gap recovery for thin low-res R-peaks (e.g. 588x327 strips)
        if (peakColsList.size >= 3) {
            val gaps = ArrayList<Double>(peakColsList.size - 1)
            for (i in 1 until peakColsList.size) gaps.add((peakColsList[i] - peakColsList[i - 1]).toDouble())
            val medGap = medianOf(gaps)
            if (medGap >= minPeakDistPx * 1.4) {
                val recovered = ArrayList<Int>(peakColsList.size + 4)
                recovered.add(peakColsList[0])
                for (i in 1 until peakColsList.size) {
                    val prevX = recovered.last()
                    val currX = peakColsList[i]
                    val gap = (currX - prevX).toDouble()
                    if (gap in (medGap * 1.65)..(medGap * 2.40)) {
                        val midX = (prevX + currX) / 2
                        val halfSearch = max(4, (medGap * 0.26).roundToInt())
                        val sLo = max(prevX + minPeakDistPx, midX - halfSearch)
                        val sHi = min(currX - minPeakDistPx, midX + halfSearch)
                        var bestX = -1
                        var bestScore = 0.0
                        for (k in sLo..sHi) {
                            val a = abs(signalMm[k]).toDouble()
                            val en = integrated[k].toDouble()
                            if (a >= max(1.2, medAbsAll * 0.30) && en >= threshold * 0.45) {
                                val sc = a * 0.65 + en * 0.35
                                if (sc > bestScore) {
                                    bestScore = sc
                                    bestX = k
                                }
                            }
                        }
                        if (bestX >= 0) recovered.add(bestX)
                    }
                    recovered.add(currX)
                }
                peakColsList = recovered
            }
        }
        val peakCols = peakColsList.toIntArray()

        // Chaotic undulating rhythm check (V-Fib vs Torsades)
        var zeroCrossings = 0
        var prevSign = if (signalMm[activeStart] >= 0f) 1 else -1
        for (x in activeStart until activeEnd) {
            val s = when {
                signalMm[x] >= 0.4f -> 1
                signalMm[x] <= -0.4f -> -1
                else -> prevSign
            }
            if (s != prevSign) {
                zeroCrossings++
                prevSign = s
            }
        }
        // Preliminary R-R CV so regular monomorphic VTach is NEVER flagged as chaotic V-Fib
        var prelimRrCv = 99.0
        if (peakCols.size >= 3) {
            val tmpRrs = DoubleArray(peakCols.size - 1) { i -> (peakCols[i + 1] - peakCols[i]).toDouble() }
            val mRr = tmpRrs.average()
            val sRr = sqrt(tmpRrs.map { (it - mRr) * (it - mRr) }.average())
            prelimRrCv = if (mRr > 0.0) (sRr / mRr) * 100.0 else 99.0
        }

        val activeSpanSec = max(0.5, (activeEnd - activeStart) * (msPerPx / 1000.0))
        val zcrHz = (zeroCrossings * 0.5) / activeSpanSec
        val envChunks = ArrayList<Double>()
        val chunkLen = max(8, (0.30 * safeSpeed * pxPerMmX).roundToInt())
        val stepChunk = max(4, chunkLen / 2)
        var cx = activeStart
        while (cx + chunkLen <= activeEnd) {
            var mn = 1e9; var mx = -1e9
            for (k in cx until cx + chunkLen) {
                val v = signalMm[k].toDouble()
                if (v < mn) mn = v
                if (v > mx) mx = v
            }
            envChunks.add(mx - mn)
            cx += stepChunk
        }
        val sortedEnv = envChunks.sorted()
        val envLow = if (sortedEnv.size >= 4) sortedEnv[(sortedEnv.size * 0.08).toInt().coerceIn(0, sortedEnv.lastIndex)] else 1.0
        val envHigh = if (sortedEnv.size >= 4) sortedEnv[(sortedEnv.size * 0.92).toInt().coerceIn(0, sortedEnv.lastIndex)] else 1.0
        val spindleRatio = envHigh / max(0.4, envLow)
        val p25Int = activeIntVals[(activeIntVals.size * 0.25).toInt().coerceIn(0, activeIntVals.lastIndex)]
        val spikiness = p98Int / max(1e-4f, p50Int)
        val quietBase = p98Int / max(1e-4f, p25Int)
        var flatBaseSamples = 0
        for (x in activeStart until activeEnd) {
            if (abs(signalMm[x]) < 0.75f) flatBaseSamples++
        }
        val flatBaselineFrac = flatBaseSamples.toDouble() / max(1, activeEnd - activeStart).toDouble()
        val isRegularMonomorphic = peakCols.size >= 3 && prelimRrCv < 16.0 && quietBase >= 6.0f
        val looksChaotic = !isRegularMonomorphic && zcrHz in 2.2..9.5 && (p2pPx / vertPxMm) >= 3.0 && spikiness < 14.0f && activeSpanSec >= 2.5
        val isTorsades = looksChaotic && spindleRatio >= 1.80 && zcrHz in 2.2..6.2
        val isVfib = looksChaotic && !isTorsades

        data class QrsBounds(val left: Int, val right: Int, val netMm: Double, val maxPosMm: Double, val minNegMm: Double, val terminalRPrime: Boolean)
        fun delineateQrs(sig: FloatArray, pk: Int): QrsBounds {
            val maxHalf = max(6, (0.115 * safeSpeed * pxPerMmX).roundToInt())
            val settleLen = max(2, (0.014 * safeSpeed * pxPerMmX).roundToInt())
            val minFromPk = max(2, (0.020 * safeSpeed * pxPerMmX).roundToInt())
            val isNegDominant = sig[pk] < -1.5f
            val absR = max(1.5f, abs(sig[pk]))
            val pxQuantMm = (1.8 / max(1.5, pxPerMmY)).toFloat()
            val ampFloor = max(0.55f, min(1.15f, max(absR * 0.085f, pxQuantMm)))
            val sLo = max(activeStart + 1, pk - maxHalf)
            val sHi = min(activeEnd - 2, pk + maxHalf)
            var pkSlope = 0f
            for (k in sLo..sHi) {
                pkSlope = max(pkSlope, abs(sig[k + 1] - sig[k - 1]) * 0.5f)
            }
            val slopeFloor = max(0.16f, pkSlope * 0.14f)
            val plateauMaxAmp = max(1.8f, absR * 0.52f)

            var postSTroughIdx = pk
            var postSTroughVal = sig[pk]
            if (!isNegDominant) {
                val sSearchEnd = min(sHi, pk + (0.068 * safeSpeed * pxPerMmX).roundToInt())
                for (k in pk..sSearchEnd) {
                    if (sig[k] < postSTroughVal) {
                        postSTroughVal = sig[k]
                        postSTroughIdx = k
                    }
                }
            }
            val hasDeepSTrough = isNegDominant || postSTroughVal <= -2.2f
            val sAnchorIdx = if (isNegDominant) pk else postSTroughIdx

            var left = pk
            var quiet = 0
            var flatPlateau = 0
            for (k in pk downTo sLo) {
                val a = abs(sig[k])
                val sl = if (k in 1 until w - 1) abs(sig[k + 1] - sig[k - 1]) * 0.5f else 0f
                if (a <= ampFloor && sl <= slopeFloor) {
                    quiet++
                    if (quiet >= settleLen) {
                        left = k + quiet - 1
                        break
                    }
                } else {
                    quiet = 0
                    left = k
                }
                if (pk - k >= minFromPk && a <= 1.1f && sl <= slopeFloor * 0.85f) {
                    flatPlateau++
                    if (flatPlateau >= settleLen) {
                        left = k + flatPlateau - 1
                        break
                    }
                } else {
                    flatPlateau = 0
                }
            }

            var right = sAnchorIdx
            quiet = 0
            flatPlateau = 0
            val rightStart = if (hasDeepSTrough) sAnchorIdx else pk
            for (k in rightStart..sHi) {
                val v = sig[k]
                val a = abs(v)
                val sl = if (k in 1 until w - 1) abs(sig[k + 1] - sig[k - 1]) * 0.5f else 0f
                val dRight = k - rightStart
                if (a <= ampFloor && sl <= slopeFloor) {
                    quiet++
                    if (quiet >= settleLen) {
                        right = k - quiet + 1
                        break
                    }
                } else {
                    quiet = 0
                    right = k
                }
                if (hasDeepSTrough && dRight >= max(2, (0.014 * safeSpeed * pxPerMmX).roundToInt())) {
                    val slSigned = if (k in 1 until w - 1) (sig[k + 1] - sig[k - 1]) * 0.5f else 0f
                    if (v >= -max(0.55f, ampFloor) && slSigned >= -0.05f && sl <= pkSlope * 0.42f) {
                        right = k
                        break
                    }
                    if (v >= 0.4f && slSigned > 0f && sl <= pkSlope * 0.65f && v < 3.5f) {
                        right = max(sAnchorIdx + 1, k - 1)
                        break
                    }
                }
                if (dRight >= minFromPk && a <= plateauMaxAmp && a <= 6.2f && sl <= slopeFloor * 0.90f) {
                    flatPlateau++
                    if (flatPlateau >= settleLen) {
                        right = k - flatPlateau + 1
                        break
                    }
                } else {
                    flatPlateau = 0
                }
            }
            var maxPos = 0f; var minNeg = 0f
            var seenPosEarly = false; var seenNegMid = false
            var rPrimePeakVal = 0f; var rPrimePeakIdx = -1
            for (k in left..right) {
                val v = sig[k]
                if (v > maxPos) maxPos = v
                if (v < minNeg) minNeg = v
                if (!seenNegMid && v > 0.9f) seenPosEarly = true
                if (seenPosEarly && v < -0.8f) seenNegMid = true
                if (seenNegMid && v > 1.5f && k > left + (right - left) * 0.45) {
                    if (v > rPrimePeakVal) {
                        rPrimePeakVal = v
                        rPrimePeakIdx = k
                    }
                }
            }
            var rPrimeReturns = false
            if (rPrimePeakIdx > 0) {
                for (k in (rPrimePeakIdx + 1)..min(activeEnd - 1, right + 2)) {
                    if (sig[k] <= rPrimePeakVal - 0.8f || sig[k] <= 0.6f) {
                        rPrimeReturns = true
                        break
                    }
                }
            }
            val netMmVal = (maxPos + minNeg).toDouble()
            val termRPrime = rPrimePeakIdx > 0 && rPrimeReturns && netMmVal > -2.0
            return QrsBounds(left, right, netMmVal, maxPos.toDouble(), minNeg.toDouble(), termRPrime)
        }

        // Stage 2 piecewise-linear quiet near-zero P-R / T-P anchor baseline (preserves ST shifts & ignores P-pulmonale/WPW P-wave peaks)
        data class BaseAnchor(val x: Int, val y: Double)
        fun findQuietBaseline(dLeft: Int): BaseAnchor? {
            val prStart = max(activeStart, dLeft - (0.080 * safeSpeed * pxPerMmX).roundToInt())
            val prEnd = max(prStart, dLeft - (0.008 * safeSpeed * pxPerMmX).roundToInt())
            val subLen = max(3, (0.018 * safeSpeed * pxPerMmX).roundToInt())
            var bestMed = 0.0
            var bestCost = 1e9
            var bestX = (prStart + prEnd) / 2
            var found = false
            fun scanWindow(wStart: Int, wEnd: Int) {
                if (wEnd - wStart + 1 < subLen) return
                var s = wStart
                while (s + subLen - 1 <= wEnd && s + subLen - 1 < activeEnd) {
                    var mn = 1e9; var mx = -1e9
                    val winVals = ArrayList<Double>(subLen)
                    for (k in s until s + subLen) {
                        val v = signalMm[k].toDouble()
                        if (v < mn) mn = v
                        if (v > mx) mx = v
                        winVals.add(v)
                    }
                    val med = medianOf(winVals)
                    val cost = (mx - mn) + 1.15 * abs(med)
                    if (cost < bestCost) {
                        bestCost = cost
                        bestMed = med
                        bestX = s + subLen / 2
                        found = true
                    }
                    s++
                }
            }
            scanWindow(prStart, prEnd)
            if (!found || abs(bestMed) > 0.75) {
                val tpStart = max(activeStart, dLeft - (0.220 * safeSpeed * pxPerMmX).roundToInt())
                val tpEnd = max(tpStart, dLeft - (0.115 * safeSpeed * pxPerMmX).roundToInt())
                scanWindow(tpStart, tpEnd)
            }
            if (!found) return null
            return BaseAnchor(bestX, if (abs(bestMed) > 1.8) 0.0 else bestMed)
        }

        val minAnchorMarginPx = (0.055 * safeSpeed * pxPerMmX).roundToInt()
        var fallbackInteriorPrRefMm = 0.0
        var hasFallbackPrRef = false
        if (peakCols.size >= 2 && !looksChaotic) {
            val anchors = ArrayList<BaseAnchor>()
            for (pk in peakCols) {
                val d = delineateQrs(signalMm, pk)
                if (d.left - activeStart < minAnchorMarginPx) continue
                if (prelimRrCv >= 16.0) {
                    val prS = max(activeStart, d.left - (0.08 * safeSpeed * pxPerMmX).roundToInt())
                    val prE = max(prS + 1, d.left - (0.015 * safeSpeed * pxPerMmX).roundToInt())
                    val vals = ArrayList<Double>()
                    for (k in prS..min(prE, activeEnd - 1)) vals.add(signalMm[k].toDouble())
                    if (vals.size >= 2) anchors.add(BaseAnchor((prS + prE) / 2, medianOf(vals)))
                } else {
                    findQuietBaseline(d.left)?.let { anchors.add(it) }
                }
            }
            if (anchors.size >= 2) {
                val corrected = FloatArray(w)
                for (x in 0 until w) {
                    var baseOff = anchors.first().y
                    if (x <= anchors.first().x) baseOff = anchors.first().y
                    else if (x >= anchors.last().x) baseOff = anchors.last().y
                    else {
                        for (i in 0 until anchors.size - 1) {
                            if (x in anchors[i].x..anchors[i + 1].x) {
                                val frac = (x - anchors[i].x).toDouble() / max(1, anchors[i + 1].x - anchors[i].x).toDouble()
                                baseOff = anchors[i].y + (anchors[i + 1].y - anchors[i].y) * frac
                                break
                            }
                        }
                    }
                    corrected[x] = (signalMm[x] - baseOff.toFloat()).coerceIn(-30f, 35f)
                }
                signalMm = corrected
            } else if (anchors.size == 1 && abs(anchors[0].y) <= 1.8) {
                val baseOff = anchors[0].y.toFloat()
                signalMm = FloatArray(w) { x -> (signalMm[x] - baseOff).coerceIn(-30f, 35f) }
            }
        }

        val rPeaksMm = DoubleArray(peakCols.size) { i -> round2(peakCols[i].toDouble() / pxPerMmX) }
        val rawRrMm = ArrayList<Double>()
        for (i in 1 until rPeaksMm.size) rawRrMm.add(rPeaksMm[i] - rPeaksMm[i - 1])
        val prelimMedRr = if (rawRrMm.isNotEmpty()) medianOf(rawRrMm) else 20.0
        val cleanRrMm = rawRrMm.filter { it in (prelimMedRr * 0.42)..(prelimMedRr * 2.35) }.ifEmpty { rawRrMm }
        val medianRrMm = if (cleanRrMm.isNotEmpty()) medianOf(cleanRrMm) else 20.0
        val heartRateBpm = if (!looksChaotic && cleanRrMm.isNotEmpty() && medianRrMm > 2.5) {
            ((safeSpeed * 60.0) / medianRrMm).roundToInt().coerceIn(25, 260)
        } else 0
        val rrMean = if (cleanRrMm.isNotEmpty()) cleanRrMm.average() else 20.0
        val rrStd = if (cleanRrMm.size >= 2) sqrt(cleanRrMm.map { (it - rrMean) * (it - rrMean) }.average()) else 0.0
        val rrCvPercent = if (rrMean > 0.1) round1((rrStd / rrMean) * 100.0) else 0.0
        val isRegular = cleanRrMm.size < 2 || rrCvPercent < 12.0
        val rrMs = if (heartRateBpm > 0) 60000.0 / heartRateBpm else 850.0

        val qrsList = ArrayList<Double>()
        val qrsNetList = ArrayList<Double>()
        val qrsInteriorNetList = ArrayList<Double>()
        val qrsMaxPosList = ArrayList<Double>()
        val qrsMinNegList = ArrayList<Double>()
        val stList = ArrayList<Double>()
        val stShapeVotes = ArrayList<String>()
        val prList = ArrayList<Double>()
        val pAmpList = ArrayList<Double>()
        val pPolarityVotes = ArrayList<Int>()
        val pWinBiphasicList = ArrayList<Double>()
        val qtList = ArrayList<Double>()
        val tToRList = ArrayList<Double>()
        val tAmpList = ArrayList<Double>()
        val tSignedList = ArrayList<Double>()
        var pDetected = 0; var pInspected = 0; var rPrimeVotes = 0; var pvcCount = 0; var pacCount = 0
        var pacerSpikeCount = 0; var deltaWaveVotes = 0; var pathQCount = 0
        val residual = signalMm.copyOf()
        val residualMask = BooleanArray(w) { x -> x in activeStart until activeEnd }

        for (i in peakCols.indices) {
            val pk = peakCols[i]
            val absR = abs(signalMm[pk]).toDouble()
            if (absR < 1.1) continue
            val d = delineateQrs(signalMm, pk)
            val qrsVal = ((d.right - d.left) * msPerPx).coerceIn(45.0, 240.0)
            qrsList.add(qrsVal)
            qrsNetList.add(d.netMm)
            qrsMaxPosList.add(d.maxPosMm)
            qrsMinNegList.add(d.minNegMm)
            val isInteriorBeat = !isMultiLeadCell || (pk >= w * 0.05 && pk <= w * 0.95)
            if (isInteriorBeat) qrsInteriorNetList.add(d.netMm)
            if (d.terminalRPrime && isInteriorBeat) rPrimeVotes++

            for (k in max(0, d.left - (0.01 * safeSpeed * pxPerMmX).roundToInt())..min(w - 1, d.right + (0.015 * safeSpeed * pxPerMmX).roundToInt())) {
                residual[k] = 0f
                residualMask[k] = false
            }
            if (i >= 1 && heartRateBpm > 0 && rawRrMm.size >= 2) {
                val prevRrMs = (pk - peakCols[i - 1]) * msPerPx
                if (prevRrMs < rrMs * 0.78) {
                    if (qrsVal >= 120.0 && signalMm[pk] * dominantPolarity < 0f) pvcCount++
                    else if (qrsVal < 118.0) pacCount++
                }
            }

            val ancPr = if (d.left - activeStart >= minAnchorMarginPx) findQuietBaseline(d.left) else null
            if (ancPr != null && !hasFallbackPrRef) {
                fallbackInteriorPrRefMm = ancPr.y
                hasFallbackPrRef = true
            }
            val prRefMm = ancPr?.y ?: if (hasFallbackPrRef) fallbackInteriorPrRefMm else 0.0

            // v3.3.1 Physical Detector 1: Pacemaker Spike (quiet baseline + interior beat)
            if (!looksChaotic && isInteriorBeat) {
                val edgePad = max(4, ((activeEnd - activeStart) * 0.04).roundToInt())
                val spStart = max(activeStart + edgePad, d.left - (0.055 * safeSpeed * pxPerMmX).roundToInt())
                val spEnd = min(activeEnd - edgePad, d.left + (0.004 * safeSpeed * pxPerMmX).roundToInt())
                val halfSpan = max(2, (0.012 * safeSpeed * pxPerMmX).roundToInt())
                val minDistToPk = max(4, (0.022 * safeSpeed * pxPerMmX).roundToInt())
                var beatHasSpike = false
                for (k in spStart..spEnd) {
                    if (abs(k - pk) < minDistToPk) continue
                    val amp = abs(signalMm[k].toDouble() - prRefMm)
                    if (amp < 2.8) continue
                    val aL = abs(signalMm[k - 1].toDouble() - prRefMm)
                    val aR = abs(signalMm[k + 1].toDouble() - prRefMm)
                    if (amp > aL && amp >= aR) {
                        val leftDrop = abs(signalMm[max(activeStart, k - halfSpan)].toDouble() - prRefMm)
                        val rightDrop = abs(signalMm[min(activeEnd - 1, k + halfSpan)].toDouble() - prRefMm)
                        if (leftDrop <= amp * 0.28 && rightDrop <= amp * 0.28) {
                            val qLo = max(activeStart + 1, k - halfSpan * 3)
                            val qHi = max(qLo, k - halfSpan - 1)
                            var jitterSum = 0.0
                            var jitterCnt = 0
                            for (j in qLo until qHi) {
                                jitterSum += abs(signalMm[j + 1].toDouble() - signalMm[j].toDouble())
                                jitterCnt++
                            }
                            val avgJitter = if (jitterCnt > 0) jitterSum / jitterCnt.toDouble() else 0.0
                            if (avgJitter <= 0.55) {
                                beatHasSpike = true
                                break
                            }
                        }
                    }
                }
                if (beatHasSpike) pacerSpikeCount++
            }

            // v2.9.6 Physical Detector 2: WPW Delta Wave Slurred Upstroke (adaptive initSpan)
            if (!looksChaotic && qrsVal >= 102.0 && signalMm[pk].toDouble() - prRefMm >= 2.5) {
                val riseSpan = pk - d.left
                val initSpan = min(max(2, (0.035 * safeSpeed * pxPerMmX).roundToInt()), max(2, (riseSpan * 0.45).toInt()))
                if (riseSpan >= initSpan + 2) {
                    val initRise = (signalMm[d.left + initSpan] - signalMm[d.left]).toDouble()
                    val initSlope = initRise / initSpan.toDouble()
                    var maxUpSlope = 0.0
                    for (k in (d.left + initSpan) until pk) {
                        val sl = (signalMm[k + 1] - signalMm[k]).toDouble()
                        if (sl > maxUpSlope) maxUpSlope = sl
                    }
                    if (initRise >= 0.8 && maxUpSlope > 0.35 && initSlope > 0.04 && initSlope / maxUpSlope <= 0.55) {
                        deltaWaveVotes++
                    }
                }
            }

            // v2.9.6 Physical Detector 3: Pathological Q-Wave
            if (!looksChaotic && d.maxPosMm >= 2.0 && pk > d.left + 2) {
                var qDepth = 0.0; var qCols = 0
                for (k in d.left until pk) {
                    val diff = signalMm[k].toDouble() - prRefMm
                    if (diff <= -0.35) {
                        qCols++
                        if (-diff > qDepth) qDepth = -diff
                    } else if (qCols > 0) {
                        break
                    }
                }
                val qWidthMs = qCols * msPerPx
                if (qWidthMs >= 36.0 && qDepth >= 1.5 && qDepth >= d.maxPosMm * 0.25) {
                    pathQCount++
                }
            }

            val jSearchEnd = min(activeEnd - 1, d.right + (0.015 * safeSpeed * pxPerMmX).roundToInt())
            var jPoint = d.right
            var minSl = Float.MAX_VALUE
            for (k in d.right..jSearchEnd) {
                val sl = if (k in 1 until w - 1) abs(signalMm[k + 1] - signalMm[k - 1]) * 0.5f else 0f
                if (sl < minSl) {
                    minSl = sl
                    jPoint = k
                }
            }

            val nextPk = if (i + 1 < peakCols.size) peakCols[i + 1] - (0.08 * safeSpeed * pxPerMmX).roundToInt() else activeEnd - 1
            val tWinStart = min(activeEnd - 2, jPoint + max(2, (0.045 * safeSpeed * pxPerMmX).roundToInt()))
            val maxTWMs = min(620.0, rrMs * 0.68)
            val tWinEnd = min(nextPk, min(activeEnd - 1, d.left + ((maxTWMs / 1000.0) * safeSpeed * pxPerMmX).roundToInt()))
            var bestTX = -1; var bestTAmp = 0.0; var bestTSigned = 0.0
            if (tWinEnd - tWinStart >= 5) {
                for (k in tWinStart..tWinEnd) {
                    val diff = signalMm[k].toDouble() - prRefMm
                    if (abs(diff) > bestTAmp) {
                        bestTAmp = abs(diff)
                        bestTSigned = diff
                        bestTX = k
                    }
                }
            }

            val jtMs = if (bestTX > jPoint) (bestTX - jPoint) * msPerPx else 180.0
            val stOffsetMs = min(20.0, jtMs * 0.14).coerceIn(12.0, 20.0)
            var stIdx = min(activeEnd - 1, jPoint + ((stOffsetMs / 1000.0) * safeSpeed * pxPerMmX).roundToInt())
            if (bestTX > jPoint + 3) {
                stIdx = min(stIdx, max(jPoint + 1, bestTX - (0.065 * safeSpeed * pxPerMmX).roundToInt()))
            }
            val stAvgEnd = min(activeEnd - 1, stIdx + max(1, (0.012 * safeSpeed * pxPerMmX).roundToInt()))
            var stSum = 0.0; var stCnt = 0
            for (k in stIdx..stAvgEnd) {
                stSum += signalMm[k].toDouble() - prRefMm
                stCnt++
            }
            val stMm = if (stCnt > 0) (stSum / stCnt).coerceIn(-8.0, 10.0) else 0.0
            stList.add(stMm)

            if (stMm >= 1.0 && bestTX > jPoint + 6) {
                val midX = (jPoint + bestTX) / 2
                val chordMid = (signalMm[jPoint] + signalMm[bestTX]) * 0.5
                val bow = signalMm[midX] - chordMid
                stShapeVotes.add(when {
                    bow >= 0.22 -> "convex"
                    bow <= -0.18 -> "concave"
                    else -> "flat"
                })
            }

            if (bestTX > tWinStart && bestTAmp >= 0.45 && tWinEnd - bestTX >= 3) {
                tToRList.add(bestTAmp / absR)
                tAmpList.add(bestTAmp)
                tSignedList.add(bestTSigned)
                val tSign = if (bestTSigned >= 0) 1.0 else -1.0
                val slopeEnd = min(tWinEnd, bestTX + (0.18 * safeSpeed * pxPerMmX).roundToInt())
                var maxDown = 0.0; var slopeX = bestTX + 1
                for (k in (bestTX + 1) until slopeEnd) {
                    val sl = -(signalMm[k + 1] - signalMm[k - 1]) * 0.5 * tSign
                    if (sl > maxDown) {
                        maxDown = sl
                        slopeX = k
                    }
                }
                var tEndX = bestTX + (0.08 * safeSpeed * pxPerMmX).roundToInt()
                if (maxDown > 0.04) {
                    val yAtSlope = (signalMm[slopeX].toDouble() - prRefMm) * tSign
                    if (yAtSlope > 0.1) {
                        tEndX = (slopeX + yAtSlope / maxDown).roundToInt().coerceIn(bestTX + 2, tWinEnd)
                    }
                }
                val nextPeakCol = if (i + 1 < peakCols.size) peakCols[i + 1] else activeEnd
                val nextPSafeStop = if (i + 1 < peakCols.size) max(bestTX + 2, nextPeakCol - (0.22 * safeSpeed * pxPerMmX).roundToInt()) else tWinEnd
                val safeTEndX = min(tEndX, nextPSafeStop)
                qtList.add(((safeTEndX - d.left) * msPerPx).coerceIn(240.0, 620.0))
            }

            val prevPeak = if (i > 0) peakCols[i - 1] else activeStart
            val tClearMs = if (heartRateBpm > 105) min(310.0, rrMs * 0.46) else min(390.0, rrMs * 0.55)
            val prevSafe = if (i > 0) prevPeak + ((tClearMs / 1000.0) * safeSpeed * pxPerMmX).roundToInt() else activeStart
            val pWinBackMs = min(330.0, max(170.0, rrMs * 0.42))
            val pWinStart = max(activeStart, max(prevSafe, d.left - ((pWinBackMs / 1000.0) * safeSpeed * pxPerMmX).roundToInt()))
            val pWinEnd = d.left - max(2, (0.032 * safeSpeed * pxPerMmX).roundToInt())
            if (pWinEnd - pWinStart >= max(5, (0.07 * safeSpeed * pxPerMmX).roundToInt())) {
                pInspected++
                var bestPX = pWinStart; var bestPAmp = 0.0; var bestPSigned = 0.0
                var beatMinDiff = 0.0; var beatMaxDiff = 0.0
                for (k in pWinStart..pWinEnd) {
                    val diff = signalMm[k].toDouble() - prRefMm
                    if (diff < beatMinDiff) beatMinDiff = diff
                    if (diff > beatMaxDiff) beatMaxDiff = diff
                    if (abs(diff) > bestPAmp) {
                        bestPAmp = abs(diff)
                        bestPSigned = diff
                        bestPX = k
                    }
                }
                val pPosMag = max(0.0, beatMaxDiff)
                val pNegMag = max(0.0, -beatMinDiff)
                pWinBiphasicList.add(min(pPosMag, pNegMag) / max(0.35, max(pPosMag, pNegMag)))
                val pHalf = max(1, (0.018 * safeSpeed * pxPerMmX).roundToInt())
                val pWidthOk = bestPAmp in 0.52..5.5 && (
                    abs(signalMm[max(pWinStart, bestPX - pHalf)].toDouble() - prRefMm) >= bestPAmp * 0.25 ||
                        abs(signalMm[min(pWinEnd, bestPX + pHalf)].toDouble() - prRefMm) >= bestPAmp * 0.25
                    )
                if (pWidthOk) {
                    pDetected++
                    pAmpList.add(bestPSigned)
                    pPolarityVotes.add(if (bestPSigned >= 0.0) 1 else -1)
                    var pOnset = bestPX
                    val pSign = if (bestPSigned >= 0.0) 1.0 else -1.0
                    val pTh = max(0.14, bestPAmp * 0.20)
                    val maxBack = ((if (bestPAmp >= 1.2) 0.080 else 0.064) * safeSpeed * pxPerMmX).roundToInt()
                    val pLim = max(pWinStart, bestPX - maxBack)
                    while (pOnset > pLim) {
                        val prevVal = (signalMm[pOnset - 1].toDouble() - prRefMm) * pSign
                        if (prevVal <= pTh) break
                        pOnset--
                    }
                    prList.add(((d.left - pOnset) * msPerPx).coerceIn(80.0, 360.0))
                }
            }
        }

        // Strict Atrial Flutter sawtooth detector (250-350/min -> 171-240 ms, >=1.15mm p2p, no flat TP segment)
        var flutterScore = 0.0
        if (!looksChaotic && w >= (1.6 * safeSpeed * pxPerMmX).roundToInt()) {
            val fMinLag = max(4, (0.171 * safeSpeed * pxPerMmX).roundToInt())
            val fMaxLag = min((w * 0.35).toInt(), (0.240 * safeSpeed * pxPerMmX).roundToInt())
            if (fMaxLag > fMinLag) {
                val resVals = ArrayList<Double>(activeEnd - activeStart)
                for (x in activeStart until activeEnd) {
                    if (residualMask[x]) resVals.add(residual[x].toDouble())
                }
                if (resVals.size >= 16) {
                    val meanRes = resVals.average()
                    val sortedRes = resVals.sorted()
                    val p05 = sortedRes[(sortedRes.size * 0.05).toInt().coerceIn(0, sortedRes.lastIndex)]
                    val p95 = sortedRes[(sortedRes.size * 0.95).toInt().coerceIn(0, sortedRes.lastIndex)]
                    val resP2pMm = p95 - p05
                    val flatCount = resVals.count { abs(it - meanRes) < 0.28 }
                    val flatFrac = flatCount.toDouble() / resVals.size.toDouble()
                    if (resP2pMm >= 1.15 && flatFrac < 0.62) {
                        for (lag in fMinLag..fMaxLag) {
                            var num = 0.0; var denA = 0.0; var denB = 0.0; var pairs = 0
                            val lim = activeEnd - lag
                            for (x in activeStart until lim) {
                                if (residualMask[x] && residualMask[x + lag]) {
                                    val a = residual[x].toDouble() - meanRes
                                    val b = residual[x + lag].toDouble() - meanRes
                                    num += a * b; denA += a * a; denB += b * b; pairs++
                                }
                            }
                            if (pairs >= max(12, ((activeEnd - activeStart) * 0.25).roundToInt()) && denA > 1.5 && denB > 1.5) {
                                val corr = num / sqrt(denA * denB)
                                if (corr > flutterScore) flutterScore = corr
                            }
                        }
                    }
                }
            }
        }
        flutterScore = round2(flutterScore.coerceIn(0.0, 1.0))

        val qrsMs = if (qrsList.isNotEmpty()) medianOf(qrsList).roundToInt() else 0
        val qrsNetSource = if (qrsInteriorNetList.isNotEmpty()) qrsInteriorNetList else qrsNetList
        val qrsNetMm = if (qrsNetSource.isNotEmpty()) round1(medianOf(qrsNetSource)) else 0.0
        val qrsMaxPosMm = if (qrsMaxPosList.isNotEmpty()) round1(medianOf(qrsMaxPosList)) else 0.0
        val qrsMinNegMm = if (qrsMinNegList.isNotEmpty()) round1(medianOf(qrsMinNegList)) else 0.0
        val hasTerminalRPrime = peakCols.isNotEmpty() && rPrimeVotes >= ceil(peakCols.size * 0.5).toInt()
        val stDeviationMm = if (stList.isNotEmpty()) round1(medianOf(stList)) else 0.0
        val cCnt = stShapeVotes.count { it == "convex" }
        val vCnt = stShapeVotes.count { it == "concave" }
        val stShape = when {
            stDeviationMm < 1.0 -> "flat"
            cCnt > vCnt -> "convex"
            vCnt > cCnt -> "concave"
            else -> "flat"
        }
        val rawPRatio = if (pInspected > 0) pDetected.toDouble() / pInspected.toDouble() else 0.0
        val posVotes = pPolarityVotes.count { it > 0 }
        val negVotes = pPolarityVotes.size - posVotes
        val pPolarityOk = pPolarityVotes.size <= 1 || max(posVotes, negVotes).toDouble() / pPolarityVotes.size >= 0.72
        var prVarMs = 0.0
        if (!clippedEdge && prList.size >= 2) {
            var trimmed: List<Double> = prList
            if (prList.size >= 4) {
                val sortedPr = prList.sorted()
                val medPr = sortedPr[sortedPr.size / 2]
                var worstIdx = 0; var worstDist = -1.0
                for (k in sortedPr.indices) {
                    val dist = abs(sortedPr[k] - medPr)
                    if (dist > worstDist) { worstDist = dist; worstIdx = k }
                }
                if (worstDist >= 45.0) {
                    trimmed = sortedPr.filterIndexed { idx, _ -> idx != worstIdx }
                }
            }
            val m = trimmed.average()
            prVarMs = round1(sqrt(trimmed.map { (it - m) * (it - m) }.average()))
        }
        val medPAmpAbs = if (pAmpList.isNotEmpty()) abs(medianOf(pAmpList)) else 0.0
        val medPBiphasic = if (pWinBiphasicList.isNotEmpty()) medianOf(pWinBiphasicList) else 0.0
        val isConsistentTallP = pPolarityOk && rawPRatio >= 0.78 && medPAmpAbs in 1.1..3.6 && medPBiphasic < 0.18
        val fWavePolluted = !isRegular && (!pPolarityOk || medPAmpAbs > 3.8 || medPBiphasic >= 0.18 || (!isConsistentTallP && (prVarMs >= 22.0 || rrCvPercent >= 15.0)))
        val pWaveRatio = round2(if (fWavePolluted) min(rawPRatio, 0.30) else rawPRatio)
        var pAmpMm = if (!clippedEdge && !fWavePolluted && pAmpList.isNotEmpty()) round1(medianOf(pAmpList)) else 0.0
        var prMs = if (!clippedEdge && !fWavePolluted && prList.isNotEmpty()) medianOf(prList).roundToInt() else 0
        if (isRegular && heartRateBpm in 1..117 && pWaveRatio >= 0.60 && pPolarityOk && prMs in 115..220 && prVarMs < 22.0 && flutterScore < 0.85) {
            flutterScore = 0.0
        }
        var qtMs = if (!clippedEdge && qtList.isNotEmpty()) medianOf(qtList).roundToInt() else 0
        val rrSec = if (heartRateBpm > 0) 60.0 / heartRateBpm else 0.0
        var qtcMs = if (!clippedEdge && qtMs > 0 && rrSec > 0.23) (qtMs / sqrt(rrSec)).roundToInt().coerceIn(290, 680) else 0
        var qtcFMs = if (!clippedEdge && qtMs > 0 && rrSec > 0.23) (qtMs / cbrt(rrSec)).roundToInt().coerceIn(290, 660) else 0
        val tToRRatio = if (tToRList.isNotEmpty()) round2(medianOf(tToRList)) else 0.0
        val tAmpMm = if (tAmpList.isNotEmpty()) round1(medianOf(tAmpList)) else 0.0
        val tSignedMm = if (tSignedList.isNotEmpty()) round1(medianOf(tSignedList)) else 0.0
        val hasPacerSpikesOut = peakCols.size >= 3 && pacerSpikeCount >= 2 && pacerSpikeCount >= peakCols.size * 0.60
        val hasDeltaWaveOut = !isTorsades && !isVfib && prMs in 1..122 && qrsMs >= 104 && isRegular && pWaveRatio >= 0.55 && deltaWaveVotes >= max(1, ceil(qrsList.size * 0.4).toInt())
        var hasPathologicalQOut = !isTorsades && !isVfib && qrsList.isNotEmpty() && pathQCount >= max(1, ceil(qrsList.size * 0.5).toInt())

        val scoreMap = mutableMapOf<String, Int>()
        fun bump(id: String, pts: Int) { scoreMap[id] = (scoreMap[id] ?: 0) + pts }
        val isV1 = leadNameHint == "V1" || leadNameHint == "V2"
        val isV6OrI = leadNameHint == "V5" || leadNameHint == "V6" || leadNameHint == "I" || leadNameHint == "aVL"
        val isInfLead = leadNameHint == "II" || leadNameHint == "III" || leadNameHint == "aVF" || leadNameHint == "Rhythm II"
        val clearSinusTachyBbb = isRegular && pPolarityOk && pWaveRatio >= 0.72 &&
            prMs in 110..240 && prVarMs < 20.0 && heartRateBpm < 165
        val looksMonomorphicVtach = !isTorsades && !isVfib && !clearSinusTachyBbb && heartRateBpm >= 135 && isRegular &&
            (qrsMs >= 120 || (qrsMs >= 105 && flatBaselineFrac < 0.30 && (p2pPx / vertPxMm) >= 5.0))
        val suppressMetrics = isTorsades || isVfib
        var outHr = heartRateBpm
        var outQrsMs = qrsMs
        var outStDeviationMm = stDeviationMm
        var outPWaveRatio = pWaveRatio
        if (suppressMetrics) {
            outHr = 0; outQrsMs = 0; outStDeviationMm = 0.0; outPWaveRatio = 0.0
            pAmpMm = 0.0; prMs = 0; prVarMs = 0.0; qtMs = 0; qtcMs = 0; qtcFMs = 0
            hasPathologicalQOut = false
        } else if (looksMonomorphicVtach) {
            prMs = 0; prVarMs = 0.0
            hasPathologicalQOut = false
        }

        if (isTorsades) {
            bump("torsades", 92); bump("vfib", 52)
        } else if (isVfib) {
            bump("vfib", 92); bump("torsades", 45)
        } else {
            if (outHr in 60..100 && isRegular && outPWaveRatio >= 0.65 && outQrsMs in 1..119 && prMs in 115..205 && abs(outStDeviationMm) < 1.2) bump("nsr", 82)
            if (looksMonomorphicVtach) {
                bump("vtach", 92)
                bump("svt", 48)
            } else {
                val isFlutterRate = abs(outHr - 150) <= 12 || abs(outHr - 100) <= 8 || abs(outHr - 75) <= 8
                val flutterStrong = flutterScore >= 0.50 && outQrsMs < 120 &&
                    (isFlutterRate || outHr >= 135 || (outPWaveRatio < 0.55 && prVarMs > 25.0) || flutterScore >= 0.78)
                if (flutterScore >= 0.44 && outQrsMs < 120 &&
                    !(isRegular && pPolarityOk && outPWaveRatio >= 0.65 && outHr < 118 && !isFlutterRate && flutterScore < 0.78) &&
                    (isFlutterRate || outPWaveRatio < 0.62 || flutterStrong)
                ) {
                    bump("aflutter", if (flutterStrong) 94 else 80 + if (isFlutterRate) 10 else 0)
                }
                val isChbSingle = outHr in 1..44 && isRegular && (prVarMs >= 32.0 || (rawPRatio >= 0.35 && prMs == 0) || (outQrsMs >= 120 && prVarMs >= 25.0))
                if (isChbSingle) {
                    bump("av_block_3", 92)
                    prMs = 0
                }
                if (outHr > 100 && isRegular && outPWaveRatio >= 0.55 && outQrsMs < 120 && !flutterStrong) bump("sinus_tachy", 76)
                if (outHr in 1..59 && isRegular && outPWaveRatio >= 0.55 && outQrsMs < 120 && !isChbSingle) bump("sinus_brady", 78)
                if (!isRegular && outPWaveRatio < 0.45 && outQrsMs < 120 && rrCvPercent >= 10.0) bump("afib", 86)
                val hasDroppedBeatGap = rawRrMm.any { it >= prelimMedRr * 1.65 }
                val isMobitz1 = !isRegular && pPolarityOk && outPWaveRatio >= 0.50 && prVarMs >= 24.0
                val isMobitz2 = !isRegular && pPolarityOk && outPWaveRatio >= 0.50 && prVarMs < 24.0 && hasDroppedBeatGap
                if (isMobitz1) bump("av_block_2_mobitz1", 84)
                if (isMobitz2) bump("av_block_2_mobitz2", 82)
                if (!isRegular && outPWaveRatio >= 0.65 && prVarMs < 24.0 && outQrsMs < 120 && !isMobitz1 && !isMobitz2) bump("sinus_arrhythmia", 68)
                if (outHr >= 145 && isRegular && outPWaveRatio < 0.45 && outQrsMs < 120 && flutterScore < 0.42) bump("svt", 76)
                if (prMs > 205 && isRegular && outPWaveRatio >= 0.55 && !flutterStrong && !isChbSingle) bump("av_block_1", 82)
                if (pvcCount >= 1) bump("pvc", 68)
                if (pacCount >= 1 && !scoreMap.containsKey("afib") && !isMobitz1 && !isMobitz2) bump("pac", 64)
            }
            if (!looksMonomorphicVtach && outQrsMs >= 120 && outHr in 1..164) {
                if (isV1 && hasTerminalRPrime) bump("rbbb", 80)
                else if (isV1 && qrsNetMm < -1.0) bump("lbbb", 80)
                else if (isV6OrI && qrsNetMm > 1.5) bump("lbbb", 60)
                else { bump("rbbb", 52); bump("lbbb", 52) }
            }
            val hasDeltaWaveIn = !looksMonomorphicVtach && prMs in 1..122 && outQrsMs >= 104 && isRegular && outPWaveRatio >= 0.55 && deltaWaveVotes >= max(1, ceil(qrsList.size * 0.4).toInt())
            if (hasDeltaWaveIn) bump("wpw", 84)
            else if (!looksMonomorphicVtach && prMs in 1..117 && outQrsMs >= 108 && isRegular && outPWaveRatio >= 0.6) bump("wpw", 70)
            val singleLooksLbbb = !looksMonomorphicVtach && outQrsMs >= 120 && isV1 && qrsNetMm < -1.0 && !hasTerminalRPrime
            val singleSgarbossaRatio = if (singleLooksLbbb && qrsMinNegMm < -1.0) outStDeviationMm / abs(qrsMinNegMm) else 0.0
            val stElevThresh = if (isV1) 2.0 else 1.0
            if (!looksMonomorphicVtach) {
                if (outStDeviationMm >= stElevThresh && (!singleLooksLbbb || singleSgarbossaRatio > 0.25)) {
                    if (isInfLead) bump("stemi_inferior", 78) else bump("stemi_anterior", 74)
                    if (stShape == "concave" && outStDeviationMm < 2.5) bump("pericarditis", 58)
                } else if (outStDeviationMm <= -1.0 && !singleLooksLbbb) {
                    bump("hypokalemia", 52)
                }
                if (tToRRatio >= 0.64 && tAmpMm >= 4.0 && pAmpMm < 2.4 && !singleLooksLbbb) {
                    bump("hyperkalemia", if (outQrsMs >= 120 && pAmpMm < 1.8 && tAmpMm >= 4.5) 78 else 72)
                }
                if (qtcFMs >= 480 && outQrsMs < 120 && !scoreMap.containsKey("afib") && !scoreMap.containsKey("stemi_anterior") && !scoreMap.containsKey("stemi_inferior")) {
                    bump("torsades", 58)
                }
            }
            if (scoreMap.isEmpty()) bump("nsr", 25)
        }

        // v2.9.5 Dual-Head Offline Neural + 100 Hz Spectral Fusion Layer (Head A: 24 Canonical Classes)
        val maxRrRatio = if (rawRrMm.isNotEmpty() && prelimMedRr > 0.0) (rawRrMm.maxOrNull() ?: prelimMedRr) / prelimMedRr else 1.0
        val signal100HzMv = EcgNeuralClassifier.resampleTo100HzMv(signalMm, activeStart, activeEnd, pxPerMmX, safeSpeed)
        val spectral = EcgNeuralClassifier.extractSpectralFeatures(signal100HzMv)
        val v1DeepNeg = if (isV1 && qrsNetMm < -1.5) min(1.0, abs(qrsNetMm) / 8.0) else 0.0
        val neuralPred = EcgNeuralClassifier.predict(
            heartRateBpm = outHr,
            rrCvPercent = rrCvPercent,
            pWaveRatio = outPWaveRatio,
            prMs = prMs,
            qrsMs = outQrsMs,
            qtcFMs = qtcFMs,
            stDeviationMm = outStDeviationMm,
            stConvex = stShape == "convex",
            stConcave = stShape == "concave",
            tToRRatio = tToRRatio,
            tAmpMm = tSignedMm,
            flutterScore = flutterScore,
            flatBaselineFrac = flatBaselineFrac,
            crestFactor = spectral.crestFactor,
            spindleRatio = spindleRatio,
            zcrHz = zcrHz,
            band2to4Ratio = spectral.band2to4Ratio,
            band4to6Ratio = spectral.band4to6Ratio,
            spectralEntropy = spectral.spectralEntropy,
            v1DeepNeg = v1DeepNeg,
            hasTerminalRPrime = hasTerminalRPrime,
            isInferiorLead = isInfLead,
            maxRrRatio = maxRrRatio,
            prVarMs = prVarMs,
            pvcCount = pvcCount,
            pacCount = pacCount
        )
        // v3.4.8: Isolate synthetic Head A so it cannot override confident deterministic DSP classifications;
        // only permitted as a low-weight tie-breaker (+8 max) when deterministic DSP has no confident match (< 60).
        val maxDspScore = scoreMap.values.maxOrNull() ?: 0
        if (!isTorsades && !isVfib && maxDspScore < 60 && neuralPred.topProb >= 0.70) {
            val nc = neuralPred.topClass
            val blockedBySafety =
                (nc == "sinus_brady" && outHr >= 60) ||
                (nc == "sinus_tachy" && (outHr <= 100 || scoreMap.containsKey("aflutter"))) ||
                (nc == "nsr" && (outHr < 60 || outHr > 100)) ||
                (nc == "vtach" && (outQrsMs < 105 || outHr < 130 || clearSinusTachyBbb)) ||
                (nc == "wpw" && (prMs <= 0 || prMs >= 120)) ||
                (nc == "av_block_1" && (prMs <= 205 || scoreMap.containsKey("aflutter"))) ||
                (nc == "afib" && (isRegular || scoreMap.containsKey("av_block_2_mobitz1") || scoreMap.containsKey("av_block_2_mobitz2"))) ||
                (nc == "pvc" && pvcCount < 1) ||
                (nc == "pac" && (pacCount < 1 || scoreMap.containsKey("afib"))) ||
                (nc == "hypokalemia" && (outStDeviationMm > -0.8 || looksMonomorphicVtach)) ||
                (nc == "torsades" && (looksMonomorphicVtach || qtcFMs < 480 || outQrsMs >= 120)) ||
                (scoreMap.containsKey("vtach") && (nc == "sinus_tachy" || nc == "stemi_anterior" || nc == "stemi_inferior" || nc == "hypokalemia" || nc == "torsades")) ||
                (outQrsMs >= 120 && isV1 && qrsNetMm < -1.5 && (nc == "rbbb" || nc == "stemi_anterior"))
            if (!blockedBySafety) {
                bump(neuralPred.topClass, (neuralPred.topProb * 8.0).roundToInt())
            }
        }

        val ranked = scoreMap.entries.sortedByDescending { it.value }.take(3)
        val suspectedPatterns = ranked.map { it.key }
        val differentialScores = ranked.map { (id, s) ->
            val tier = when {
                s >= 70 -> "strong"
                s >= 48 -> "consider"
                else -> "rule_out"
            }
            DifferentialItem(id, s.coerceIn(10, 95), tier)
        }

        var quality = 20
        if (grid2DLocked) quality += 30 else if (gridCalibrated) quality += 20
        if (activeCols > w * 0.65) quality += 20 else if (activeCols > w * 0.38) quality += 12
        if (peakCols.size >= 4 || looksChaotic) quality += 20 else if (peakCols.size >= 2) quality += 10
        if (leftPulse.found || rightPulse.found) quality += 10
        if (clippedEdge) quality = min(quality, 45)
        quality = quality.coerceIn(15, 98)

        val findingsEn = ArrayList<String>()
        val findingsAr = ArrayList<String>()
        if (clippedEdge) {
            findingsEn.add("Clipped Lead: Waveform contacts the crop border — PR/QTc suppressed.")
            findingsAr.add("تنبيه: الإشارة ملامسة لحافة القص — تم إخفاء PR/QTc غير الموثوقين.")
        }
        findingsEn.add(
            when {
                grid2DLocked -> "2D Grid Locked (X: ${round1(pxPerMmX)} px/mm, Y: ${round1(pxPerMmY)} px/mm • ~${round1(durationSec)} s • $detectedGain mm/mV)."
                gridCalibrated -> "Grid Locked (${round1(pxPerMmX)} px/mm • ~${round1(durationSec)} s • $detectedGain mm/mV)."
                else -> "Estimated scale (${round1(pxPerMmX)} px/mm • $safeSpeed mm/s)."
            }
        )
        findingsAr.add(if (gridCalibrated) "تم قفل مقياس الشبكة بنجاح." else "تم استخدام مقياس تقديري للشبكة.")
        if (isTorsades) findingsEn.add("Polymorphic undulating sinusoidal activity — evaluate urgently for Torsades de Pointes.")
        else if (isVfib) findingsEn.add("Chaotic irregular oscillation without discrete QRS — evaluate urgently for V-Fib.")
        else if (outHr > 0) {
            val lbl = when { outHr > 100 -> "Tachycardia"; outHr < 60 -> "Bradycardia"; else -> "Normal rate" }
            findingsEn.add("$lbl (~$outHr bpm) • ${if (isRegular) "Regular" else "Irregular"} R-R (CV $rrCvPercent%).")
            findingsAr.add("المعدل ~$outHr نبضة/دقيقة (${if (isRegular) "منتظم" else "غير منتظم"}، CV $rrCvPercent%).")
        }
        if (pInspected > 0 && !looksChaotic && !looksMonomorphicVtach) {
            findingsEn.add("P-wave presence: ${(outPWaveRatio * 100).roundToInt()}%${if (prMs > 0) " • PR ~$prMs ms" else ""}${if (flutterScore >= 0.36) " • Sawtooth F-wave $flutterScore" else ""}.")
        }
        if (outQrsMs > 0 && !looksChaotic) {
            val qrsTag = if (looksMonomorphicVtach) "Wide — VTach suspect" else if (outQrsMs >= 120) "Wide" else "Narrow"
            findingsEn.add("QRS ~$outQrsMs ms ($qrsTag)${if (qtcFMs > 0) " • QTcF ~$qtcFMs ms (Bazett $qtcMs ms)" else ""}.")
        }
        if (!looksChaotic) {
            findingsEn.add("ST (J+20ms): ${if (outStDeviationMm >= 0) "+" else ""}$outStDeviationMm mm${if (outStDeviationMm >= 1.0) " ($stShape)" else ""}.")
            if (hasPacerSpikesOut) findingsEn.add("Pacemaker spikes detected ($pacerSpikeCount/${peakCols.size} beats) — evaluate Paced Rhythm.")
            if (hasDeltaWaveOut) findingsEn.add("Slurred QRS initial upstroke (Delta wave) with short PR — classic WPW pre-excitation.")
            if (hasPathologicalQOut) findingsEn.add("Pathological Q-wave morphology (>=40 ms, >=25% R depth) — correlate for prior/old MI.")
        }

        val outPoints = min(w, 900)
        val samplesMmY = DoubleArray(outPoints) { i ->
            val bStart = ((i.toLong() * w) / outPoints).toInt().coerceIn(0, w - 1)
            val bEnd = max(bStart, (((i + 1).toLong() * w) / outPoints).toInt() - 1).coerceIn(bStart, w - 1)
            var bestV = signalMm[bStart]
            var bestA = abs(bestV)
            for (k in bStart..bEnd) {
                val a = abs(signalMm[k])
                if (a > bestA) { bestA = a; bestV = signalMm[k] }
            }
            round2(bestV.toDouble())
        }

        return SignalOutput(
            ok = true,
            widthMm = round1(widthMm),
            durationSec = round1(durationSec),
            paperSpeedMmPerSec = safeSpeed,
            gridCalibrated = gridCalibrated,
            grid2DLocked = grid2DLocked,
            clippedEdge = clippedEdge,
            pxPerMm = round1(pxPerMmX),
            pxPerMmY = round1(pxPerMmY),
            detectedGainMmPerMv = detectedGain,
            heartRateBpm = outHr,
            isRegular = isRegular,
            rrCvPercent = rrCvPercent,
            pWaveRatio = outPWaveRatio,
            pAmpMm = pAmpMm,
            prMs = prMs,
            prVarMs = prVarMs,
            qrsMs = outQrsMs,
            qrsNetMm = qrsNetMm,
            qrsMaxPosMm = qrsMaxPosMm,
            qrsMinNegMm = qrsMinNegMm,
            hasTerminalRPrime = hasTerminalRPrime,
            qtMs = qtMs,
            qtcMs = qtcMs,
            qtcFMs = qtcFMs,
            tToRRatio = tToRRatio,
            tAmpMm = tSignedMm,
            stDeviationMm = outStDeviationMm,
            stShape = stShape,
            flutterScore = flutterScore,
            pvcCount = pvcCount,
            pacCount = pacCount,
            pacerSpikeCount = pacerSpikeCount,
            hasPacerSpikes = hasPacerSpikesOut,
            hasDeltaWave = hasDeltaWaveOut,
            hasPathologicalQ = hasPathologicalQOut,
            suppressMetrics = suppressMetrics,
            signal100HzMv = signal100HzMv,
            rPeaksCount = peakCols.size,
            rPeaksCol = peakCols,
            rPeaksMm = rPeaksMm,
            samplesMmY = samplesMmY,
            smoothTraceY = smoothY,
            findingsAr = findingsAr,
            findingsEn = findingsEn,
            suspectedPatterns = suspectedPatterns,
            differentialScores = differentialScores,
            signalQualityPercent = quality
        )
    }

    private fun makeError(msg: String, widthMm: Double, durationSec: Double, speed: Double): SignalOutput = SignalOutput(
        ok = false, error = msg, widthMm = round1(widthMm), durationSec = round1(durationSec), paperSpeedMmPerSec = speed,
        gridCalibrated = false, grid2DLocked = false, clippedEdge = false, pxPerMm = 0.0, pxPerMmY = 0.0,
        detectedGainMmPerMv = 10, heartRateBpm = 0, isRegular = true, rrCvPercent = 0.0, pWaveRatio = 0.0, pAmpMm = 0.0,
        prMs = 0, prVarMs = 0.0, qrsMs = 0, qrsNetMm = 0.0, hasTerminalRPrime = false, qtMs = 0, qtcMs = 0, qtcFMs = 0,
        tToRRatio = 0.0, stDeviationMm = 0.0, stShape = "flat", flutterScore = 0.0, pvcCount = 0, pacCount = 0,
        rPeaksCount = 0, rPeaksCol = IntArray(0), rPeaksMm = DoubleArray(0), samplesMmY = DoubleArray(0),
        smoothTraceY = FloatArray(0), findingsAr = emptyList(), findingsEn = emptyList(),
        suspectedPatterns = emptyList(), differentialScores = emptyList(), signalQualityPercent = 0
    )

    fun toJsonObject(
        out: SignalOutput,
        openCvUsed: Boolean,
        bandTopRatio: Double,
        bandBottomRatio: Double,
        cropLeftRatio: Double,
        cropRightRatio: Double,
        overlayNormX: JSONArray,
        overlayNormY: JSONArray,
        rPeakNormX: JSONArray,
        rPeakNormY: JSONArray
    ): JSONObject {
        val obj = JSONObject()
        obj.put("ok", out.ok)
        obj.put("engine", "kotlin_native")
        if (!out.ok) {
            obj.put("error", out.error ?: "ECG analysis failed")
            return obj
        }
        obj.put("widthMm", out.widthMm)
        obj.put("durationSec", out.durationSec)
        obj.put("paperSpeedMmPerSec", out.paperSpeedMmPerSec)
        obj.put("gridCalibrated", out.gridCalibrated)
        obj.put("openCvUsed", openCvUsed)
        obj.put("clippedEdge", out.clippedEdge)
        obj.put("grid2DLocked", out.grid2DLocked)
        obj.put("pxPerMm", out.pxPerMm)
        obj.put("pxPerMmY", out.pxPerMmY)
        obj.put("detectedGainMmPerMv", out.detectedGainMmPerMv)
        obj.put("bandTopRatio", round2(bandTopRatio))
        obj.put("bandBottomRatio", round2(bandBottomRatio))
        obj.put("cropLeftRatio", round2(cropLeftRatio))
        obj.put("cropRightRatio", round2(cropRightRatio))
        obj.put("heartRateBpm", out.heartRateBpm)
        obj.put("isRegular", out.isRegular)
        obj.put("rrCvPercent", out.rrCvPercent)
        obj.put("pWaveRatio", out.pWaveRatio)
        obj.put("pAmpMm", out.pAmpMm)
        obj.put("prMs", out.prMs)
        obj.put("prVarMs", out.prVarMs)
        obj.put("qrsMs", out.qrsMs)
        obj.put("qrsNetMm", out.qrsNetMm)
        obj.put("qrsMaxPosMm", out.qrsMaxPosMm)
        obj.put("qrsMinNegMm", out.qrsMinNegMm)
        obj.put("hasTerminalRPrime", out.hasTerminalRPrime)
        obj.put("qtMs", out.qtMs)
        obj.put("qtcMs", out.qtcMs)
        obj.put("qtcFMs", out.qtcFMs)
        obj.put("tToRRatio", out.tToRRatio)
        obj.put("tAmpMm", out.tAmpMm)
        obj.put("stDeviationMm", out.stDeviationMm)
        obj.put("stShape", out.stShape)
        obj.put("flutterScore", out.flutterScore)
        obj.put("pvcCount", out.pvcCount)
        obj.put("pacCount", out.pacCount)
        obj.put("pacerSpikeCount", out.pacerSpikeCount)
        obj.put("hasPacerSpikes", out.hasPacerSpikes)
        obj.put("hasDeltaWave", out.hasDeltaWave)
        obj.put("hasPathologicalQ", out.hasPathologicalQ)
        obj.put("suppressMetrics", out.suppressMetrics)
        obj.put("rPeaksCount", out.rPeaksCount)
        obj.put("rPeaksMm", JSONArray().apply { for (v in out.rPeaksMm) put(v) })
        obj.put("samplesMmY", JSONArray().apply { for (v in out.samplesMmY) put(v) })
        obj.put("overlayNormX", overlayNormX)
        obj.put("overlayNormY", overlayNormY)
        obj.put("rPeakNormX", rPeakNormX)
        obj.put("rPeakNormY", rPeakNormY)
        obj.put("findingsAr", JSONArray().apply { for (s in out.findingsAr) put(s) })
        obj.put("findingsEn", JSONArray().apply { for (s in out.findingsEn) put(s) })
        obj.put("suspectedPatterns", JSONArray().apply { for (s in out.suspectedPatterns) put(s) })
        obj.put("differentialScores", JSONArray().apply {
            for (d in out.differentialScores) {
                put(JSONObject().apply {
                    put("id", d.id)
                    put("score", d.score)
                    put("tier", d.tier)
                    if (!d.label.isNullOrEmpty()) put("label", d.label)
                    if (!d.subtitle.isNullOrEmpty()) put("subtitle", d.subtitle)
                })
            }
        })
        obj.put("signalQualityPercent", out.signalQualityPercent)
        obj.put("confidencePercent", out.signalQualityPercent)
        return obj
    }

    /** Canonical PTB-XL 12-lead ordering (matches WFDB records100 & TS ecgNeuralClassifier.ts). */
    val PTBXL_LEAD_ORDER = arrayOf("I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6")
    private val PAPER_COL_GROUPS = arrayOf(
        intArrayOf(0, 1, 2),   // Col 0: I, II, III
        intArrayOf(3, 4, 5),   // Col 1: aVR, aVL, aVF
        intArrayOf(6, 7, 8),   // Col 2: V1, V2, V3
        intArrayOf(9, 10, 11)  // Col 3: V4, V5, V6
    )
    private val PAPER_COL_GROUPS_6X2 = arrayOf(
        intArrayOf(0, 1, 2, 3, 4, 5),    // Col 0: I, II, III, aVR, aVL, aVF (5s simultaneous)
        intArrayOf(6, 7, 8, 9, 10, 11)   // Col 1: V1..V6 (5s simultaneous)
    )

    private fun subtractMeanOnlyClamp(arr: FloatArray): FloatArray {
        if (arr.isEmpty()) return FloatArray(0)
        var sum = 0.0
        for (v in arr) sum += v.toDouble()
        val mean = (sum / arr.size).toFloat()
        return FloatArray(arr.size) { i -> (arr[i] - mean).coerceIn(-5.0f, 5.0f) }
    }

    private fun trimFlatEdges100Hz(raw: FloatArray): FloatArray {
        if (raw.size < 80) return raw
        var s = 0
        while (s < min(raw.size / 4, 150) && abs(raw[s]) < 1e-4f) s++
        var e = raw.size
        while (e > max(s + 40, raw.size - 150) && abs(raw[e - 1]) < 1e-4f) e--
        return if (e - s >= 40) raw.copyOfRange(s, e) else raw
    }

    private fun findColumnRPeaks100Hz(signals: List<FloatArray>): IntArray {
        if (signals.isEmpty()) return IntArray(0)
        val n = signals.minOf { it.size }
        if (n < 40) return IntArray(0)
        val energy = FloatArray(n)
        for (sig in signals) {
            for (t in 1 until n - 1) {
                val d = sig[t + 1] - sig[t - 1]
                energy[t] += d * d
            }
        }
        val win = FloatArray(n)
        for (t in 0 until n) {
            var acc = 0f; var cnt = 0
            for (k in max(0, t - 2)..min(n - 1, t + 2)) { acc += energy[k]; cnt++ }
            win[t] = acc / max(1, cnt)
        }
        val sorted = win.sortedArray()
        val p50 = sorted[(sorted.size * 0.50).toInt().coerceIn(0, sorted.lastIndex)]
        val p98 = sorted[(sorted.size * 0.98).toInt().coerceIn(0, sorted.lastIndex)]
        val thr = max(0.015f, p50 + (p98 - p50) * 0.30f)
        val minDist = 28
        val peaks = ArrayList<Int>()
        for (t in 2 until n - 2) {
            val v = win[t]
            if (v < thr) continue
            if (v >= win[t - 1] && v >= win[t + 1] && v >= win[t - 2] && v >= win[t + 2]) {
                if (peaks.isEmpty() || t - peaks.last() >= minDist) {
                    peaks.add(t)
                } else if (v > win[peaks.last()]) {
                    peaks[peaks.lastIndex] = t
                }
            }
        }
        return peaks.toIntArray()
    }

    private fun crossFadeTile1000(src: FloatArray, target: Int = 1000): FloatArray {
        val out = FloatArray(target)
        val n = src.size
        if (n == 0) return out
        if (n >= target) {
            System.arraycopy(src, 0, out, 0, target)
            return out
        }
        val xf = min(8, max(2, n / 10))
        val step = max(1, n - xf)
        var pos = 0
        var first = true
        while (pos < target) {
            val cnt = min(target, pos + n) - pos
            if (first) {
                for (i in 0 until cnt) out[pos + i] = src[i]
                first = false
            } else {
                val k = min(xf, cnt)
                for (i in 0 until k) {
                    val w = (0.5 - 0.5 * kotlin.math.cos((Math.PI * i) / max(1, k - 1))).toFloat()
                    out[pos + i] = out[pos + i] * (1f - w) + src[i] * w
                }
                for (i in k until cnt) out[pos + i] = src[i]
            }
            pos += step
        }
        return out
    }

    /**
     * Reconstructs canonical [12][1000] 100 Hz mV PTB-XL input tensor from 2.5s/5s/10s digitized leads.
     * - Exact PTB-XL channel order [I, II, III, aVR, aVL, aVF, V1..V6].
     * - Preserves physical mV amplitude (mean-centered ONLY — NEVER per-lead Z-score!).
     * - Column-synchronous median-beat alignment onto Rhythm II R-peaks with linear seam smoothing.
     */
    fun reconstruct12Lead10s100HzMv(
        leads100HzMv: Map<String, FloatArray>,
        layoutMode: String = "grid_4x3_rhythm"
    ): Array<FloatArray> {
        val target = 1000
        val cleaned = Array(12) { c ->
            val raw = leads100HzMv[PTBXL_LEAD_ORDER[c]]
            if (raw == null || raw.isEmpty()) FloatArray(0)
            else subtractMeanOnlyClamp(trimFlatEdges100Hz(raw))
        }
        val rhythmRaw = leads100HzMv["Rhythm II"]
        val fullII = if (rhythmRaw != null && rhythmRaw.size >= 400) {
            subtractMeanOnlyClamp(trimFlatEdges100Hz(rhythmRaw))
        } else {
            cleaned[1]
        }
        val refPeaks = if (fullII.size >= 40) findColumnRPeaks100Hz(listOf(fullII)) else IntArray(0)
        var allShortOk = true
        for (c in 0 until 12) {
            if (cleaned[c].isNotEmpty() && cleaned[c].size < 40) allShortOk = false
        }
        val colGroups = if (layoutMode == "grid_6x2" || layoutMode == "grid_6x2_rhythm") {
            PAPER_COL_GROUPS_6X2
        } else {
            PAPER_COL_GROUPS
        }
        val globalPeaksList = ArrayList<Int>()
        if (fullII.size >= 500 && refPeaks.size >= 3) {
            for (p in refPeaks) globalPeaksList.add(p)
        } else {
            var rrMedEst = 0
            if (refPeaks.size >= 2) {
                val rrs = (1 until refPeaks.size).map { (refPeaks[it] - refPeaks[it - 1]).toDouble() }
                rrMedEst = medianOf(rrs).roundToInt()
            } else {
                for (grp in colGroups) {
                    val sub = grp.map { cleaned[it] }.filter { it.size >= 40 }
                    val cp = findColumnRPeaks100Hz(sub)
                    if (cp.size >= 2) {
                        val rrs = (1 until cp.size).map { (cp[it] - cp[it - 1]).toDouble() }
                        rrMedEst = medianOf(rrs).roundToInt()
                        break
                    }
                }
            }
            if (rrMedEst in 35..220) {
                var t = (rrMedEst * 0.45).roundToInt()
                while (t < target - 20) {
                    globalPeaksList.add(t)
                    t += rrMedEst
                }
            }
        }
        if (!allShortOk || globalPeaksList.size < 3) {
            return Array(12) { c -> subtractMeanOnlyClamp(crossFadeTile1000(cleaned[c], target)) }
        }
        val rrsAll = (1 until globalPeaksList.size).map { (globalPeaksList[it] - globalPeaksList[it - 1]).toDouble() }
        val rrMed = medianOf(rrsAll).roundToInt().coerceIn(36, 200)
        val pre = (rrMed * 0.35).roundToInt()
        val post = rrMed - pre
        val out = Array(12) { FloatArray(target) }
        val tmpl = Array(12) { FloatArray(rrMed) }

        for (grp in colGroups) {
            val segs = grp.map { cleaned[it] }.filter { it.size >= 40 }
            if (segs.isEmpty()) continue
            val pks = findColumnRPeaks100Hz(segs)
            for (idx in grp) {
                val sig = cleaned[idx]
                if (sig.isEmpty()) continue
                if (sig.size >= target) {
                    out[idx] = subtractMeanOnlyClamp(sig.copyOfRange(0, target))
                    continue
                }
                if (sig.size >= 900) {
                    out[idx] = subtractMeanOnlyClamp(crossFadeTile1000(sig, target))
                    continue
                }
                val beats = ArrayList<FloatArray>()
                for (pk in pks) {
                    val a = pk - pre
                    val b = pk + post
                    if (a >= 0 && b <= sig.size) beats.add(sig.copyOfRange(a, b))
                }
                if (beats.isEmpty()) {
                    if (pks.isNotEmpty()) {
                        val pk = pks[pks.size / 2]
                        for (k in 0 until rrMed) {
                            val srcI = pk - pre + k
                            tmpl[idx][k] = if (srcI in sig.indices) sig[srcI] else 0f
                        }
                    } else {
                        out[idx] = subtractMeanOnlyClamp(crossFadeTile1000(sig, target))
                        continue
                    }
                } else {
                    val buf = DoubleArray(beats.size)
                    for (k in 0 until rrMed) {
                        for (b in beats.indices) buf[b] = beats[b][k].toDouble()
                        buf.sort()
                        val mid = buf.size / 2
                        tmpl[idx][k] = (if (buf.size % 2 == 1) buf[mid] else 0.5 * (buf[mid - 1] + buf[mid])).toFloat()
                    }
                }
                for (i in globalPeaksList.indices) {
                    val pk = globalPeaksList[i]
                    val leftLim = if (i == 0) 0 else (globalPeaksList[i - 1] + pk) / 2
                    val rightLim = if (i == globalPeaksList.lastIndex) target else (pk + globalPeaksList[i + 1]) / 2
                    val dstS = max(leftLim, pk - pre)
                    val dstE = min(rightLim, pk + post)
                    val srcS = pre - (pk - dstS)
                    for (t in dstS until dstE) {
                        val sk = srcS + (t - dstS)
                        if (sk in 0 until rrMed) out[idx][t] = tmpl[idx][sk]
                    }
                }
                for (i in 1 until globalPeaksList.size) {
                    val seam = (globalPeaksList[i - 1] + globalPeaksList[i]) / 2
                    if (seam in 3 until target - 3) {
                        val vL = out[idx][seam - 3]
                        val vR = out[idx][seam + 3]
                        for (k in -2..2) {
                            val f = (k + 3) / 6f
                            out[idx][seam + k] = vL + (vR - vL) * f
                        }
                    }
                }
                out[idx] = subtractMeanOnlyClamp(out[idx])
            }
        }
        if (fullII.size >= 500) {
            out[1] = if (fullII.size < target) {
                subtractMeanOnlyClamp(crossFadeTile1000(fullII, target))
            } else {
                subtractMeanOnlyClamp(fullII.copyOfRange(0, target))
            }
        }
        return out
    }
}
