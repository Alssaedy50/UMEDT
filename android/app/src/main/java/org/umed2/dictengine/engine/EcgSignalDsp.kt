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
        val tier: String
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

        val minValid = max(1.2, if (is12LeadGrid) estPxPerMm * 0.42 else w.toDouble() / maxWidthMm)
        val maxValid = min(48.0, if (is12LeadGrid) estPxPerMm * 2.35 else w.toDouble() / minWidthMm)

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
        val footSearchStart = (h * 0.84).toInt()
        var gapStart = -1
        for (y in footSearchStart until (h - 4)) {
            if (smooth[y] < maxE * 0.14f) {
                if (gapStart < 0) gapStart = y
            } else if (gapStart >= 0 && y - gapStart >= max(3, (h * 0.01).toInt())) {
                if (h - y <= h * 0.13) {
                    footerStart = gapStart
                    hasFooter = true
                }
                break
            } else {
                gapStart = -1
            }
        }

        val usableH = footerStart
        val thresh = maxE * 0.18f
        val bands = mutableListOf<Pair<Int, Int>>()
        var inBand = false
        var bStart = 0
        for (y in (h * 0.02).toInt() until usableH) {
            if (smooth[y] >= thresh) {
                if (!inBand) {
                    inBand = true
                    bStart = y
                }
            } else if (inBand) {
                if (y - bStart >= max(6, (h * 0.04).toInt())) bands.add(Pair(bStart, y))
                inBand = false
            }
        }
        if (inBand && usableH - bStart >= max(6, (h * 0.04).toInt())) bands.add(Pair(bStart, usableH))

        val aspect = w.toDouble() / max(1, h).toDouble()
        val topR = if (bands.isNotEmpty()) ((bands[0].first - h * 0.035) / h).coerceIn(0.02, 0.18) else 0.04
        val botR = ((footerStart - if (hasFooter) h * 0.01 else 0.0) / h).coerceIn(0.72, 0.96)

        return when {
            aspect >= 2.7 && bands.size <= 1 -> LayoutDetection("single", 1, topR, botR, hasFooter)
            bands.size >= 4 || aspect in 1.1..1.75 -> LayoutDetection("grid_4x3_rhythm", max(4, bands.size), topR, botR, hasFooter)
            else -> LayoutDetection("grid_4x3", max(3, bands.size), topR, botR, hasFooter)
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
        return if (bestVar > zeroVar * 1.12 && abs(bestDeg) >= 0.5) bestDeg else 0.0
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
        val signalMmRaw = FloatArray(w) { x -> (signalPx[x] / vertPxMm).toFloat().coerceIn(-16f, 22f) }

        // True rectangular Calibration Pulse detector (flat plateau ~110-320ms, steep edges, near 5/10/20 mm)
        data class CalPulse(val found: Boolean, val xMin: Int, val xMax: Int, val heightMm: Double)
        fun detectCalPulse(startX: Int, endX: Int, isRightEdge: Boolean = false): CalPulse {
            val minW = max(3, (0.09 * safeSpeed * pxPerMmX).roundToInt())
            val maxW = max(minW + 4, (0.34 * safeSpeed * pxPerMmX).roundToInt())
            val xHi = min(w - 1, endX)
            var runStart = -1
            for (x in max(1, startX)..xHi) {
                val isHigh = signalMmRaw[x] >= 3.0f
                val isLast = x == xHi
                if (isHigh) {
                    if (runStart < 0) runStart = x
                }
                if (runStart >= 0 && (!isHigh || isLast)) {
                    val runEnd = if (isHigh && isLast) x + 1 else x
                    val len = runEnd - runStart
                    if (len in minW..maxW) {
                        val iS = runStart + max(1, (len * 0.15).toInt())
                        val iE = runEnd - max(1, ceil(len * 0.15).toInt())
                        val plat = ArrayList<Double>(len)
                        for (k in iS until iE) plat.add(signalMmRaw[k].toDouble())
                        if (plat.size >= 2) {
                            val pMed = medianOf(plat)
                            var maxDev = 0.0
                            for (pv in plat) maxDev = max(maxDev, abs(pv - pMed))
                            val leftLow = if (runStart >= 2) min(signalMmRaw[runStart - 1], signalMmRaw[max(0, runStart - 2)]).toDouble() else 0.0
                            val rightLow = if (runEnd < w - 1) min(signalMmRaw[runEnd], signalMmRaw[min(w - 1, runEnd + 1)]).toDouble() else 0.0
                            val edgeOk = if (isRightEdge && isLast) (pMed - leftLow >= 2.4) else (pMed - leftLow >= 2.6 && pMed - rightLow >= 2.6)
                            if (maxDev <= max(0.95, pMed * 0.15) && edgeOk) {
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
        val leftPulse = detectCalPulse(0, min((w * 0.22).toInt(), (16.0 * pxPerMmX).roundToInt()))
        if (leftPulse.found) {
            calPulseEndCol = min((w * 0.25).toInt(), leftPulse.xMax + max(2, (0.06 * safeSpeed * pxPerMmX).roundToInt()))
            detectedGain = when {
                leftPulse.heightMm in 4.0..6.2 -> 5
                leftPulse.heightMm in 17.0..23.0 -> 20
                else -> 10
            }
        }
        val rightScanStart = max(calPulseEndCol + (10.0 * pxPerMmX).roundToInt(), w - min((w * 0.22).toInt(), (16.0 * pxPerMmX).roundToInt()))
        val rightPulse = detectCalPulse(rightScanStart, w - 1, isRightEdge = true)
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
                (signalMmRaw[x] * gainScale).coerceIn(-18f, 22f)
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

        val medAbsAll = if (peakObjs.size >= 3) medianOf(peakObjs.map { it.absVal.toDouble() }) else 2.0
        var peakColsList = if (peakObjs.size >= 3) {
            val medEn = medianOf(peakObjs.map { it.energy.toDouble() })
            peakObjs.filter { it.absVal >= medAbsAll * 0.34 && it.energy >= medEn * 0.20 }.map { it.x }
        } else peakObjs.map { it.x }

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

        data class QrsBounds(val left: Int, val right: Int, val netMm: Double, val minNegMm: Double, val terminalRPrime: Boolean)
        fun delineateQrs(sig: FloatArray, pk: Int): QrsBounds {
            val maxHalf = max(6, (0.115 * safeSpeed * pxPerMmX).roundToInt())
            val settleLen = max(2, (0.016 * safeSpeed * pxPerMmX).roundToInt())
            val minFromPk = max(2, (0.018 * safeSpeed * pxPerMmX).roundToInt())
            val isNegDominant = sig[pk] < -1.5f
            val absR = max(1.5f, abs(sig[pk]))
            val ampFloor = max(0.55f, absR * 0.10f)
            val sLo = max(activeStart + 1, pk - maxHalf)
            val sHi = min(activeEnd - 2, pk + maxHalf)
            var pkSlope = 0f
            for (k in sLo..sHi) {
                pkSlope = max(pkSlope, abs(sig[k + 1] - sig[k - 1]) * 0.5f)
            }
            val slopeFloor = max(0.16f, pkSlope * 0.13f)

            var left = pk
            var quiet = 0
            var flatPlateau = 0
            for (k in pk downTo sLo) {
                val sl = if (k in 1 until w - 1) abs(sig[k + 1] - sig[k - 1]) * 0.5f else 0f
                if (abs(sig[k]) <= ampFloor && sl <= slopeFloor) {
                    quiet++
                    if (quiet >= settleLen) {
                        left = k + quiet - 1
                        break
                    }
                } else {
                    quiet = 0
                    left = k
                }
                if (pk - k >= minFromPk && sl <= slopeFloor * 0.85f) {
                    flatPlateau++
                    if (flatPlateau >= settleLen) {
                        left = k + flatPlateau - 1
                        break
                    }
                } else {
                    flatPlateau = 0
                }
            }
            var right = pk
            quiet = 0
            flatPlateau = 0
            for (k in pk..sHi) {
                val sl = if (k in 1 until w - 1) abs(sig[k + 1] - sig[k - 1]) * 0.5f else 0f
                if (abs(sig[k]) <= ampFloor && sl <= slopeFloor) {
                    quiet++
                    if (quiet >= settleLen) {
                        right = k - quiet + 1
                        break
                    }
                } else {
                    quiet = 0
                    right = k
                }
                if (isNegDominant && k - pk >= minFromPk && sig[k] >= -ampFloor * 0.6f && sl <= pkSlope * 0.36f) {
                    right = k
                    break
                }
                if (k - pk >= minFromPk && sl <= slopeFloor * 0.85f) {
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
            return QrsBounds(left, right, netMmVal, minNeg.toDouble(), termRPrime)
        }

        // Stage 2 piecewise-linear T-P / P-R anchor baseline
        if (peakCols.size >= 2 && !looksChaotic) {
            val anchors = ArrayList<Pair<Int, Double>>()
            for (pk in peakCols) {
                val d = delineateQrs(signalMm, pk)
                val prS = max(activeStart, d.left - (0.08 * safeSpeed * pxPerMmX).roundToInt())
                val prE = max(prS + 1, d.left - (0.015 * safeSpeed * pxPerMmX).roundToInt())
                val vals = ArrayList<Double>()
                for (k in prS..min(prE, activeEnd - 1)) vals.add(signalMm[k].toDouble())
                if (vals.size >= 2) anchors.add(Pair((prS + prE) / 2, medianOf(vals)))
            }
            if (anchors.size >= 2) {
                val corrected = FloatArray(w)
                for (x in 0 until w) {
                    var baseOff = anchors.first().second
                    if (x <= anchors.first().first) baseOff = anchors.first().second
                    else if (x >= anchors.last().first) baseOff = anchors.last().second
                    else {
                        for (i in 0 until anchors.size - 1) {
                            if (x in anchors[i].first..anchors[i + 1].first) {
                                val frac = (x - anchors[i].first).toDouble() / max(1, anchors[i + 1].first - anchors[i].first).toDouble()
                                baseOff = anchors[i].second + (anchors[i + 1].second - anchors[i].second) * frac
                                break
                            }
                        }
                    }
                    corrected[x] = (signalMm[x] - baseOff.toFloat()).coerceIn(-18f, 22f)
                }
                signalMm = corrected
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
        val qrsMinNegList = ArrayList<Double>()
        val stList = ArrayList<Double>()
        val stShapeVotes = ArrayList<String>()
        val prList = ArrayList<Double>()
        val pAmpList = ArrayList<Double>()
        val pPolarityVotes = ArrayList<Int>()
        val qtList = ArrayList<Double>()
        val tToRList = ArrayList<Double>()
        val tSignedList = ArrayList<Double>()
        var pDetected = 0; var pInspected = 0; var rPrimeVotes = 0; var pvcCount = 0; var pacCount = 0
        var pacerSpikeCount = 0; var deltaWaveVotes = 0; var pathQCount = 0
        val residual = signalMm.copyOf()
        val residualMask = BooleanArray(w) { x -> x in activeStart until activeEnd }

        for (i in peakCols.indices) {
            val pk = peakCols[i]
            val absR = abs(signalMm[pk]).toDouble()
            if (absR < 1.05) continue
            val d = delineateQrs(signalMm, pk)
            val qrsVal = ((d.right - d.left) * msPerPx).coerceIn(45.0, 240.0)
            qrsList.add(qrsVal)
            qrsNetList.add(d.netMm)
            qrsMinNegList.add(d.minNegMm)
            if (d.terminalRPrime) rPrimeVotes++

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

            val prRefS = max(activeStart, d.left - (0.08 * safeSpeed * pxPerMmX).roundToInt())
            val prRefE = max(prRefS, d.left - (0.015 * safeSpeed * pxPerMmX).roundToInt())
            val prRefVals = ArrayList<Double>()
            for (k in prRefS..min(prRefE, activeEnd - 1)) prRefVals.add(signalMm[k].toDouble())
            val prRefMm = if (prRefVals.isNotEmpty()) medianOf(prRefVals) else 0.0

            // v2.9.6 Physical Detector 1: Pacemaker Spike
            if (!looksChaotic) {
                val spStart = max(activeStart + 2, d.left - (0.065 * safeSpeed * pxPerMmX).roundToInt())
                val spEnd = min(activeEnd - 3, d.left + (0.006 * safeSpeed * pxPerMmX).roundToInt())
                val halfSpan = max(2, (0.014 * safeSpeed * pxPerMmX).roundToInt())
                val minDistToPk = max(3, (0.018 * safeSpeed * pxPerMmX).roundToInt())
                var beatHasSpike = false
                for (k in spStart..spEnd) {
                    if (abs(k - pk) < minDistToPk) continue
                    val amp = abs(signalMm[k].toDouble() - prRefMm)
                    if (amp < 2.0) continue
                    val aL = abs(signalMm[k - 1].toDouble() - prRefMm)
                    val aR = abs(signalMm[k + 1].toDouble() - prRefMm)
                    if (amp > aL && amp >= aR) {
                        val leftDrop = abs(signalMm[max(activeStart, k - halfSpan)].toDouble() - prRefMm)
                        val rightDrop = abs(signalMm[min(activeEnd - 1, k + halfSpan)].toDouble() - prRefMm)
                        if (leftDrop <= amp * 0.35 && rightDrop <= amp * 0.35) {
                            beatHasSpike = true
                            break
                        }
                    }
                }
                if (beatHasSpike) pacerSpikeCount++
            }

            // v2.9.6 Physical Detector 2: WPW Delta Wave Slurred Upstroke
            if (!looksChaotic && qrsVal >= 102.0 && signalMm[pk].toDouble() - prRefMm >= 2.5) {
                val initSpan = max(2, (0.035 * safeSpeed * pxPerMmX).roundToInt())
                if (pk - d.left >= initSpan + 2) {
                    val initRise = (signalMm[d.left + initSpan] - signalMm[d.left]).toDouble()
                    val initSlope = initRise / initSpan.toDouble()
                    var maxUpSlope = 0.0
                    for (k in (d.left + initSpan) until pk) {
                        val sl = (signalMm[k + 1] - signalMm[k]).toDouble()
                        if (sl > maxUpSlope) maxUpSlope = sl
                    }
                    if (initRise >= 0.8 && maxUpSlope > 0.35 && initSlope > 0.04 && initSlope / maxUpSlope <= 0.45) {
                        deltaWaveVotes++
                    }
                }
            }

            // v2.9.6 Physical Detector 3: Pathological Q-Wave
            if (!looksChaotic && (d.netMm > 0.0 || absR >= 2.0) && pk > d.left + 2) {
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
                val rRef = max(2.0, signalMm[pk].toDouble() - prRefMm)
                if (qWidthMs >= 36.0 && qDepth >= 1.5 && qDepth >= rRef * 0.25) {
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
            if (bestTX > jPoint + 4) {
                stIdx = min(stIdx, max(jPoint + 1, bestTX - (0.075 * safeSpeed * pxPerMmX).roundToInt()))
            }
            val stAvgEnd = min(activeEnd - 1, stIdx + max(1, (0.016 * safeSpeed * pxPerMmX).roundToInt()))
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
                qtList.add(((tEndX - d.left) * msPerPx).coerceIn(240.0, 660.0))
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
                for (k in pWinStart..pWinEnd) {
                    val diff = signalMm[k].toDouble() - prRefMm
                    if (abs(diff) > bestPAmp) {
                        bestPAmp = abs(diff)
                        bestPSigned = diff
                        bestPX = k
                    }
                }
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
                    val pTh = max(0.18, bestPAmp * 0.25)
                    val maxBack = (0.08 * safeSpeed * pxPerMmX).roundToInt()
                    while (pOnset > max(pWinStart, bestPX - maxBack) && abs(signalMm[pOnset].toDouble() - prRefMm) > pTh) {
                        pOnset--
                    }
                    prList.add(((d.left - pOnset) * msPerPx).coerceIn(80.0, 360.0))
                }
            }
        }

        // Strict Atrial Flutter sawtooth detector (250-350/min -> 171-240 ms, >=1.5mm p2p, no flat TP segment)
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
        val qrsNetMm = if (qrsNetList.isNotEmpty()) round1(medianOf(qrsNetList)) else 0.0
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
        val prVarMs = if (!clippedEdge && prList.size >= 2) {
            val m = prList.average()
            round1(sqrt(prList.map { (it - m) * (it - m) }.average()))
        } else 0.0
        val fWavePolluted = !isRegular && (!pPolarityOk || prVarMs >= 28.0)
        val pWaveRatio = round2(if (fWavePolluted) min(rawPRatio, 0.30) else rawPRatio)
        val pAmpMm = if (!clippedEdge && !fWavePolluted && pAmpList.isNotEmpty()) round1(medianOf(pAmpList)) else 0.0
        val prMs = if (!clippedEdge && !fWavePolluted && prList.isNotEmpty()) medianOf(prList).roundToInt() else 0
        if (isRegular && heartRateBpm in 1..117 && pWaveRatio >= 0.60 && pPolarityOk && prMs in 115..220 && prVarMs < 22.0 && flutterScore < 0.85) {
            flutterScore = 0.0
        }
        val qtMs = if (!clippedEdge && qtList.isNotEmpty()) medianOf(qtList).roundToInt() else 0
        val rrSec = if (heartRateBpm > 0) 60.0 / heartRateBpm else 0.0
        val qtcMs = if (!clippedEdge && qtMs > 0 && rrSec > 0.23) (qtMs / sqrt(rrSec)).roundToInt().coerceIn(290, 680) else 0
        val qtcFMs = if (!clippedEdge && qtMs > 0 && rrSec > 0.23) (qtMs / cbrt(rrSec)).roundToInt().coerceIn(290, 660) else 0
        val tToRRatio = if (tToRList.isNotEmpty()) round2(medianOf(tToRList)) else 0.0

        val scoreMap = mutableMapOf<String, Int>()
        fun bump(id: String, pts: Int) { scoreMap[id] = (scoreMap[id] ?: 0) + pts }
        val isV1 = leadNameHint == "V1" || leadNameHint == "V2"
        val isV6OrI = leadNameHint == "V5" || leadNameHint == "V6" || leadNameHint == "I" || leadNameHint == "aVL"
        val isInfLead = leadNameHint == "II" || leadNameHint == "III" || leadNameHint == "aVF" || leadNameHint == "Rhythm II"

        if (isTorsades) {
            bump("torsades", 92); bump("vfib", 52)
        } else if (isVfib) {
            bump("vfib", 92); bump("torsades", 45)
        } else {
            if (heartRateBpm in 60..100 && isRegular && pWaveRatio >= 0.65 && qrsMs in 1..119 && prMs in 115..205 && abs(stDeviationMm) < 1.2) bump("nsr", 82)
            val looksMonomorphicVtach = heartRateBpm >= 135 && isRegular &&
                (qrsMs >= 120 || (qrsMs >= 105 && flatBaselineFrac < 0.30 && (p2pPx / vertPxMm) >= 5.0))
            if (looksMonomorphicVtach) {
                bump("vtach", 92)
                bump("svt", 48)
            } else {
                if (heartRateBpm > 100 && isRegular && pWaveRatio >= 0.55 && qrsMs < 120) bump("sinus_tachy", 76)
                if (heartRateBpm in 1..59 && isRegular && pWaveRatio >= 0.55 && qrsMs < 120) bump("sinus_brady", 78)
                if (!isRegular && pWaveRatio < 0.45 && qrsMs < 120 && rrCvPercent >= 12.0) bump("afib", 82)
                if (!isRegular && pWaveRatio >= 0.65 && prVarMs < 24.0 && qrsMs < 120) bump("sinus_arrhythmia", 68)
                val isFlutterRate = abs(heartRateBpm - 150) <= 10 || abs(heartRateBpm - 100) <= 6 || abs(heartRateBpm - 75) <= 6
                if (flutterScore >= 0.44 && qrsMs < 120 && (isFlutterRate || pWaveRatio < 0.75)) {
                    bump("aflutter", 80 + if (isFlutterRate) 10 else 0)
                }
                if (heartRateBpm >= 145 && isRegular && pWaveRatio < 0.45 && qrsMs < 120 && flutterScore < 0.42) bump("svt", 76)
            }
            if (qrsMs >= 120 && heartRateBpm in 1..134) {
                if (isV1 && hasTerminalRPrime) bump("rbbb", 80)
                else if (isV1 && qrsNetMm < -1.0) bump("lbbb", 80)
                else if (isV6OrI && qrsNetMm > 1.5) bump("lbbb", 60)
                else { bump("rbbb", 52); bump("lbbb", 52) }
            }
            if (prMs > 205 && isRegular && pWaveRatio >= 0.55) bump("av_block_1", 82)
            if (prVarMs >= 30.0 && !isRegular && pWaveRatio >= 0.5) bump("av_block_2_mobitz1", 70)
            if (!isRegular && prVarMs < 18.0 && pWaveRatio >= 0.5 && rawRrMm.any { it >= prelimMedRr * 1.75 }) bump("av_block_2_mobitz2", 66)
            if (pvcCount >= 1) bump("pvc", 68)
            if (pacCount >= 1) bump("pac", 64)
            val hasDeltaWaveIn = prMs in 1..122 && qrsMs >= 104 && isRegular && pWaveRatio >= 0.55 && deltaWaveVotes >= max(1, ceil(qrsList.size * 0.4).toInt())
            if (hasDeltaWaveIn) bump("wpw", 84)
            else if (prMs in 1..117 && qrsMs >= 108 && isRegular && pWaveRatio >= 0.6) bump("wpw", 70)
            if (!looksMonomorphicVtach) {
                if (stDeviationMm >= 1.5) {
                    if (isInfLead) bump("stemi_inferior", 78) else bump("stemi_anterior", 74)
                    bump("pericarditis", if (stShape == "concave") 72 else 42)
                } else if (stDeviationMm <= -1.0) {
                    bump("hypokalemia", 52)
                }
                if (tToRRatio >= 0.58 && qrsMs < 140) bump("hyperkalemia", 72)
            }
            if (qtcFMs >= 470 || qtcMs >= 490) bump("torsades", 58)
            if (scoreMap.isEmpty()) bump("nsr", 25)
        }

        val hasPacerSpikesOut = peakCols.size >= 2 && pacerSpikeCount >= 2 && pacerSpikeCount >= peakCols.size * 0.45
        val hasDeltaWaveOut = prMs in 1..122 && qrsMs >= 104 && isRegular && pWaveRatio >= 0.55 && deltaWaveVotes >= max(1, ceil(qrsList.size * 0.4).toInt())
        val hasPathologicalQOut = qrsList.isNotEmpty() && pathQCount >= max(1, ceil(qrsList.size * 0.5).toInt())

        // v2.9.5 Dual-Head Offline Neural + 100 Hz Spectral Fusion Layer (Head A: 24 Canonical Classes)
        val tSignedMm = if (tSignedList.isNotEmpty()) round1(medianOf(tSignedList)) else 0.0
        val maxRrRatio = if (rawRrMm.isNotEmpty() && prelimMedRr > 0.0) (rawRrMm.maxOrNull() ?: prelimMedRr) / prelimMedRr else 1.0
        val signal100HzMv = EcgNeuralClassifier.resampleTo100HzMv(signalMm, activeStart, activeEnd, pxPerMmX, safeSpeed)
        val spectral = EcgNeuralClassifier.extractSpectralFeatures(signal100HzMv)
        val v1DeepNeg = if (isV1 && qrsNetMm < -1.5) min(1.0, abs(qrsNetMm) / 8.0) else 0.0
        val neuralPred = EcgNeuralClassifier.predict(
            heartRateBpm = heartRateBpm,
            rrCvPercent = rrCvPercent,
            pWaveRatio = pWaveRatio,
            prMs = prMs,
            qrsMs = qrsMs,
            qtcFMs = qtcFMs,
            stDeviationMm = stDeviationMm,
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
        if (!isTorsades && !isVfib && neuralPred.topProb >= 0.55) {
            val nc = neuralPred.topClass
            val blockedBySafety =
                (nc == "sinus_brady" && heartRateBpm >= 60) ||
                (nc == "sinus_tachy" && heartRateBpm <= 100) ||
                (nc == "nsr" && (heartRateBpm < 60 || heartRateBpm > 100)) ||
                (nc == "vtach" && (qrsMs < 105 || heartRateBpm < 130)) ||
                (nc == "wpw" && (prMs <= 0 || prMs >= 120)) ||
                (nc == "av_block_1" && prMs <= 205) ||
                (nc == "pvc" && pvcCount < 1) ||
                (nc == "pac" && pacCount < 1) ||
                (nc == "hypokalemia" && stDeviationMm > -0.8) ||
                (scoreMap.containsKey("vtach") && (nc == "sinus_tachy" || nc == "stemi_anterior" || nc == "stemi_inferior")) ||
                (qrsMs >= 120 && isV1 && qrsNetMm < -1.5 && (nc == "rbbb" || nc == "stemi_anterior"))
            if (!blockedBySafety) {
                bump(neuralPred.topClass, (neuralPred.topProb * 22.0).roundToInt())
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
        else if (heartRateBpm > 0) {
            val lbl = when { heartRateBpm > 100 -> "Tachycardia"; heartRateBpm < 60 -> "Bradycardia"; else -> "Normal rate" }
            findingsEn.add("$lbl (~$heartRateBpm bpm) • ${if (isRegular) "Regular" else "Irregular"} R-R (CV $rrCvPercent%).")
            findingsAr.add("المعدل ~$heartRateBpm نبضة/دقيقة (${if (isRegular) "منتظم" else "غير منتظم"}، CV $rrCvPercent%).")
        }
        if (pInspected > 0 && !looksChaotic) {
            findingsEn.add("P-wave presence: ${(pWaveRatio * 100).roundToInt()}%${if (prMs > 0) " • PR ~$prMs ms" else ""}${if (flutterScore >= 0.36) " • Sawtooth F-wave $flutterScore" else ""}.")
        }
        if (qrsMs > 0 && !looksChaotic) {
            findingsEn.add("QRS ~$qrsMs ms (${if (qrsMs >= 120) "Wide" else "Narrow"})${if (qtcFMs > 0) " • QTcF ~$qtcFMs ms (Bazett $qtcMs ms)" else ""}.")
        }
        if (!looksChaotic) {
            findingsEn.add("ST (J+20ms): ${if (stDeviationMm >= 0) "+" else ""}$stDeviationMm mm${if (stDeviationMm >= 1.0) " ($stShape)" else ""}.")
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
            heartRateBpm = heartRateBpm,
            isRegular = isRegular,
            rrCvPercent = rrCvPercent,
            pWaveRatio = pWaveRatio,
            pAmpMm = pAmpMm,
            prMs = prMs,
            prVarMs = prVarMs,
            qrsMs = qrsMs,
            qrsNetMm = qrsNetMm,
            qrsMinNegMm = qrsMinNegMm,
            hasTerminalRPrime = hasTerminalRPrime,
            qtMs = qtMs,
            qtcMs = qtcMs,
            qtcFMs = qtcFMs,
            tToRRatio = tToRRatio,
            tAmpMm = tSignedMm,
            stDeviationMm = stDeviationMm,
            stShape = stShape,
            flutterScore = flutterScore,
            pvcCount = pvcCount,
            pacCount = pacCount,
            pacerSpikeCount = pacerSpikeCount,
            hasPacerSpikes = hasPacerSpikesOut,
            hasDeltaWave = hasDeltaWaveOut,
            hasPathologicalQ = hasPathologicalQOut,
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
                })
            }
        })
        obj.put("signalQualityPercent", out.signalQualityPercent)
        obj.put("confidencePercent", out.signalQualityPercent)
        return obj
    }
}
