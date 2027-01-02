package org.umed2.dictengine.engine

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.opencv.android.OpenCVLoader
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * 100% Offline High-Precision Classical Biomedical ECG Digitizer (OpenCV 4.10.0 + EcgSignalDsp).
 *
 * Key v2.8.72 Upgrades:
 * 1. Zero-dep JPEG EXIF orientation normalization (tags 1-8) before crop & tilt.
 * 2. Scale-adaptive 4x downsampled OpenCV morphological closing (~12-16 mm) — removes shadows
 *    without distorting tall R-peaks, broad T-waves, or convex STEMI ST domes.
 * 3. Directional gray-grid suppression on B&W/thermal paper (OpenCV MORPH_OPEN lines).
 * 4. Sparse-only red annotation masking (< 4% of ink) so red/orange ECG traces survive.
 * 5. QRS-safe OpenCV connectedComponentsWithStats label eraser (never deletes thin vertical spikes).
 * 6. Batch `analyzeEcg12LeadGridOffline` — decodes, preprocesses & calibrates global 2D comb-filter
 *    grid pitch ONCE, then digitizes all 12-13 leads with shared millimeter scale.
 * 7. Full DSP parity with `src/services/ecgDspCore.ts` via `EcgSignalDsp`.
 */
object NativeEcgEngine {
    private val openCvReady: Boolean by lazy {
        try {
            OpenCVLoader.initLocal()
        } catch (_: Throwable) {
            false
        }
    }

    private data class DecodedFrame(
        val pixels: IntArray,
        val fullW: Int,
        val fullH: Int,
        val origW: Int,
        val origH: Int,
        val safeRotDeg: Double,
        val cosR: Double,
        val sinR: Double
    ) {
        fun toOrigNorm(rx: Double, ry: Double): Pair<Double, Double> {
            if (abs(safeRotDeg) < 0.25) {
                return Pair(
                    (rx / origW.toDouble()).coerceIn(0.0, 1.0),
                    (ry / origH.toDouble()).coerceIn(0.0, 1.0)
                )
            }
            val dxRot = rx - fullW * 0.5
            val dyRot = ry - fullH * 0.5
            val origX = origW * 0.5 + (dxRot * cosR + dyRot * sinR)
            val origY = origH * 0.5 + (-dxRot * sinR + dyRot * cosR)
            return Pair(
                (origX / origW.toDouble()).coerceIn(0.0, 1.0),
                (origY / origH.toDouble()).coerceIn(0.0, 1.0)
            )
        }
    }

    private data class PreprocessedImage(
        val ink: FloatArray,
        val rowEnergy: FloatArray,
        val gridColProfile: FloatArray,
        val gridRowProfile: FloatArray,
        val openCvUsed: Boolean,
        val isPinkPaper: Boolean,
        val useGrayGrid: Boolean
    )

    private val GRID_12_CELLS: List<Triple<String, Int, Int>> = listOf(
        Triple("I", 0, 0), Triple("aVR", 1, 0), Triple("V1", 2, 0), Triple("V4", 3, 0),
        Triple("II", 0, 1), Triple("aVL", 1, 1), Triple("V2", 2, 1), Triple("V5", 3, 1),
        Triple("III", 0, 2), Triple("aVF", 1, 2), Triple("V3", 2, 2), Triple("V6", 3, 2)
    )

    private val GRID_6X2_CELLS: List<Triple<String, Int, Int>> = listOf(
        Triple("I", 0, 0), Triple("V1", 1, 0),
        Triple("II", 0, 1), Triple("V2", 1, 1),
        Triple("III", 0, 2), Triple("V3", 1, 2),
        Triple("aVR", 0, 3), Triple("V4", 1, 3),
        Triple("aVL", 0, 4), Triple("V5", 1, 4),
        Triple("aVF", 0, 5), Triple("V6", 1, 5)
    )

    private fun decodeAndOrientBitmap(base64Image: String?, rotationDeg: Double): DecodedFrame? {
        if (base64Image.isNullOrBlank()) return null
        val cleanBase64 = if (base64Image.contains(",")) base64Image.substringAfter(",") else base64Image
        val bytes = Base64.decode(cleanBase64.trim(), Base64.DEFAULT)
        if (bytes.isEmpty()) return null

        val exifOrientation = EcgSignalDsp.readJpegExifOrientation(bytes)

        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, boundsOpts)
        val srcW = boundsOpts.outWidth
        val srcH = boundsOpts.outHeight
        if (srcW <= 24 || srcH <= 24) return null

        var sampleSize = 1
        while (srcW / sampleSize > 2000 || srcH / sampleSize > 1500) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        var bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts) ?: return null

        // Apply EXIF orientation BEFORE any crop/tilt math so coordinates always match upright image
        if (exifOrientation != 1) {
            val em = Matrix()
            when (exifOrientation) {
                2 -> em.postScale(-1f, 1f)
                3 -> em.postRotate(180f)
                4 -> { em.postRotate(180f); em.postScale(-1f, 1f) }
                5 -> { em.postRotate(90f); em.postScale(-1f, 1f) }
                6 -> em.postRotate(90f)
                7 -> { em.postRotate(270f); em.postScale(-1f, 1f) }
                8 -> em.postRotate(270f)
            }
            val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, em, true)
            if (upright !== bitmap) {
                bitmap.recycle()
                bitmap = upright
            }
        }

        val origW = bitmap.width
        val origH = bitmap.height
        val safeRot = rotationDeg.coerceIn(-12.0, 12.0)
        val rotRad = Math.toRadians(safeRot)
        val cosR = cos(rotRad)
        val sinR = sin(rotRad)

        if (abs(safeRot) >= 0.25) {
            val matrix = Matrix().apply { postRotate(safeRot.toFloat()) }
            val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
            if (rotated !== bitmap) {
                bitmap.recycle()
                bitmap = rotated
            }
        }

        val fullW = bitmap.width
        val fullH = bitmap.height
        val fullPixels = IntArray(fullW * fullH)
        bitmap.getPixels(fullPixels, 0, fullW, 0, 0, fullW, fullH)
        bitmap.recycle()

        return DecodedFrame(fullPixels, fullW, fullH, origW, origH, safeRot, cosR, sinR)
    }

    /**
     * Scale-adaptive OpenCV 4.10.0 shadow/background removal using 4x downsampled morphological closing.
     * Plus optional directional gray-grid line suppression for B&W/thermal ECG paper.
     */
    private fun enhanceInkWithOpenCvAdaptive(
        grayChannel: ByteArray,
        redMask: ByteArray,
        applyRedMask: Boolean,
        useGrayGrid: Boolean,
        isPinkPaper: Boolean,
        w: Int,
        h: Int
    ): FloatArray? {
        if (!openCvReady || w < 28 || h < 28) return null
        val src = Mat(h, w, CvType.CV_8UC1)
        val small = Mat()
        val bgSmall = Mat()
        val bgFull = Mat()
        val diff = Mat()
        val ds = max(2, min(4, min(w, h) / 60))
        val sw = max(8, w / ds)
        val sh = max(8, h / ds)
        val kSize = max(5, min(15, (min(w, h) * 0.08 / ds).roundToInt() or 1)).toDouble()
        val kernel = Imgproc.getStructuringElement(Imgproc.MORPH_ELLIPSE, Size(kSize, kSize))
        return try {
            src.put(0, 0, grayChannel)
            Imgproc.resize(src, small, Size(sw.toDouble(), sh.toDouble()), 0.0, 0.0, Imgproc.INTER_AREA)
            Imgproc.morphologyEx(small, bgSmall, Imgproc.MORPH_CLOSE, kernel)
            Imgproc.resize(bgSmall, bgFull, Size(w.toDouble(), h.toDouble()), 0.0, 0.0, Imgproc.INTER_LINEAR)
            Core.subtract(bgFull, src, diff)

            val outBytes = ByteArray(w * h)
            diff.get(0, 0, outBytes)
            val floor = when {
                useGrayGrid -> 22
                isPinkPaper -> 16
                else -> 12
            }
            val res = FloatArray(w * h)
            for (i in 0 until w * h) {
                if (applyRedMask && redMask[i].toInt() != 0) {
                    res[i] = 0f
                } else {
                    val v = outBytes[i].toInt() and 0xFF
                    res[i] = if (v > floor) ((v - floor) * 3.1f).coerceIn(0f, 255f) else 0f
                }
            }

            // v3.4.1: Run directional OpenCV MORPH_OPEN on ALL papers (including dark pink/brown 5mm grid paper)
            // so residual vertical/horizontal 5mm major grid lines never trigger sawtooth spikes in Viterbi.
            if (w >= 48 && h >= 48) {
                val faintMask = Mat(h, w, CvType.CV_8UC1)
                val maxGridInk = when {
                    useGrayGrid -> 215f
                    isPinkPaper -> 165f
                    else -> 185f
                }
                val faintBytes = ByteArray(w * h) { i ->
                    if (res[i] > 14f && res[i] < maxGridInk) 255.toByte() else 0.toByte()
                }
                faintMask.put(0, 0, faintBytes)
                val hLen = max(20, min(64, (w / 10))).toDouble()
                val vLen = if (isPinkPaper) max(24, min(68, (h / 7))).toDouble() else max(22, min(64, (h / 8))).toDouble()
                val hKern = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, Size(hLen, 1.0))
                val vKern = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, Size(1.0, vLen))
                val hLines = Mat()
                val vLines = Mat()
                val allLines = Mat()
                try {
                    Imgproc.morphologyEx(faintMask, hLines, Imgproc.MORPH_OPEN, hKern)
                    Imgproc.morphologyEx(faintMask, vLines, Imgproc.MORPH_OPEN, vKern)
                    Core.bitwise_or(hLines, vLines, allLines)
                    val lineBytes = ByteArray(w * h)
                    allLines.get(0, 0, lineBytes)
                    for (i in 0 until w * h) {
                        if (lineBytes[i].toInt() != 0 && res[i] < maxGridInk) {
                            res[i] *= 0.08f
                        }
                    }
                } finally {
                    faintMask.release()
                    hKern.release()
                    vKern.release()
                    hLines.release()
                    vLines.release()
                    allLines.release()
                }
            }
            res
        } catch (_: Throwable) {
            null
        } finally {
            src.release()
            small.release()
            bgSmall.release()
            bgFull.release()
            diff.release()
            kernel.release()
        }
    }

    /**
     * QRS-Safe OpenCV 4.10.0 Connected-Components Surgical Text & Noise Eraser:
     * NEVER deletes tall thin vertical QRS R/S spikes (compH/compW >= 2.2 or narrow tall vertical stroke).
     */
    private fun suppressDisconnectedLabelsOpenCv(
        colInk: FloatArray,
        w: Int,
        states: Int,
        baseState: Float,
        pxPerMmX: Double,
        pxPerMmY: Double
    ): Boolean {
        if (!openCvReady || w < 24 || states < 12) return false
        val bin = Mat(states, w, CvType.CV_8UC1)
        val bridged = Mat()
        val labels = Mat()
        val stats = Mat()
        val centroids = Mat()
        val bridgeKernel = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, Size(3.0, 1.0))
        return try {
            val maskBytes = ByteArray(states * w)
            for (x in 0 until w) {
                val xOff = x * states
                for (s in 0 until states) {
                    maskBytes[s * w + x] = if (colInk[xOff + s] > 26f) 255.toByte() else 0.toByte()
                }
            }
            bin.put(0, 0, maskBytes)
            Imgproc.morphologyEx(bin, bridged, Imgproc.MORPH_CLOSE, bridgeKernel)
            val numLabels = Imgproc.connectedComponentsWithStats(bridged, labels, stats, centroids, 8, CvType.CV_32S)
            if (numLabels <= 1) return true

            val labelArr = IntArray(states * w)
            labels.get(0, 0, labelArr)
            val eraseLabel = BooleanArray(numLabels)
            val distThresh = max(4.5f, states * 0.14f)
            val maxTextW = max(20, (w * 0.10f).roundToInt())
            val minSpikeH = max(6, (pxPerMmY * 2.2).roundToInt())
            val maxSpikeW = max(4, (pxPerMmX * 1.1).roundToInt())

            for (id in 1 until numLabels) {
                val compTop = stats.get(id, Imgproc.CC_STAT_TOP)[0].toInt()
                val compW = stats.get(id, Imgproc.CC_STAT_WIDTH)[0].toInt()
                val compH = stats.get(id, Imgproc.CC_STAT_HEIGHT)[0].toInt()
                val compArea = stats.get(id, Imgproc.CC_STAT_AREA)[0].toInt()
                val cy = centroids.get(id, 1)[0].toFloat()
                val distFromBase = abs(cy - baseState)
                val touchesBaseline = compTop <= baseState + 2.5f && (compTop + compH) >= baseState - 2.5f
                val looksLikeQrsSpike = (compH >= minSpikeH && compW <= maxSpikeW) ||
                    (compH.toDouble() / max(1, compW).toDouble() >= 2.2)

                if (looksLikeQrsSpike || touchesBaseline) continue

                if (distFromBase >= distThresh && compW <= maxTextW) {
                    eraseLabel[id] = true
                } else if (compArea <= 4 && distFromBase >= 3.0f) {
                    eraseLabel[id] = true
                }
            }

            for (x in 0 until w) {
                val xOff = x * states
                for (s in 0 until states) {
                    val id = labelArr[s * w + x]
                    if (id in 1 until numLabels && eraseLabel[id]) {
                        colInk[xOff + s] = 0f
                    }
                }
            }
            true
        } catch (_: Throwable) {
            false
        } finally {
            bin.release()
            bridged.release()
            labels.release()
            stats.release()
            centroids.release()
            bridgeKernel.release()
        }
    }

    private fun preprocessPixels(pixels: IntArray, w: Int, h: Int): PreprocessedImage {
        val n = w * h
        val sampleStep = max(1, n / 3600)
        val lumSamples = FloatArray(min(4096, n / sampleStep + 2))
        val redSamples = FloatArray(lumSamples.size)
        var sCnt = 0
        var pinkCnt = 0
        var greenCnt = 0
        var pi = 0
        while (pi < n && sCnt < lumSamples.size) {
            val c = pixels[pi]
            val r = Color.red(c)
            val g = Color.green(c)
            val b = Color.blue(c)
            lumSamples[sCnt] = 0.299f * r + 0.587f * g + 0.114f * b
            redSamples[sCnt] = r.toFloat()
            if (r - g > 12 && r > 130) pinkCnt++
            if ((g - r > 14 || b - r > 14) && max(g, b) > 130) greenCnt++
            sCnt++
            pi += sampleStep
        }
        if (sCnt > 4) {
            lumSamples.sort(0, sCnt)
            redSamples.sort(0, sCnt)
        }
        val bgLum = if (sCnt > 4) lumSamples[(sCnt * 0.85f).toInt().coerceIn(0, sCnt - 1)].coerceIn(125f, 250f) else 215f
        val bgRed = if (sCnt > 4) redSamples[(sCnt * 0.85f).toInt().coerceIn(0, sCnt - 1)].coerceIn(135f, 252f) else 225f
        val isPinkPaper = sCnt > 10 && (pinkCnt.toFloat() / sCnt.toFloat()) > 0.14f
        val isGreenPaper = !isPinkPaper && sCnt > 10 && (greenCnt.toFloat() / sCnt.toFloat()) > 0.14f
        val darkThresh = (bgLum * 0.74f).coerceIn(92f, 178f)

        val grayChannel = ByteArray(n)
        val redMask = ByteArray(n)
        var redAnnotCnt = 0
        var darkInkEstCnt = 0
        val gridColProfile = FloatArray(w)
        val gridRowProfile = FloatArray(h)
        val grayColProfile = FloatArray(w)
        val grayRowProfile = FloatArray(h)
        var colorGridEnergy = 0.0

        for (y in 0 until h) {
            val rowOff = y * w
            var gRow = 0f
            var grayRow = 0f
            for (x in 0 until w) {
                val idx = rowOff + x
                val c = pixels[idx]
                val r = Color.red(c)
                val g = Color.green(c)
                val b = Color.blue(c)
                val lum = 0.299f * r + 0.587f * g + 0.114f * b
                val sat = max(r, max(g, b)) - min(r, min(g, b))

                val isRedPinkGrid = r - g > 14 && r - b > 10 && lum > 68f
                val isGreenCyanGrid = (g - r > 16 || b - r > 18) && lum > 80f
                val isVividRedOnPink = isPinkPaper && r - g > 82 && r - b > 72 && r > 120 && g < 95 && b < 95
                val isRedAnnot = (!isPinkPaper && r - g > 44 && r - b > 38 && r > 105) || isVividRedOnPink
                if (isRedAnnot) {
                    redMask[idx] = 1
                    redAnnotCnt++
                }
                if (lum < darkThresh) darkInkEstCnt++

                if (isRedPinkGrid) {
                    val exc = r - (g + b) * 0.5f
                    if (exc > 10f) {
                        gridColProfile[x] += exc
                        gRow += exc
                        colorGridEnergy += exc.toDouble()
                    }
                } else if (isGreenCyanGrid) {
                    val exc = max(g - r, b - r).toFloat()
                    if (exc > 12f) {
                        gridColProfile[x] += exc
                        gRow += exc
                        colorGridEnergy += exc.toDouble()
                    }
                } else if (lum >= darkThresh && lum < bgLum - 6f && saturationOk(sat)) {
                    val faint = (bgLum - lum).coerceIn(0f, 65f)
                    grayColProfile[x] += faint
                    grayRow += faint
                }

                val grayVal = when {
                    isPinkPaper -> {
                        // v3.4.1: Also suppress dark pink/brown/maroon 5mm major grid lines (r>92, lum>58, strong red excess)
                        // while strictly preserving achromatic thin black/dark-gray ECG ink.
                        val isDarkBrownPinkGridPx = r - g > 20 && r - b > 16 && r > 92 && lum > 58f && !isVividRedOnPink
                        val isPinkGridPx = (r - g > 15 && r - b > 11 && r > 140 && g > 75 && lum > 95f && !isVividRedOnPink) || isDarkBrownPinkGridPx
                        when {
                            isPinkGridPx -> max(r, (bgRed - 4f).roundToInt())
                            sat < 45 && lum < bgLum - 18f -> min(r, lum.roundToInt())
                            else -> r
                        }
                    }
                    isGreenPaper -> max(g, b)
                    else -> lum.roundToInt()
                }
                grayChannel[idx] = grayVal.coerceIn(0, 255).toByte()
            }
            gridRowProfile[y] = gRow
            grayRowProfile[y] = grayRow
        }

        val applyRedMask = redAnnotCnt > 0 && redAnnotCnt < max(24, (darkInkEstCnt * 0.055f).toInt())
        val useGrayGrid = colorGridEnergy < (n.toDouble() * 0.22)

        var openCvUsed = false
        var ink = enhanceInkWithOpenCvAdaptive(grayChannel, redMask, applyRedMask, useGrayGrid, isPinkPaper, w, h)
        if (ink != null) {
            openCvUsed = true
        } else {
            // Pure Kotlin fallback if OpenCV unavailable
            ink = FloatArray(n) { i ->
                if (applyRedMask && redMask[i].toInt() != 0) 0f
                else {
                    val c = pixels[i]
                    val r = Color.red(c); val g = Color.green(c); val b = Color.blue(c)
                    val lum = 0.299f * r + 0.587f * g + 0.114f * b
                    when {
                        isPinkPaper -> {
                            val d = bgRed - 16f - r
                            if (d > 0f) (d * 2.5f).coerceIn(0f, 255f) else 0f
                        }
                        lum < darkThresh -> ((darkThresh - lum) * 2.4f).coerceIn(0f, 255f)
                        else -> 0f
                    }
                }
            }
        }

        val rowEnergy = FloatArray(h)
        val marginX = max(2, (w * 0.03f).roundToInt())
        for (y in 0 until h) {
            val off = y * w
            var s = 0f
            for (x in marginX until (w - marginX)) {
                val v = ink[off + x]
                if (v > 24f) s += v
            }
            rowEnergy[y] = s
        }

        return PreprocessedImage(
            ink = ink,
            rowEnergy = rowEnergy,
            gridColProfile = if (useGrayGrid) grayColProfile else gridColProfile,
            gridRowProfile = if (useGrayGrid) grayRowProfile else gridRowProfile,
            openCvUsed = openCvUsed,
            isPinkPaper = isPinkPaper,
            useGrayGrid = useGrayGrid
        )
    }

    private fun saturationOk(sat: Int): Boolean = sat < 36

    private fun buildOverlayArrays(
        traceY: FloatArray,
        peakCols: IntArray,
        xOff: Int,
        yOff: Int,
        w: Int,
        frame: DecodedFrame
    ): Pair<Pair<JSONArray, JSONArray>, Pair<JSONArray, JSONArray>> {
        val ovBins = min(w, 360)
        val ovX = JSONArray()
        val ovY = JSONArray()
        for (i in 0 until ovBins) {
            val bStart = ((i.toLong() * w) / ovBins).toInt().coerceIn(0, w - 1)
            val bEnd = max(bStart, (((i + 1).toLong() * w) / ovBins).toInt() - 1).coerceIn(bStart, w - 1)
            var minK = bStart; var maxK = bStart
            var minY = traceY[bStart]; var maxY = traceY[bStart]
            for (k in bStart..bEnd) {
                val yk = traceY[k]
                if (yk < minY) { minY = yk; minK = k }
                if (yk > maxY) { maxY = yk; maxK = k }
            }
            if (minK == maxK || abs(maxY - minY) < 1.2f) {
                val (nx, ny) = frame.toOrigNorm((xOff + minK).toDouble(), (yOff + traceY[minK]).toDouble())
                ovX.put(EcgSignalDsp.round4(nx))
                ovY.put(EcgSignalDsp.round4(ny))
            } else {
                val k1 = min(minK, maxK); val k2 = max(minK, maxK)
                val (nx1, ny1) = frame.toOrigNorm((xOff + k1).toDouble(), (yOff + traceY[k1]).toDouble())
                val (nx2, ny2) = frame.toOrigNorm((xOff + k2).toDouble(), (yOff + traceY[k2]).toDouble())
                ovX.put(EcgSignalDsp.round4(nx1)); ovY.put(EcgSignalDsp.round4(ny1))
                ovX.put(EcgSignalDsp.round4(nx2)); ovY.put(EcgSignalDsp.round4(ny2))
            }
        }
        val pkX = JSONArray(); val pkY = JSONArray()
        for (pk in peakCols) {
            val (nx, ny) = frame.toOrigNorm((xOff + pk).toDouble(), (yOff + traceY[pk]).toDouble())
            pkX.put(EcgSignalDsp.round4(nx))
            pkY.put(EcgSignalDsp.round4(ny))
        }
        return Pair(Pair(ovX, ovY), Pair(pkX, pkY))
    }

    private fun extractBandBounds(
        rowEnergy: FloatArray,
        h: Int,
        bandMode: String,
        aspect: Float
    ): Pair<Int, Int> {
        val targetBandFrac = when {
            aspect >= 2.6f -> 0.56f
            aspect >= 1.8f -> 0.30f
            else -> 0.23f
        }
        val bandH = max(24, min(h, (h * targetBandFrac).roundToInt()))
        val normMode = bandMode.lowercase().trim()
        val (searchMinY, searchMaxY) = when (normMode) {
            "top" -> Pair((h * 0.02f).roundToInt(), max((h * 0.02f).roundToInt(), (h * 0.38f).roundToInt() - bandH))
            "middle" -> Pair((h * 0.28f).roundToInt(), max((h * 0.28f).roundToInt(), (h * 0.72f).roundToInt() - bandH))
            "bottom" -> Pair((h * 0.58f).roundToInt(), max((h * 0.58f).roundToInt(), h - bandH))
            else -> Pair((h * 0.06f).roundToInt(), max((h * 0.06f).roundToInt(), (h * 0.94f).roundToInt() - bandH))
        }

        val rWin = max(2, bandH / 10)
        val smoothRow = FloatArray(h)
        for (y in 0 until h) {
            var s = 0f; var cnt = 0
            for (yy in max(0, y - rWin)..min(h - 1, y + rWin)) { s += rowEnergy[yy]; cnt++ }
            smoothRow[y] = s / max(1, cnt)
        }

        var candTop = ((searchMinY + searchMaxY) / 2).coerceIn(0, max(0, h - bandH))
        var bestScore = -1f
        val stepY = max(1, h / 120)
        var y0 = searchMinY.coerceIn(0, max(0, h - bandH))
        val yLim = searchMaxY.coerceIn(0, max(0, h - bandH))
        while (y0 <= yLim) {
            val mid = y0 + bandH / 2
            var core = 0f; var edge = 0f
            for (yy in y0 until y0 + bandH) {
                if (abs(yy - mid).toFloat() / max(1f, bandH / 2f) < 0.62f) core += smoothRow[yy]
                else edge += smoothRow[yy]
            }
            val sc = core - edge * 0.35f
            if (sc > bestScore) { bestScore = sc; candTop = y0 }
            y0 += stepY
        }

        // Expand slightly into clear whitespace without crossing into adjacent rows
        val maxExp = max(8, (bandH * 0.28f).roundToInt())
        var expTop = candTop
        var minTop = smoothRow[expTop]
        for (st in 1..maxExp) {
            val yy = candTop - st
            if (yy <= 2) break
            if (smoothRow[yy] > minTop * 1.65f + 60f) break
            if (smoothRow[yy] < minTop) minTop = smoothRow[yy]
            expTop = yy
        }
        val rawBot = min(h - 1, candTop + bandH - 1)
        var expBot = rawBot
        var minBot = smoothRow[expBot]
        for (st in 1..maxExp) {
            val yy = rawBot + st
            if (yy >= h - 3) break
            if (smoothRow[yy] > minBot * 1.65f + 60f) break
            if (smoothRow[yy] < minBot) minBot = smoothRow[yy]
            expBot = yy
        }
        return Pair(expTop, expBot)
    }

    private data class EcgOcrHints(
        val speedMmPerSec: Double? = null,
        val gainMmPerMv: Int? = null,
        val stackedRowLabels: List<String> = emptyList(),
        val hasMidSheetLeads: Boolean = false
    )

    private fun runEcgHeaderOcr(pixels: IntArray, w: Int, h: Int): EcgOcrHints {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        var bmp: Bitmap? = null
        return try {
            bmp = Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
            val visionText = Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, 0)), 1400, TimeUnit.MILLISECONDS)
            val fullText = visionText.text ?: ""
            val speedRegex = Regex("\\b(50|25|12\\.5)\\s*mm\\s*/\\s*s\\b", RegexOption.IGNORE_CASE)
            val gainRegex = Regex("\\b(20|10|5)\\s*mm\\s*/\\s*mV\\b", RegexOption.IGNORE_CASE)
            val detectedSpeed = speedRegex.find(fullText)?.groupValues?.getOrNull(1)?.toDoubleOrNull()
            val detectedGain = gainRegex.find(fullText)?.groupValues?.getOrNull(1)?.toIntOrNull()

            val leadTokenRegex = Regex("^(I|II|III|aVR|aVL|aVF|V1|V2|V3|V4|V5|V6)$", RegexOption.IGNORE_CASE)
            val leftMarginLeads = mutableListOf<Pair<Int, String>>()
            var hasMidSheet = false
            for (block in visionText.textBlocks) {
                for (line in block.lines) {
                    val box = line.boundingBox ?: continue
                    val normText = line.text.trim().replace(" ", "")
                    val m = leadTokenRegex.find(normText) ?: continue
                    val canonical = when (m.value.uppercase()) {
                        "AVR" -> "aVR"
                        "AVL" -> "aVL"
                        "AVF" -> "aVF"
                        else -> m.value.uppercase()
                    }
                    val cxRatio = box.centerX().toDouble() / max(1, w).toDouble()
                    if (cxRatio < 0.22) {
                        leftMarginLeads.add(Pair(box.centerY(), canonical))
                    } else if (cxRatio in 0.24..0.88) {
                        hasMidSheet = true
                    }
                }
            }
            leftMarginLeads.sortBy { it.first }
            val orderedLabels = leftMarginLeads.map { it.second }.distinct()
            EcgOcrHints(detectedSpeed, detectedGain, orderedLabels, hasMidSheet)
        } catch (_: Throwable) {
            EcgOcrHints()
        } finally {
            try { recognizer.close() } catch (_: Throwable) {}
            try { bmp?.recycle() } catch (_: Throwable) {}
        }
    }

    /**
     * Quick layout preset detector (grid_4x3_rhythm vs grid_4x3 vs stacked_4_rows vs single)
     * + footer exclusion box + offline ML Kit OCR paper speed / lead header hints.
     */
    fun detectEcgLayoutOffline(base64Image: String?): String {
        return try {
            val frame = decodeAndOrientBitmap(base64Image, 0.0) ?: return errorJson("Decode failed")
            val prep = preprocessPixels(frame.pixels, frame.fullW, frame.fullH)
            val det = EcgSignalDsp.detectLayoutAndFooter(prep.rowEnergy, frame.fullW, frame.fullH)
            val ocr = runEcgHeaderOcr(frame.pixels, frame.fullW, frame.fullH)

            val isStacked4 = !ocr.hasMidSheetLeads && ocr.stackedRowLabels.size >= 3 && det.detectedRows >= 3
            val finalLayout = if (isStacked4) "stacked_4_rows" else det.suggestedLayout

            JSONObject().apply {
                put("ok", true)
                put("suggestedLayout", finalLayout)
                put("detectedRows", if (isStacked4) 4 else det.detectedRows)
                put("cropTopRatio", EcgSignalDsp.round2(det.cropTopRatio))
                put("cropBottomRatio", EcgSignalDsp.round2(det.cropBottomRatio))
                put("hasFooter", det.hasFooter)
                if (ocr.speedMmPerSec != null) put("detectedPaperSpeedMmPerSec", ocr.speedMmPerSec)
                if (ocr.gainMmPerMv != null) put("detectedGainMmPerMv", ocr.gainMmPerMv)
                if (ocr.stackedRowLabels.isNotEmpty()) {
                    put("detectedRowLabels", JSONArray().apply { for (lbl in ocr.stackedRowLabels.take(4)) put(lbl) })
                }
            }.toString()
        } catch (e: Exception) {
            errorJson(e.message ?: "Layout detection failed")
        }
    }

    fun analyzeEcgImageOffline(
        base64Image: String?,
        paperSpeedMmPerSec: Double = 25.0,
        stripDurationSec: Double = 6.0,
        bandMode: String = "auto",
        cropTopRatio: Double = -1.0,
        cropBottomRatio: Double = -1.0,
        cropLeftRatio: Double = -1.0,
        cropRightRatio: Double = -1.0,
        rotationDeg: Double = 0.0
    ): String {
        return try {
            var frame = decodeAndOrientBitmap(base64Image, rotationDeg)
                ?: return errorJson("Could not decode ECG image")

            val prepInitial = preprocessPixels(frame.pixels, frame.fullW, frame.fullH)
            var prep = prepInitial

            // Auto-deskew fallback if user left tilt at 0 and clear tilt is detected
            if (abs(rotationDeg) < 0.25) {
                val autoDeg = EcgSignalDsp.estimateAutoDeskewDeg(prepInitial.ink, frame.fullW, frame.fullH)
                if (abs(autoDeg) >= 0.5) {
                    decodeAndOrientBitmap(base64Image, autoDeg)?.let { rotated ->
                        frame = rotated
                        prep = preprocessPixels(frame.pixels, frame.fullW, frame.fullH)
                    }
                }
            }

            val fullW = frame.fullW
            val fullH = frame.fullH
            val hasCropX = cropLeftRatio in 0.0..0.90 && cropRightRatio in 0.10..1.0 && (cropRightRatio - cropLeftRatio) >= 0.12
            val xStart = if (hasCropX) (fullW * cropLeftRatio).roundToInt().coerceIn(0, fullW - 20) else 0
            val xEnd = if (hasCropX) (fullW * cropRightRatio).roundToInt().coerceIn(xStart + 20, fullW) else fullW
            val w = xEnd - xStart

            val hasCropY = cropTopRatio in 0.0..0.92 && cropBottomRatio in 0.08..1.0 && (cropBottomRatio - cropTopRatio) >= 0.08
            val (bandTop, bandBot) = if (hasCropY) {
                val t = (fullH * cropTopRatio).roundToInt().coerceIn(0, fullH - 14)
                val b = (fullH * cropBottomRatio).roundToInt().coerceIn(t + 12, fullH - 1)
                Pair(t, b)
            } else {
                extractBandBounds(prep.rowEnergy, fullH, bandMode, w.toFloat() / max(1, fullH).toFloat())
            }

            // Global grid calibration across full image width/height (prevents small-crop harmonic aliasing!)
            val safeSpeed = paperSpeedMmPerSec.coerceIn(10.0, 50.0)
            val safeDur = stripDurationSec.coerceIn(1.5, 16.0)
            val isFullSheet = !hasCropX || (xEnd - xStart) >= fullW * 0.78
            val grid = EcgSignalDsp.calibrateGlobalGrid2D(
                prep.gridColProfile,
                prep.gridRowProfile,
                fullW,
                fullH,
                safeSpeed,
                if (isFullSheet) safeDur else (safeDur * (fullW.toDouble() / max(1, w).toDouble())).coerceIn(4.0, 12.0),
                is12LeadGrid = (fullW.toDouble() / max(1, fullH).toDouble()) in 1.1..2.1 && hasCropY && (bandBot - bandTop) < fullH * 0.40
            )

            // Slice ink vertically & horizontally to crop box [xStart..xEnd, bandTop..bandBot]
            val subH = bandBot - bandTop + 1
            val subInk = FloatArray(w * subH)
            for (y in 0 until subH) {
                System.arraycopy(prep.ink, (bandTop + y) * fullW + xStart, subInk, y * w, w)
            }

            var cvLabelUsed = false
            val trace = EcgSignalDsp.trackWaveformViterbi(
                ink = subInk,
                w = w,
                h = subH,
                bandTop = 0,
                bandBottom = subH - 1,
                pxPerMmX = grid.pxPerMmX,
                pxPerMmY = grid.pxPerMmY
            ) { colInk, cw, states, baseState ->
                val ok = suppressDisconnectedLabelsOpenCv(colInk, cw, states, baseState, grid.pxPerMmX, grid.pxPerMmY)
                if (ok) cvLabelUsed = true
                ok
            }

            val out = EcgSignalDsp.analyzeSignalFromTrace(
                rawY = trace.rawY,
                upperEnvY = trace.upperEnvY,
                lowerEnvY = trace.lowerEnvY,
                pxPerMmXRaw = grid.pxPerMmX,
                pxPerMmYRaw = grid.pxPerMmY,
                paperSpeedMmPerSec = safeSpeed,
                gridCalibrated = grid.gridCalibrated,
                grid2DLocked = grid.grid2DLocked,
                clippedEdge = trace.clippedEdge,
                activeCols = trace.activeCols
            )

            val (ov, pk) = buildOverlayArrays(out.smoothTraceY, out.rPeaksCol, xStart, bandTop, w, frame)
            EcgSignalDsp.toJsonObject(
                out = out,
                openCvUsed = prep.openCvUsed || cvLabelUsed,
                bandTopRatio = bandTop.toDouble() / fullH.toDouble(),
                bandBottomRatio = bandBot.toDouble() / fullH.toDouble(),
                cropLeftRatio = xStart.toDouble() / fullW.toDouble(),
                cropRightRatio = xEnd.toDouble() / fullW.toDouble(),
                overlayNormX = ov.first,
                overlayNormY = ov.second,
                rPeakNormX = pk.first,
                rPeakNormY = pk.second
            ).toString()
        } catch (e: Exception) {
            errorJson(e.message ?: "Offline ECG image analysis failed")
        }
    }

    /**
     * Batch 12-Lead Grid Scanner:
     * Decodes, EXIF-orients, deskews, preprocesses with OpenCV 4.10.0, and calibrates
     * global 2D comb-filter grid pitch ONCE — then slices & tracks all 12 (or 13) leads
     * sharing the exact same millimeter scale! ~10x faster and immune to per-cell scaling distortion.
     */
    private fun resampleMmTo100HzMv(samplesMmY: DoubleArray, durationSec: Double, gainMmPerMv: Int): FloatArray {
        val n = samplesMmY.size
        if (n < 4 || durationSec <= 0.2) return FloatArray(0)
        val safeGain = gainMmPerMv.toDouble().coerceIn(2.5, 25.0)
        val targetN = (durationSec * 100.0).roundToInt().coerceIn(50, 1000)
        val out = FloatArray(targetN)
        val scale = (n - 1).toDouble() / (targetN - 1).coerceAtLeast(1).toDouble()
        for (i in 0 until targetN) {
            val pos = i * scale
            val i0 = pos.toInt().coerceIn(0, n - 1)
            val i1 = (i0 + 1).coerceAtMost(n - 1)
            val frac = pos - i0
            val mm = samplesMmY[i0] * (1.0 - frac) + samplesMmY[i1] * frac
            out[i] = (mm / safeGain).toFloat().coerceIn(-5.0f, 5.0f)
        }
        return out
    }

    fun analyzeEcg12LeadGridOffline(
        base64Image: String?,
        layoutMode: String = "grid_4x3_rhythm",
        paperSpeedMmPerSec: Double = 25.0,
        cropTopRatio: Double = 0.04,
        cropBottomRatio: Double = 0.94,
        cropLeftRatio: Double = 0.02,
        cropRightRatio: Double = 0.98,
        rotationDeg: Double = 0.0,
        context: Context? = null
    ): String {
        return try {
            var frame = decodeAndOrientBitmap(base64Image, rotationDeg)
                ?: return errorJson("Could not decode ECG image")

            var prep = preprocessPixels(frame.pixels, frame.fullW, frame.fullH)
            if (abs(rotationDeg) < 0.25) {
                val autoDeg = EcgSignalDsp.estimateAutoDeskewDeg(prep.ink, frame.fullW, frame.fullH)
                if (abs(autoDeg) >= 0.5) {
                    decodeAndOrientBitmap(base64Image, autoDeg)?.let { rotated ->
                        frame = rotated
                        prep = preprocessPixels(frame.pixels, frame.fullW, frame.fullH)
                    }
                }
            }

            val fullW = frame.fullW
            val fullH = frame.fullH
            val safeSpeed = paperSpeedMmPerSec.coerceIn(10.0, 50.0)
            val normMode = when (layoutMode) {
                "grid_4x3" -> "grid_4x3"
                "grid_4x3_3rhythm" -> "grid_4x3_3rhythm"
                "grid_6x2" -> "grid_6x2"
                "grid_6x2_rhythm" -> "grid_6x2_rhythm"
                "stacked_4_rows" -> "stacked_4_rows"
                else -> "grid_4x3_rhythm"
            }

            val top = cropTopRatio.coerceIn(0.0, 0.85)
            val bottom = cropBottomRatio.coerceIn(top + 0.15, 1.0)
            val left = cropLeftRatio.coerceIn(0.0, 0.85)
            val right = cropRightRatio.coerceIn(left + 0.15, 1.0)

            // Global 2D comb-filter grid calibration ONCE for the whole 12-lead sheet (~10s @ 25 mm/s)
            val grid = EcgSignalDsp.calibrateGlobalGrid2D(
                prep.gridColProfile,
                prep.gridRowProfile,
                fullW,
                fullH,
                safeSpeed,
                expectedDurationSec = 10.0 / (safeSpeed / 25.0).coerceAtLeast(1.0),
                is12LeadGrid = true
            )

            val rowCount = when (normMode) {
                "grid_4x3" -> 3
                "grid_4x3_3rhythm", "grid_6x2" -> 6
                "grid_6x2_rhythm" -> 7
                else -> 4
            }
            val colCount = if (normMode == "grid_6x2" || normMode == "grid_6x2_rhythm") 2.0 else 4.0
            val totalH = bottom - top
            val totalW = right - left
            val rowH = totalH / rowCount.toDouble()
            val colW = totalW / colCount

            val cellsArray = JSONArray()
            val leads100HzMv = HashMap<String, FloatArray>(12)
            var okCount = 0

            fun scanCell(leadName: String, col: Int, row: Int, cTop: Double, cBot: Double, cLeft: Double, cRight: Double) {
                val effLeft = if (cLeft <= 0.03) minOf(cRight - 0.05, cLeft + 0.012) else cLeft
                val effRight = if (cRight >= 0.97) maxOf(effLeft + 0.05, cRight - 0.012) else cRight
                val x0 = (fullW * effLeft).roundToInt().coerceIn(0, fullW - 16)
                val x1 = (fullW * effRight).roundToInt().coerceIn(x0 + 16, fullW)
                val y0 = (fullH * cTop).roundToInt().coerceIn(0, fullH - 12)
                val y1 = (fullH * cBot).roundToInt().coerceIn(y0 + 12, fullH)
                val cw = x1 - x0
                val ch = y1 - y0
                val subInk = FloatArray(cw * ch)
                for (yy in 0 until ch) {
                    System.arraycopy(prep.ink, (y0 + yy) * fullW + x0, subInk, yy * cw, cw)
                }
                var cvUsed = prep.openCvUsed
                val trace = EcgSignalDsp.trackWaveformViterbi(
                    ink = subInk,
                    w = cw,
                    h = ch,
                    bandTop = 0,
                    bandBottom = ch - 1,
                    pxPerMmX = grid.pxPerMmX,
                    pxPerMmY = grid.pxPerMmY
                ) { colInk, w2, states, baseState ->
                    val ok = suppressDisconnectedLabelsOpenCv(colInk, w2, states, baseState, grid.pxPerMmX, grid.pxPerMmY)
                    if (ok) cvUsed = true
                    ok
                }
                val out = EcgSignalDsp.analyzeSignalFromTrace(
                    rawY = trace.rawY,
                    upperEnvY = trace.upperEnvY,
                    lowerEnvY = trace.lowerEnvY,
                    pxPerMmXRaw = grid.pxPerMmX,
                    pxPerMmYRaw = grid.pxPerMmY,
                    paperSpeedMmPerSec = safeSpeed,
                    gridCalibrated = grid.gridCalibrated,
                    grid2DLocked = grid.grid2DLocked,
                    clippedEdge = trace.clippedEdge,
                    activeCols = trace.activeCols,
                    leadNameHint = leadName
                )
                if (out.ok) {
                    okCount++
                    if (out.signal100HzMv.size >= 16) {
                        leads100HzMv[leadName] = out.signal100HzMv
                    } else if (out.samplesMmY.size >= 8 && out.durationSec > 0.3) {
                        // Fallback only when signal100HzMv unavailable: samplesMmY is ALREADY normalized to 10 mm/mV!
                        val wf = resampleMmTo100HzMv(out.samplesMmY, out.durationSec, 10)
                        if (wf.isNotEmpty()) leads100HzMv[leadName] = wf
                    }
                }
                val (ov, pk) = if (out.ok) buildOverlayArrays(out.smoothTraceY, out.rPeaksCol, x0, y0, cw, frame)
                    else Pair(Pair(JSONArray(), JSONArray()), Pair(JSONArray(), JSONArray()))

                val analysisObj = EcgSignalDsp.toJsonObject(
                    out = out,
                    openCvUsed = cvUsed,
                    bandTopRatio = cTop,
                    bandBottomRatio = cBot,
                    cropLeftRatio = cLeft,
                    cropRightRatio = cRight,
                    overlayNormX = ov.first,
                    overlayNormY = ov.second,
                    rPeakNormX = pk.first,
                    rPeakNormY = pk.second
                )
                cellsArray.put(JSONObject().apply {
                    put("leadName", leadName)
                    put("gridCol", col)
                    put("gridRow", row)
                    put("topRatio", EcgSignalDsp.round4(cTop))
                    put("bottomRatio", EcgSignalDsp.round4(cBot))
                    put("leftRatio", EcgSignalDsp.round4(cLeft))
                    put("rightRatio", EcgSignalDsp.round4(cRight))
                    put("analysis", analysisObj)
                })
            }

            fun rowBandEnergy(cTop: Double, cBot: Double): Double {
                val y0 = (fullH * cTop).roundToInt().coerceIn(0, fullH - 2)
                val y1 = (fullH * cBot).roundToInt().coerceIn(y0 + 1, fullH)
                val x0 = (fullW * left).roundToInt().coerceIn(0, fullW - 2)
                val x1 = (fullW * right).roundToInt().coerceIn(x0 + 1, fullW)
                var sum = 0.0
                var cnt = 0
                var yy = y0
                while (yy < y1) {
                    val off = yy * fullW
                    var xx = x0
                    while (xx < x1) {
                        sum += prep.ink[off + xx]
                        cnt++
                        xx += 2
                    }
                    yy += 2
                }
                return if (cnt > 0) sum / cnt else 0.0
            }

            if (normMode == "stacked_4_rows") {
                val stackedNames = listOf("V1", "V2", "V3", "Rhythm II")
                for (rIdx in 0 until 4) {
                    scanCell(
                        leadName = stackedNames[rIdx],
                        col = -1,
                        row = rIdx,
                        cTop = top + rIdx * rowH,
                        cBot = if (rIdx == 3) bottom else top + (rIdx + 1) * rowH,
                        cLeft = left,
                        cRight = right
                    )
                }
            } else if (normMode == "grid_6x2" || normMode == "grid_6x2_rhythm") {
                for ((leadName, col, row) in GRID_6X2_CELLS) {
                    scanCell(
                        leadName = leadName,
                        col = col,
                        row = row,
                        cTop = top + row * rowH,
                        cBot = top + (row + 1) * rowH,
                        cLeft = left + col * colW,
                        cRight = left + (col + 1) * colW
                    )
                }
                if (normMode == "grid_6x2_rhythm") {
                    val topEnergies = (0..5).map { r -> rowBandEnergy(top + r * rowH, top + (r + 1) * rowH) }.sorted()
                    val medTopEnergy = topEnergies[2]
                    val r6Energy = rowBandEnergy(top + 6 * rowH, bottom)
                    if (medTopEnergy <= 1e-4 || r6Energy >= medTopEnergy * 0.14) {
                        scanCell(
                            leadName = "Rhythm II",
                            col = -1,
                            row = 6,
                            cTop = top + 6 * rowH,
                            cBot = bottom,
                            cLeft = left,
                            cRight = right
                        )
                    }
                }
            } else {
                for ((leadName, col, row) in GRID_12_CELLS) {
                    scanCell(
                        leadName = leadName,
                        col = col,
                        row = row,
                        cTop = top + row * rowH,
                        cBot = top + (row + 1) * rowH,
                        cLeft = left + col * colW,
                        cRight = left + (col + 1) * colW
                    )
                }
                if (normMode == "grid_4x3_rhythm") {
                    val topEnergies = listOf(0, 1, 2).map { r -> rowBandEnergy(top + r * rowH, top + (r + 1) * rowH) }.sorted()
                    val medTopEnergy = topEnergies[1]
                    val r3Energy = rowBandEnergy(top + 3 * rowH, bottom)
                    if (medTopEnergy <= 1e-4 || r3Energy >= medTopEnergy * 0.14) {
                        scanCell(
                            leadName = "Rhythm II",
                            col = -1,
                            row = 3,
                            cTop = top + 3 * rowH,
                            cBot = bottom,
                            cLeft = left,
                            cRight = right
                        )
                    }
                } else if (normMode == "grid_4x3_3rhythm") {
                    val topEnergies = listOf(0, 1, 2).map { r -> rowBandEnergy(top + r * rowH, top + (r + 1) * rowH) }.sorted()
                    val medTopEnergy = topEnergies[1]
                    val r4Energy = rowBandEnergy(top + 4 * rowH, top + 5 * rowH)
                    if (medTopEnergy <= 1e-4 || r4Energy >= medTopEnergy * 0.14) {
                        // 6-row ECG (3 rows of 12 leads + 3 rhythm strips V1, II, V5) -> middle rhythm strip (row 4) is Lead II
                        scanCell(
                            leadName = "Rhythm II",
                            col = -1,
                            row = 3,
                            cTop = top + 4 * rowH,
                            cBot = top + 5 * rowH,
                            cLeft = left,
                            cRight = right
                        )
                    }
                }
            }

            val resnetPred = if (context != null && leads100HzMv.isNotEmpty()) {
                EcgResNetTfliteEngine.predict12Lead(context, leads100HzMv, normMode)
            } else null

            val resnetJson = if (resnetPred != null && resnetPred.available) {
                JSONObject().apply {
                    put("available", true)
                    put("ensembleActive", resnetPred.ensembleActive)
                    put("inferenceMs", resnetPred.inferenceMs)
                    val probsObj = JSONObject()
                    for ((k, v) in resnetPred.probabilities) probsObj.put(k, v)
                    put("probabilities", probsObj)
                    val topArr = JSONArray()
                    for ((lbl, pr) in resnetPred.topLabels) {
                        topArr.put(JSONObject().apply {
                            put("label", lbl)
                            put("prob", pr)
                        })
                    }
                    put("topLabels", topArr)
                }
            } else {
                JSONObject().apply { put("available", false) }
            }

            JSONObject().apply {
                put("ok", okCount > 0)
                put("layoutMode", normMode)
                put("globalPxPerMm", EcgSignalDsp.round2(grid.pxPerMmX))
                put("globalPxPerMmY", EcgSignalDsp.round2(grid.pxPerMmY))
                put("gridCalibrated", grid.gridCalibrated)
                put("grid2DLocked", grid.grid2DLocked)
                put("openCvUsed", prep.openCvUsed)
                put("resnet1D", resnetJson)
                put("leads", cellsArray)
            }.toString()
        } catch (e: Exception) {
            errorJson(e.message ?: "Batch 12-Lead grid analysis failed")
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
