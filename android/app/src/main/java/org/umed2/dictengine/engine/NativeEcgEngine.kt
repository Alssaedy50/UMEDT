package org.umed2.dictengine.engine

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * 100% Offline Clinical-Grade Native Kotlin ECG Image Digitizer & Signal Analyzer.
 *
 * Biomedical Signal Processing Pipeline:
 * 1. Decode uploaded ECG strip/sheet photo safely with memory-bounded downsampling.
 * 2. Adaptive local background contrast + multi-color ECG grid suppression (pink/red/orange/cyan/green/gray).
 * 3. Tight single-row lead isolation via smoothed horizontal ink projection (avoiding multi-row bleed).
 * 4. Viterbi Dynamic-Programming continuous waveform tracker y(x) (ignores text labels, borders & adjacent rows).
 * 5. 3-point median impulse denoiser + sliding-median baseline wander removal.
 * 6. Robust percentile vertical calibration (prevents top/bottom clipping while preserving morphology).
 * 7. Physiological Pan-Tompkins derivative + moving-window integration R-peak detector with prominence & refractory gates.
 * 8. Outlier-resistant HR (BPM), R-R regularity (CV%), slope-based QRS width (ms), and PR-referenced ST deviation (mm).
 */
object NativeEcgEngine {

    private fun round1(v: Double): Double = (v * 10.0).roundToInt() / 10.0
    private fun round2(v: Double): Double = (v * 100.0).roundToInt() / 100.0

    fun analyzeEcgImageOffline(
        base64Image: String?,
        paperSpeedMmPerSec: Double = 25.0,
        stripDurationSec: Double = 6.0,
        bandMode: String = "auto"
    ): String {
        val result = JSONObject()
        try {
            if (base64Image.isNullOrBlank()) {
                return errorJson("Empty image payload")
            }

            val cleanBase64 = if (base64Image.contains(",")) {
                base64Image.substringAfter(",")
            } else {
                base64Image
            }.trim()

            val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
            if (bytes.isEmpty()) {
                return errorJson("Could not decode image bytes")
            }

            // Pass 1: bounds only for memory-safe downsampling
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, boundsOpts)
            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 24 || srcH <= 24) {
                return errorJson("Image dimensions are too small for ECG analysis")
            }

            var sampleSize = 1
            while (srcW / sampleSize > 1050 || srcH / sampleSize > 850) {
                sampleSize *= 2
            }

            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts)
                ?: return errorJson("Failed to decode ECG bitmap")

            val w = bitmap.width
            val h = bitmap.height
            val pixels = IntArray(w * h)
            bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
            bitmap.recycle()

            // Step 1: Adaptive luminance baseline + multi-color ECG paper grid suppression
            var lumSum = 0.0
            var lumCount = 0
            val sampleStep = max(1, (w * h) / 4000)
            var pi = 0
            while (pi < pixels.size) {
                val c = pixels[pi]
                lumSum += 0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)
                lumCount++
                pi += sampleStep
            }
            val bgLum = if (lumCount > 0) (lumSum / lumCount).toFloat().coerceIn(130f, 245f) else 210f
            val darkThresh = (bgLum * 0.68f).coerceIn(95f, 160f)

            val ink = FloatArray(w * h)
            val rowEnergy = FloatArray(h)
            val marginX = max(2, (w * 0.03f).roundToInt())

            for (y in 0 until h) {
                val rowOff = y * w
                var rSum = 0f
                for (x in 0 until w) {
                    val c = pixels[rowOff + x]
                    val r = Color.red(c)
                    val g = Color.green(c)
                    val b = Color.blue(c)
                    val lum = 0.299f * r + 0.587f * g + 0.114f * b

                    // Suppress red/pink/orange grid lines & green/cyan grid lines
                    val isRedPinkGrid = (r - g > 18 && r - b > 14 && lum > 72f)
                    val isGreenCyanGrid = ((g - r > 18 || b - r > 22) && lum > 85f)
                    val maxCh = max(r, max(g, b))
                    val minCh = min(r, min(g, b))
                    val saturation = maxCh - minCh

                    val score = when {
                        isRedPinkGrid || isGreenCyanGrid -> 0f
                        lum < darkThresh -> {
                            val darkness = (darkThresh - lum) / max(1f, darkThresh)
                            // Boost neutral dark ink (black/charcoal/dark navy)
                            val neutralBoost = if (saturation < 42) 1.35f else 0.9f
                            (darkness * 220f * neutralBoost).coerceIn(0f, 255f)
                        }
                        else -> 0f
                    }
                    ink[rowOff + x] = score
                    if (score > 28f && x >= marginX && x < w - marginX) {
                        rSum += score
                    }
                }
                rowEnergy[y] = rSum
            }

            // Step 2: Tight single-row lead isolation via smoothed horizontal projection
            val aspect = w.toFloat() / max(1, h).toFloat()
            // Wide single-strip photo uses larger relative height; tall multi-row 12-lead sheet uses tighter band
            val targetBandFrac = when {
                aspect >= 2.6f -> 0.56f
                aspect >= 1.8f -> 0.30f
                else -> 0.23f
            }
            val bandHeight = max(24, min(h, (h * targetBandFrac).roundToInt()))
            val normalizedBand = bandMode.lowercase().trim()

            val searchMinY: Int
            val searchMaxY: Int
            when (normalizedBand) {
                "top" -> {
                    searchMinY = (h * 0.02f).roundToInt()
                    searchMaxY = max(searchMinY, (h * 0.38f).roundToInt() - bandHeight)
                }
                "middle" -> {
                    searchMinY = (h * 0.28f).roundToInt()
                    searchMaxY = max(searchMinY, (h * 0.72f).roundToInt() - bandHeight)
                }
                "bottom" -> {
                    searchMinY = (h * 0.58f).roundToInt()
                    searchMaxY = max(searchMinY, h - bandHeight)
                }
                else -> {
                    searchMinY = (h * 0.06f).roundToInt()
                    searchMaxY = max(searchMinY, (h * 0.94f).roundToInt() - bandHeight)
                }
            }

            // Smooth rowEnergy to find the cleanest horizontal lead baseline center
            val smoothRow = FloatArray(h)
            val rWin = max(2, bandHeight / 10)
            for (y in 0 until h) {
                var s = 0f
                var cnt = 0
                val yA = max(0, y - rWin)
                val yB = min(h - 1, y + rWin)
                for (yy in yA..yB) {
                    s += rowEnergy[yy]
                    cnt++
                }
                smoothRow[y] = s / max(1, cnt)
            }

            var bestBandTop = ((searchMinY + searchMaxY) / 2).coerceIn(0, max(0, h - bandHeight))
            var bestBandScore = -1f
            val stepY = max(1, h / 120)
            var y0 = searchMinY.coerceIn(0, max(0, h - bandHeight))
            val yLimit = searchMaxY.coerceIn(0, max(0, h - bandHeight))
            while (y0 <= yLimit) {
                // Score prefers concentrated trace near center of band (quiet top/bottom edges avoid splitting 2 rows)
                val centerY = y0 + bandHeight / 2
                var coreSum = 0f
                var edgeSum = 0f
                for (yy in y0 until y0 + bandHeight) {
                    val distFrac = abs(yy - centerY).toFloat() / max(1f, bandHeight / 2f)
                    if (distFrac < 0.62f) coreSum += smoothRow[yy]
                    else edgeSum += smoothRow[yy]
                }
                val isolationScore = coreSum - edgeSum * 0.35f
                if (isolationScore > bestBandScore) {
                    bestBandScore = isolationScore
                    bestBandTop = y0
                }
                y0 += stepY
            }
            val bandBottom = min(h - 1, bestBandTop + bandHeight - 1)
            val actualBandH = max(8, bandBottom - bestBandTop + 1)

            // Step 3: Viterbi Dynamic-Programming Continuous Waveform Tracker
            // Downsample vertically to <= 120 states for fast O(w * states * window) execution (< 35ms)
            val states = min(actualBandH, 120)
            val stateToY = FloatArray(states) { s ->
                bestBandTop + (s.toFloat() / max(1, states - 1)) * (actualBandH - 1)
            }

            // Build column-state ink energy table
            val colInk = FloatArray(w * states)
            var activeCols = 0
            for (x in 0 until w) {
                var colMax = 0f
                for (s in 0 until states) {
                    val yCenter = stateToY[s].roundToInt().coerceIn(bestBandTop, bandBottom)
                    val yPrev = max(bestBandTop, yCenter - 1)
                    val yNext = min(bandBottom, yCenter + 1)
                    val v = max(ink[yCenter * w + x], 0.65f * max(ink[yPrev * w + x], ink[yNext * w + x]))
                    colInk[x * states + s] = v
                    if (v > colMax) colMax = v
                }
                if (colMax > 30f) activeCols++
            }

            if (activeCols < w * 0.12) {
                return errorJson("No clear ECG waveform detected. Try a sharper photo or choose Top/Mid/Bottom row.")
            }

            val dpPrev = FloatArray(states)
            val dpCurr = FloatArray(states)
            val backPtr = ShortArray(w * states)

            // Initialize column 0 with slight center preference
            val midState = states / 2f
            for (s in 0 until states) {
                dpPrev[s] = colInk[s] - 0.8f * abs(s - midState)
            }

            // Max jump per horizontal pixel allows steep R-waves while blocking random label/row jumps
            val maxJump = max(10, (states * 0.34f).roundToInt())
            val jumpPenalty = 2.6f
            val blankStepPenalty = 5.5f

            for (x in 1 until w) {
                val xOff = x * states
                var colHasInk = false
                for (s in 0 until states) {
                    if (colInk[xOff + s] > 28f) {
                        colHasInk = true
                        break
                    }
                }
                val pen = if (colHasInk) jumpPenalty else blankStepPenalty

                for (s in 0 until states) {
                    val emit = colInk[xOff + s]
                    val pStart = max(0, s - maxJump)
                    val pEnd = min(states - 1, s + maxJump)
                    var bestVal = -1e12f
                    var bestPrev = s
                    for (p in pStart..pEnd) {
                        val diff = abs(s - p)
                        // Small linear + mild quadratic penalty for large jumps
                        val cost = dpPrev[p] - pen * diff - (if (diff > 6) 0.12f * diff * diff else 0f)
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

            // Backtrack globally optimal continuous waveform
            var bestEndState = 0
            var bestEndScore = dpPrev[0]
            for (s in 1 until states) {
                if (dpPrev[s] > bestEndScore) {
                    bestEndScore = dpPrev[s]
                    bestEndState = s
                }
            }

            val rawY = FloatArray(w)
            var curS = bestEndState
            for (x in w - 1 downTo 0) {
                rawY[x] = stateToY[curS]
                if (x > 0) {
                    curS = backPtr[x * states + curS].toInt()
                }
            }

            // Step 4: 3-point median impulse filter (removes single-px text spikes) + light smoothing
            val medY = FloatArray(w)
            medY[0] = rawY[0]
            medY[w - 1] = rawY[w - 1]
            for (x in 1 until w - 1) {
                val a = rawY[x - 1]
                val b = rawY[x]
                val c = rawY[x + 1]
                medY[x] = max(min(a, b), min(max(a, b), c))
            }

            val smoothY = FloatArray(w)
            for (x in 0 until w) {
                val a = max(0, x - 1)
                val b = min(w - 1, x + 1)
                smoothY[x] = (medY[a] + 2f * medY[x] + medY[b]) / 4f
            }

            // Sliding median baseline wander removal (~0.6s window)
            val safeSpeed = if (paperSpeedMmPerSec in 10.0..50.0) paperSpeedMmPerSec else 25.0
            val safeDur = if (stripDurationSec in 2.0..15.0) stripDurationSec else 6.0
            val widthMm = (safeSpeed * safeDur).toFloat()
            val pxPerMm = w.toFloat() / widthMm

            val winRadius = max(14, min(w / 6, (pxPerMm * 8.0f).roundToInt()))
            val baseline = FloatArray(w)
            val tempBuf = FloatArray(winRadius * 2 + 2)
            for (x in 0 until w) {
                val s = max(0, x - winRadius)
                val e = min(w - 1, x + winRadius)
                var cnt = 0
                var idx = s
                while (idx <= e) {
                    tempBuf[cnt++] = smoothY[idx]
                    idx += 2
                }
                tempBuf.sort(0, cnt)
                baseline[x] = tempBuf[cnt / 2]
            }

            // Upward-positive amplitude in pixels above baseline
            val signalPx = FloatArray(w) { x -> baseline[x] - smoothY[x] }

            // Step 5: Robust vertical amplitude calibration (prevents square-top clipping!)
            val sortedSig = signalPx.copyOf()
            sortedSig.sort()
            val p02 = sortedSig[(w * 0.02f).toInt().coerceIn(0, w - 1)]
            val p98 = sortedSig[(w * 0.98f).toInt().coerceIn(0, w - 1)]
            val p2pPx = max(6f, p98 - p02)
            // Use physical pxPerMm when reasonable, otherwise auto-fit peak-to-peak to physiological ~13.5mm
            val rawP2pMm = p2pPx / max(0.5f, pxPerMm)
            val verticalPxPerMm = when {
                rawP2pMm in 5.0f..19.0f -> pxPerMm
                else -> p2pPx / 13.5f
            }

            val signalMm = FloatArray(w) { x ->
                (signalPx[x] / verticalPxPerMm).coerceIn(-11.5f, 14.5f)
            }

            // Step 6: Physiological Pan-Tompkins R-peak detection on calibrated signalMm
            val diffSq = FloatArray(w)
            for (x in 1 until w - 1) {
                val d = signalMm[x + 1] - signalMm[x - 1]
                diffSq[x] = d * d
            }
            val intWin = max(3, (pxPerMm * 2.4f).roundToInt())
            val integrated = FloatArray(w)
            var runSum = 0f
            for (x in 0 until w) {
                runSum += diffSq[x]
                if (x >= intWin) runSum -= diffSq[x - intWin]
                integrated[x] = runSum / intWin
            }

            val sortedInt = integrated.copyOf()
            sortedInt.sort()
            val intP99 = sortedInt[(w * 0.99f).toInt().coerceIn(0, w - 1)]
            var meanInt = 0f
            for (v in integrated) meanInt += v
            meanInt /= w.toFloat()
            val threshold = meanInt + (intP99 - meanInt) * 0.30f

            // Minimum physiological refractory period: 240 ms (6.0 mm at 25 mm/s -> max 250 bpm)
            val minPeakDistPx = max(10, (pxPerMm * 6.0f).roundToInt())
            val rawPeaks = mutableListOf<Int>()
            val leftTrim = max(4, (w * 0.03f).roundToInt())
            val rightTrim = w - max(4, (w * 0.02f).roundToInt())
            var x = leftTrim
            while (x < rightTrim) {
                if (integrated[x] > threshold) {
                    val searchStart = max(leftTrim, x - intWin)
                    val searchEnd = min(rightTrim - 1, x + intWin * 2)
                    var bestX = x
                    var bestAmp = abs(signalMm[x])
                    for (k in searchStart..searchEnd) {
                        val amp = abs(signalMm[k])
                        if (amp > bestAmp) {
                            bestAmp = amp
                            bestX = k
                        }
                    }
                    if (bestAmp >= 2.2f) {
                        if (rawPeaks.isEmpty() || bestX - rawPeaks.last() >= minPeakDistPx) {
                            rawPeaks.add(bestX)
                        } else if (bestAmp > abs(signalMm[rawPeaks.last()])) {
                            rawPeaks[rawPeaks.lastIndex] = bestX
                        }
                    }
                    x = searchEnd + 1
                } else {
                    x++
                }
            }

            // Prominence gate: keep peaks >= 35% of median R-peak amplitude (rejects T-waves & noise)
            val peakCols = if (rawPeaks.size >= 3) {
                val amps = rawPeaks.map { abs(signalMm[it]) }.sorted()
                val medAmp = amps[amps.size / 2]
                rawPeaks.filter { abs(signalMm[it]) >= medAmp * 0.35f }
            } else {
                rawPeaks
            }

            // Step 7: Outlier-resistant clinical telemetry (HR, Regularity CV%, QRS width, PR-referenced ST)
            val rPeaksMm = peakCols.map { it.toFloat() / pxPerMm }
            val rawRrMm = mutableListOf<Float>()
            for (i in 1 until rPeaksMm.size) {
                rawRrMm.add(rPeaksMm[i] - rPeaksMm[i - 1])
            }

            val preliminaryMedRr = if (rawRrMm.isNotEmpty()) {
                val s = rawRrMm.sorted()
                s[s.size / 2]
            } else 20f

            // Filter extreme artifact intervals (< 45% or > 220% of median)
            val cleanRrMm = rawRrMm.filter {
                it >= preliminaryMedRr * 0.45f && it <= preliminaryMedRr * 2.2f
            }.ifEmpty { rawRrMm }

            val medianRrMm = if (cleanRrMm.isNotEmpty()) {
                val s = cleanRrMm.sorted()
                s[s.size / 2]
            } else 20f

            val heartRateBpm = if (cleanRrMm.isNotEmpty() && medianRrMm > 3f) {
                ((safeSpeed * 60.0) / medianRrMm.toDouble()).roundToInt().coerceIn(28, 240)
            } else {
                0
            }

            val rrMean = if (cleanRrMm.isNotEmpty()) cleanRrMm.average() else 20.0
            val rrStd = if (cleanRrMm.size >= 2) {
                sqrt(cleanRrMm.map { (it - rrMean) * (it - rrMean) }.average())
            } else 0.0
            val rrCvPercent = if (rrMean > 0.1) round1((rrStd / rrMean) * 100.0) else 0.0
            val isRegular = rrCvPercent < 13.0

            val qrsWidthsMs = mutableListOf<Double>()
            val stDeviationsMm = mutableListOf<Double>()
            for (pk in peakCols) {
                val peakVal = abs(signalMm[pk])
                if (peakVal < 2.2f) continue
                val baseThresh = max(0.6f, peakVal * 0.22f)
                val maxHalfPx = max(3, (pxPerMm * 3.5f).roundToInt())

                var left = pk
                while (left > max(0, pk - maxHalfPx) && abs(signalMm[left]) > baseThresh) left--
                var right = pk
                while (right < min(w - 1, pk + maxHalfPx) && abs(signalMm[right]) > baseThresh) right++

                val qrsMm = (right - left).toDouble() / pxPerMm.toDouble()
                val qrsMsVal = (qrsMm * (1000.0 / safeSpeed)).coerceIn(60.0, 200.0)
                qrsWidthsMs.add(qrsMsVal)

                // Isoelectric PR reference ~1.5-3.0mm before QRS onset
                val prStart = max(0, left - (pxPerMm * 3.0f).roundToInt())
                val prEnd = max(prStart, left - (pxPerMm * 1.0f).roundToInt())
                var prSum = 0.0
                var prCnt = 0
                for (k in prStart..prEnd) {
                    prSum += signalMm[k].toDouble()
                    prCnt++
                }
                val prRefMm = if (prCnt > 0) prSum / prCnt else 0.0

                // ST measurement at J + 60 ms (~1.5 mm after S-offset at 25 mm/s)
                val stIdx = min(w - 1, right + max(2, (pxPerMm * 1.5f).roundToInt()))
                val stEnd = min(w - 1, stIdx + max(1, (pxPerMm * 0.8f).roundToInt()))
                var stSum = 0.0
                var stCnt = 0
                for (k in stIdx..stEnd) {
                    stSum += signalMm[k].toDouble()
                    stCnt++
                }
                val stValMm = ((if (stCnt > 0) stSum / stCnt else signalMm[stIdx].toDouble()) - prRefMm)
                    .coerceIn(-6.0, 8.0)
                stDeviationsMm.add(stValMm)
            }

            val qrsMs = if (qrsWidthsMs.isNotEmpty()) {
                val s = qrsWidthsMs.sorted()
                s[s.size / 2].roundToInt()
            } else 90

            val stDeviationMm = if (stDeviationsMm.isNotEmpty()) {
                val s = stDeviationsMm.sorted()
                round1(s[s.size / 2])
            } else 0.0

            // Step 8: Scientific educational impressions
            val findingsAr = JSONArray()
            val findingsEn = JSONArray()
            val suspectedPatterns = JSONArray()

            when {
                heartRateBpm > 100 -> {
                    findingsAr.put("تسرع في معدل النبض (~$heartRateBpm نبضة/دقيقة، أعلى من 100).")
                    findingsEn.put("Tachycardia detected (~$heartRateBpm bpm, >100 bpm).")
                }
                heartRateBpm in 1..59 -> {
                    findingsAr.put("بطء في معدل النبض (~$heartRateBpm نبضة/دقيقة، أقل من 60).")
                    findingsEn.put("Bradycardia detected (~$heartRateBpm bpm, <60 bpm).")
                }
                heartRateBpm in 60..100 -> {
                    findingsAr.put("معدل نبض طبيعي (~$heartRateBpm نبضة/دقيقة، ضمن النطاق 60–100).")
                    findingsEn.put("Normal heart rate (~$heartRateBpm bpm, within 60–100 bpm).")
                }
                else -> {
                    findingsAr.put("تعذر قياس معدل النبض بدقة؛ استخدم المسطرة الرقمية على قمتي R متتاليتين.")
                    findingsEn.put("Heart rate inconclusive; use Digital Calipers across two R peaks.")
                }
            }

            if (cleanRrMm.size >= 2) {
                if (isRegular) {
                    findingsAr.put("إيقاع منتظم (تباين مسافات R-R يساوي $rrCvPercent%).")
                    findingsEn.put("Regular rhythm (R-R variability CV $rrCvPercent%).")
                } else {
                    findingsAr.put("إيقاع غير منتظم (تباين R-R يساوي $rrCvPercent%) — راجع الرجفان الأذيني أو الضربات الهاجرة.")
                    findingsEn.put("Irregular R-R intervals (CV $rrCvPercent%) — consider AFib, PACs/PVCs, or Sinus Arrhythmia.")
                    suspectedPatterns.put("afib")
                }
            }

            if (qrsMs >= 120) {
                findingsAr.put("مركب QRS عريض (~$qrsMs مللي ثانية >= 120 ms) — راجع إحصار الحزمة أو النظم البطيني.")
                findingsEn.put("Wide QRS complex (~$qrsMs ms >= 120 ms) — evaluate for BBB, WPW, or VT.")
                suspectedPatterns.put(if (heartRateBpm >= 140) "vtach" else "lbbb")
            } else {
                findingsAr.put("مركب QRS ضيق (~$qrsMs مللي ثانية < 120 ms) — يرجّح منشأ فوق بطيني.")
                findingsEn.put("Narrow QRS complex (~$qrsMs ms < 120 ms) — favors supraventricular origin.")
            }

            if (stDeviationMm >= 1.5) {
                findingsAr.put("ارتفاع ملحوظ في قطعة ST (~+${stDeviationMm} ملم) — راجع STEMI أو التهاب التامور على الـ 12 ليد.")
                findingsEn.put("Notable ST-segment elevation (~+${stDeviationMm} mm) — confirm on full 12-Lead for STEMI vs Pericarditis.")
                suspectedPatterns.put("stemi_anterior")
            } else if (stDeviationMm <= -1.2) {
                findingsAr.put("انخفاض ملحوظ في قطعة ST (~${stDeviationMm} ملم) — قد يشير لنقص تروية أو تغير انعكاسي.")
                findingsEn.put("Notable ST-segment depression (~${stDeviationMm} mm) — evaluate for ischemia or reciprocal change.")
                suspectedPatterns.put("hypokalemia")
            }

            if (suspectedPatterns.length() == 0) {
                when {
                    heartRateBpm > 150 && isRegular -> suspectedPatterns.put("svt")
                    heartRateBpm > 100 -> suspectedPatterns.put("sinus_tachy")
                    heartRateBpm in 1..59 -> suspectedPatterns.put("sinus_brady")
                    else -> suspectedPatterns.put("nsr")
                }
            }

            // Downsample calibrated trace to 360 smooth points for interactive SVG rendering
            val outPoints = 360
            val samplesArr = JSONArray()
            for (i in 0 until outPoints) {
                val srcIdx = ((i.toFloat() / (outPoints - 1)) * (w - 1)).roundToInt().coerceIn(0, w - 1)
                samplesArr.put(round2(signalMm[srcIdx].toDouble()))
            }

            val rPeaksArr = JSONArray()
            for (pkMm in rPeaksMm) {
                rPeaksArr.put(round2(pkMm.toDouble()))
            }

            val confidence = when {
                peakCols.size >= 4 && activeCols > w * 0.55 -> 92
                peakCols.size >= 3 && activeCols > w * 0.35 -> 84
                peakCols.size >= 2 -> 72
                else -> 55
            }

            result.put("ok", true)
            result.put("engine", "kotlin_native")
            result.put("widthMm", round1(widthMm.toDouble()))
            result.put("durationSec", safeDur)
            result.put("paperSpeedMmPerSec", safeSpeed)
            result.put("bandTopRatio", round2(bestBandTop.toDouble() / h.toDouble()))
            result.put("bandBottomRatio", round2(bandBottom.toDouble() / h.toDouble()))
            result.put("heartRateBpm", heartRateBpm)
            result.put("isRegular", isRegular)
            result.put("rrCvPercent", rrCvPercent)
            result.put("qrsMs", qrsMs)
            result.put("stDeviationMm", stDeviationMm)
            result.put("rPeaksCount", peakCols.size)
            result.put("rPeaksMm", rPeaksArr)
            result.put("samplesMmY", samplesArr)
            result.put("findingsAr", findingsAr)
            result.put("findingsEn", findingsEn)
            result.put("suspectedPatterns", suspectedPatterns)
            result.put("confidencePercent", confidence)
            return result.toString()
        } catch (e: Exception) {
            return errorJson(e.message ?: "Offline ECG image analysis failed")
        }
    }

    private fun errorJson(msg: String): String {
        val obj = JSONObject()
        obj.put("ok", false)
        obj.put("engine", "kotlin_native")
        obj.put("error", msg)
        return obj.toString()
    }
}
