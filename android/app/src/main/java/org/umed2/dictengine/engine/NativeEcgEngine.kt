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
 * 100% Offline Native Kotlin ECG Image Digitizer & Signal Analyzer.
 *
 * Pipeline:
 * 1. Decode uploaded ECG strip image safely with memory-bounded scaling.
 * 2. Suppress pink/red/orange/light-gray ECG paper grid lines and isolate dark waveform ink.
 * 3. Detect the densest active horizontal lead strip band and extract 1D voltage trace y(x).
 * 4. Remove baseline wander (moving median) and estimate pixel-to-mm scale.
 * 5. Run Pan-Tompkins-inspired derivative + moving-window integration R-peak detection.
 * 6. Compute HR (BPM), R-R regularity (CV%), QRS width (ms), ST deviation (mm), and T-wave peak ratio.
 * 7. Produce scientific educational impressions (Arabic & English) + interactive digitized trace points.
 */
object NativeEcgEngine {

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

            // First pass: bounds only for memory-safe downsampling
            val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, boundsOpts)
            val srcW = boundsOpts.outWidth
            val srcH = boundsOpts.outHeight
            if (srcW <= 20 || srcH <= 20) {
                return errorJson("Image dimensions are too small for ECG analysis")
            }

            var sampleSize = 1
            while (srcW / sampleSize > 1100 || srcH / sampleSize > 900) {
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

            // Step 1: Compute ink mask score [0..255] suppressing red/pink ECG grid lines
            val ink = FloatArray(w * h)
            val rowEnergy = FloatArray(h)

            for (y in 0 until h) {
                val rowOff = y * w
                var rSum = 0f
                for (x in 0 until w) {
                    val c = pixels[rowOff + x]
                    val r = Color.red(c)
                    val g = Color.green(c)
                    val b = Color.blue(c)
                    val lum = 0.299f * r + 0.587f * g + 0.114f * b

                    // Suppress pink/red/orange grid lines (high R relative to G & B, medium-high luminance)
                    val isRedPinkGrid = (r - g > 22 && r - b > 18 && lum > 82f)
                    // Suppress very light gray/white background
                    val score = when {
                        isRedPinkGrid -> 0f
                        lum < 125f -> (135f - lum) * 1.8f
                        lum < 165f && abs(r - g) < 16 && abs(g - b) < 16 -> (165f - lum) * 0.7f
                        else -> 0f
                    }
                    ink[rowOff + x] = score
                    if (score > 30f) {
                        rSum += score
                    }
                }
                rowEnergy[y] = rSum
            }

            // Step 2: Locate the horizontal ECG trace band (supports auto / top / middle / bottom)
            val normalizedBand = bandMode.lowercase().trim()
            val bandHeight: Int
            var bestBandTop: Int
            if (normalizedBand == "top") {
                bandHeight = max(20, min(h, (h * 0.34f).roundToInt()))
                bestBandTop = (h * 0.04f).roundToInt().coerceIn(0, max(0, h - bandHeight))
            } else if (normalizedBand == "middle") {
                bandHeight = max(20, min(h, (h * 0.34f).roundToInt()))
                bestBandTop = (h * 0.33f).roundToInt().coerceIn(0, max(0, h - bandHeight))
            } else if (normalizedBand == "bottom") {
                bandHeight = max(20, min(h, (h * 0.34f).roundToInt()))
                bestBandTop = (h * 0.64f).roundToInt().coerceIn(0, max(0, h - bandHeight))
            } else {
                bandHeight = max(24, min(h, (h * 0.48f).roundToInt()))
                bestBandTop = max(0, (h - bandHeight) / 2)
                var bestBandScore = -1f
                val stepY = max(2, h / 60)
                var y0 = 0
                while (y0 <= h - bandHeight) {
                    var sum = 0f
                    for (yy in y0 until y0 + bandHeight) {
                        sum += rowEnergy[yy]
                    }
                    val centerBias = 1f - 0.22f * abs((y0 + bandHeight / 2f) / h - 0.5f)
                    val weighted = sum * centerBias
                    if (weighted > bestBandScore) {
                        bestBandScore = weighted
                        bestBandTop = y0
                    }
                    y0 += stepY
                }
            }
            val bandBottom = min(h - 1, bestBandTop + bandHeight)

            // Step 3: Extract 1D signal y(x) inside [bestBandTop..bandBottom]
            val rawY = FloatArray(w) { Float.NaN }
            var validCols = 0
            for (x in 0 until w) {
                var wSum = 0f
                var ySum = 0f
                for (y in bestBandTop..bandBottom) {
                    val s = ink[y * w + x]
                    if (s > 32f) {
                        wSum += s
                        ySum += y * s
                    }
                }
                if (wSum > 40f) {
                    rawY[x] = ySum / wSum
                    validCols++
                }
            }

            if (validCols < w * 0.12) {
                return errorJson("لم يتم رصد خط تخطيط قلب واضح؛ تأكد من وضوح الصورة وإضاءتها الجيدة.")
            }

            // Interpolate missing columns
            var firstValid = -1
            for (x in 0 until w) {
                if (!rawY[x].isNaN()) {
                    firstValid = x
                    break
                }
            }
            for (x in 0 until firstValid) rawY[x] = rawY[firstValid]
            var lastValid = firstValid
            for (x in firstValid + 1 until w) {
                if (!rawY[x].isNaN()) {
                    if (x - lastValid > 1) {
                        val yStart = rawY[lastValid]
                        val yEnd = rawY[x]
                        val span = (x - lastValid).toFloat()
                        for (k in lastValid + 1 until x) {
                            rawY[k] = yStart + (yEnd - yStart) * ((k - lastValid) / span)
                        }
                    }
                    lastValid = x
                }
            }
            for (x in lastValid + 1 until w) rawY[x] = rawY[lastValid]

            // Step 4: Smooth slightly & remove baseline wander using sliding median approximation
            val smoothY = FloatArray(w)
            for (x in 0 until w) {
                val a = max(0, x - 1)
                val b = min(w - 1, x + 1)
                smoothY[x] = (rawY[a] + 2f * rawY[x] + rawY[b]) / 4f
            }

            val winRadius = max(12, w / 16)
            val baseline = FloatArray(w)
            val tempBuf = FloatArray(winRadius * 2 + 1)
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

            // Convert to upward-positive amplitude (pixels above baseline)
            val signalPx = FloatArray(w) { x -> baseline[x] - smoothY[x] }

            // Estimate scale: paperSpeedMmPerSec * stripDurationSec = total mm horizontally
            val safeSpeed = if (paperSpeedMmPerSec in 10.0..50.0) paperSpeedMmPerSec else 25.0
            val safeDur = if (stripDurationSec in 2.0..15.0) stripDurationSec else 6.0
            val widthMm = (safeSpeed * safeDur).toFloat()
            val pxPerMm = w.toFloat() / widthMm

            // Step 5: Pan-Tompkins-inspired R-peak detection
            val diffSq = FloatArray(w)
            for (x in 1 until w - 1) {
                val d = signalPx[x + 1] - signalPx[x - 1]
                diffSq[x] = d * d
            }
            val intWin = max(3, (pxPerMm * 2.2f).roundToInt())
            val integrated = FloatArray(w)
            var runSum = 0f
            for (x in 0 until w) {
                runSum += diffSq[x]
                if (x >= intWin) runSum -= diffSq[x - intWin]
                integrated[x] = runSum / intWin
            }

            var maxInt = 0f
            var meanInt = 0f
            for (v in integrated) {
                if (v > maxInt) maxInt = v
                meanInt += v
            }
            meanInt /= w.toFloat()
            val threshold = meanInt + (maxInt - meanInt) * 0.24f

            // Minimum refractory period: 220 ms = 5.5 mm at 25 mm/s
            val minPeakDistPx = max(8, (pxPerMm * 5.5f).roundToInt())
            val peakCols = mutableListOf<Int>()
            var x = 4
            while (x < w - 4) {
                if (integrated[x] > threshold) {
                    // Find true maximum amplitude peak in local window around high energy
                    val searchStart = max(2, x - intWin)
                    val searchEnd = min(w - 3, x + intWin * 2)
                    var bestX = x
                    var bestAmp = abs(signalPx[x])
                    for (k in searchStart..searchEnd) {
                        val amp = abs(signalPx[k])
                        if (amp > bestAmp) {
                            bestAmp = amp
                            bestX = k
                        }
                    }
                    if (peakCols.isEmpty() || bestX - peakCols.last() >= minPeakDistPx) {
                        peakCols.add(bestX)
                    } else if (bestAmp > abs(signalPx[peakCols.last()])) {
                        peakCols[peakCols.lastIndex] = bestX
                    }
                    x = searchEnd + 1
                } else {
                    x++
                }
            }

            // Step 6: Compute clinical telemetry (HR, Regularity CV%, QRS width, ST deviation)
            val rPeaksMm = peakCols.map { (it.toFloat() / pxPerMm) }
            val rrIntervalsMm = mutableListOf<Float>()
            for (i in 1 until rPeaksMm.size) {
                rrIntervalsMm.add(rPeaksMm[i] - rPeaksMm[i - 1])
            }

            val medianRrMm = if (rrIntervalsMm.isNotEmpty()) {
                val sorted = rrIntervalsMm.sorted()
                sorted[sorted.size / 2]
            } else 20f

            val heartRateBpm = if (rrIntervalsMm.isNotEmpty() && medianRrMm > 2f) {
                ((safeSpeed * 60.0) / medianRrMm).roundToInt().coerceIn(25, 260)
            } else 0

            val rrMean = if (rrIntervalsMm.isNotEmpty()) rrIntervalsMm.average().toFloat() else 20f
            val rrStd = if (rrIntervalsMm.size >= 2) {
                val variance = rrIntervalsMm.map { (it - rrMean) * (it - rrMean) }.average()
                sqrt(variance).toFloat()
            } else 0f
            val rrCvPercent = if (rrMean > 0.1f) ((rrStd / rrMean) * 100f) else 0f
            val isRegular = rrCvPercent < 12.5f

            // Estimate QRS duration around each R-peak (half-maximum width)
            val qrsWidthsMs = mutableListOf<Float>()
            val stDevsMm = mutableListOf<Float>()
            val tRatios = mutableListOf<Float>()

            for (pk in peakCols) {
                val peakVal = abs(signalPx[pk])
                if (peakVal < 3f) continue
                val halfAmp = peakVal * 0.35f
                var left = pk
                while (left > max(0, pk - (pxPerMm * 4).roundToInt()) && abs(signalPx[left]) > halfAmp) {
                    left--
                }
                var right = pk
                while (right < min(w - 1, pk + (pxPerMm * 4).roundToInt()) && abs(signalPx[right]) > halfAmp) {
                    right++
                }
                val qrsMm = (right - left).toFloat() / pxPerMm
                qrsWidthsMs.add((qrsMm * (1000.0 / safeSpeed)).toFloat().coerceIn(55f, 220f))

                // Measure ST segment ~60-80 ms (1.8 mm) after QRS end
                val stIdx = min(w - 1, right + (pxPerMm * 1.8f).roundToInt())
                val stWindowStart = max(0, stIdx - 2)
                val stWindowEnd = min(w - 1, stIdx + 2)
                var stSum = 0f
                for (k in stWindowStart..stWindowEnd) stSum += signalPx[k]
                val stAvgPx = stSum / (stWindowEnd - stWindowStart + 1)
                stDevsMm.add(stAvgPx / pxPerMm)

                // Check T-wave height ~160-280 ms (4 to 7 mm) after R peak
                val tStart = min(w - 1, pk + (pxPerMm * 3.5f).roundToInt())
                val tEnd = min(w - 1, pk + (pxPerMm * 8.0f).roundToInt())
                var tMax = 0f
                for (k in tStart..tEnd) {
                    if (signalPx[k] > tMax) tMax = signalPx[k]
                }
                tRatios.add(tMax / max(1f, peakVal))
            }

            val qrsMs = if (qrsWidthsMs.isNotEmpty()) qrsWidthsMs.sorted()[qrsWidthsMs.size / 2].roundToInt() else 90
            val stDeviationMm = if (stDevsMm.isNotEmpty()) {
                (stDevsMm.sorted()[stDevsMm.size / 2] * 10f).roundToInt() / 10f
            } else 0f
            val avgTRatio = if (tRatios.isNotEmpty()) tRatios.average().toFloat() else 0.25f

            // Step 7: Scientific offline educational classification
            val findingsAr = JSONArray()
            val findingsEn = JSONArray()
            val suspected = JSONArray()

            when {
                heartRateBpm == 0 -> {
                    findingsAr.put("تعذر تحديد عدد نبضات كافٍ بدقة من الصورة؛ جرّب قص الشريط على قطب واحد.")
                    findingsEn.put("Insufficient R-peaks detected; try cropping to a single clean lead strip.")
                }
                heartRateBpm > 100 -> {
                    findingsAr.put("تسرع في معدل النبض (~$heartRateBpm نبضة/دقيقة — أعلى من 100).")
                    findingsEn.put("Tachycardia detected (~$heartRateBpm bpm, >100 bpm).")
                }
                heartRateBpm < 60 -> {
                    findingsAr.put("بطء في معدل النبض (~$heartRateBpm نبضة/دقيقة — أقل من 60).")
                    findingsEn.put("Bradycardia detected (~$heartRateBpm bpm, <60 bpm).")
                }
                else -> {
                    findingsAr.put("معدل نبض ضمن النطاق الطبيعي (~$heartRateBpm نبضة/دقيقة).")
                    findingsEn.put("Heart rate within normal range (~$heartRateBpm bpm).")
                }
            }

            if (rrIntervalsMm.size >= 2) {
                if (isRegular) {
                    findingsAr.put("الإيقاع منتظم (تباين مسافات R-R يساوي ${rrCvPercent.roundToInt()}%).")
                    findingsEn.put("Regular ventricular rhythm (R-R variation ${rrCvPercent.roundToInt()}%).")
                } else {
                    findingsAr.put("عدم انتظام واضح في مسافات R-R (تباين ${rrCvPercent.roundToInt()}%) — يشتبه برجفان أذيني أو ضربات هاجرة.")
                    findingsEn.put("Irregularly irregular R-R intervals (CV ${rrCvPercent.roundToInt()}%) — consider AFib or ectopy.")
                }
            }

            if (qrsMs >= 120) {
                findingsAr.put("مركب QRS عريض (~$qrsMs مللي ثانية) — يشتبه بمنشأ بطيني أو إحصار غصن.")
                findingsEn.put("Wide QRS complex (~$qrsMs ms) — consider ventricular rhythm or bundle branch block.")
            } else {
                findingsAr.put("مركب QRS ضيق (~$qrsMs مللي ثانية) — يشير غالباً لمنشأ فوق بطيني.")
                findingsEn.put("Narrow QRS complex (~$qrsMs ms) — favors supraventricular origin.")
            }

            if (stDeviationMm >= 1.5f) {
                findingsAr.put("ارتفاع ملحوظ في قطعة ST (~+${stDeviationMm} ملم) — يستدعي استبعاد احتشاء STEMI أو التهاب التأمور.")
                findingsEn.put("Notable ST-segment elevation (~+${stDeviationMm} mm) — evaluate for STEMI or pericarditis.")
                suspected.put("stemi_anterior")
            } else if (stDeviationMm <= -1.0f) {
                findingsAr.put("انخفاض في قطعة ST (~${stDeviationMm} ملم) — قد يشير لنقص تروية أو تغيرات معاكسة.")
                findingsEn.put("ST-segment depression (~${stDeviationMm} mm) — evaluate for ischemia or reciprocal change.")
            }

            if (avgTRatio > 0.62f) {
                findingsAr.put("موجات T مرتفعة نسبياً مقارنة بـ R — راقب احتمالية فرط البوتاسيوم أو التغيرات الحادة.")
                findingsEn.put("Prominent/peaked T-wave morphology relative to R — consider hyperkalemia or hyperacute change.")
                suspected.put("hyperkalemia")
            }

            // Primary pattern guess
            when {
                !isRegular && qrsMs < 120 -> suspected.put("afib")
                heartRateBpm >= 145 && qrsMs >= 125 -> suspected.put("vtach")
                heartRateBpm >= 150 && isRegular && qrsMs < 120 -> suspected.put("svt")
                heartRateBpm in 101..149 && isRegular && qrsMs < 120 -> suspected.put("sinus_tachy")
                heartRateBpm in 1..59 && isRegular -> suspected.put("sinus_brady")
                heartRateBpm in 60..100 && isRegular && qrsMs < 120 && abs(stDeviationMm) < 1.5f -> suspected.put("nsr")
            }

            // Downsample digitized trace to ~360 clean points for lightweight SVG rendering
            val outSamples = 360
            val samplesArr = JSONArray()
            val scaleMv = max(1f, pxPerMm)
            for (i in 0 until outSamples) {
                val srcIdx = ((i.toFloat() / (outSamples - 1)) * (w - 1)).roundToInt().coerceIn(0, w - 1)
                val mmVal = (signalPx[srcIdx] / scaleMv).coerceIn(-16f, 18f)
                samplesArr.put(((mmVal * 100f).roundToInt() / 100.0))
            }

            val peaksArr = JSONArray()
            for (pm in rPeaksMm) {
                peaksArr.put(((pm * 100f).roundToInt() / 100.0))
            }

            val confidence = when {
                peakCols.size >= 4 && validCols > w * 0.5 -> 86
                peakCols.size >= 2 && validCols > w * 0.25 -> 72
                else -> 48
            }

            result.put("ok", true)
            result.put("engine", "kotlin_native")
            result.put("widthMm", widthMm.toDouble())
            result.put("durationSec", safeDur)
            result.put("paperSpeedMmPerSec", safeSpeed)
            result.put("bandTopRatio", bestBandTop.toDouble() / h.toDouble())
            result.put("bandBottomRatio", bandBottom.toDouble() / h.toDouble())
            result.put("heartRateBpm", heartRateBpm)
            result.put("isRegular", isRegular)
            result.put("rrCvPercent", ((rrCvPercent * 10f).roundToInt() / 10.0))
            result.put("qrsMs", qrsMs)
            result.put("stDeviationMm", stDeviationMm.toDouble())
            result.put("rPeaksCount", peakCols.size)
            result.put("rPeaksMm", peaksArr)
            result.put("samplesMmY", samplesArr)
            result.put("findingsAr", findingsAr)
            result.put("findingsEn", findingsEn)
            result.put("suspectedPatterns", suspected)
            result.put("confidencePercent", confidence)
            return result.toString()
        } catch (t: Throwable) {
            return errorJson(t.message ?: "Native ECG analysis error")
        }
    }

    private fun errorJson(msg: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("engine", "kotlin_native")
            put("error", msg)
        }.toString()
    }
}
