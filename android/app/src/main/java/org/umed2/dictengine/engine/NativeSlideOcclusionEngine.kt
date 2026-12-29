package org.umed2.dictengine.engine

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * 100% Offline Google ML Kit Text Recognition (Latin OCR) Slide Auto-Mask Engine.
 * Reads actual printed medical/anatomical/radiology text labels on both light and dark slides
 * with zero internet or API key, completely ignoring black pointer/leader lines, arrows, and diagrams.
 */
object NativeSlideOcclusionEngine {

    private fun round2(v: Double): Double = (v * 100.0).roundToInt() / 100.0

    private data class MaskBox(
        val x: Double,
        val y: Double,
        val w: Double,
        val h: Double,
        val angle: Double?,
        val label: String
    )

    private fun isWatermarkOrNoise(rawText: String, yPct: Double, hPct: Double): Boolean {
        val t = rawText.trim().lowercase()
        if (t.isEmpty()) return true
        if (t.length == 1 && !t[0].isLetterOrDigit()) return true
        if (yPct >= 88.0 && hPct <= 4.5 && (
                t.contains("shutterstock") ||
                    t.contains("credit:") ||
                    t.contains("getty") ||
                    t.contains("alamy") ||
                    t.contains("dreamstime") ||
                    t.contains("istock")
                )
        ) {
            return true
        }
        return false
    }

    private fun computeTiltDeg(corners: Array<android.graphics.Point>?): Double? {
        if (corners == null || corners.size < 2) return null
        val dx = (corners[1].x - corners[0].x).toDouble()
        val dy = (corners[1].y - corners[0].y).toDouble()
        if (abs(dx) < 8.0 && abs(dy) < 8.0) return null
        val deg = Math.toDegrees(atan2(dy, dx))
        return if (abs(deg) in 3.5..45.0) round2(deg) else null
    }

    private fun pushRect(
        out: MutableList<MaskBox>,
        rect: android.graphics.Rect?,
        corners: Array<android.graphics.Point>?,
        rawText: String,
        imgW: Double,
        imgH: Double
    ) {
        if (rect == null) return
        val xPct = (rect.left.toDouble() / imgW) * 100.0
        val yPct = (rect.top.toDouble() / imgH) * 100.0
        val wPct = (rect.width().toDouble() / imgW) * 100.0
        val hPct = (rect.height().toDouble() / imgH) * 100.0

        if (wPct < 0.8 || hPct < 0.8 || wPct > 65.0 || hPct > 35.0) return
        if (isWatermarkOrNoise(rawText, yPct, hPct)) return

        val padX = min(0.9, max(0.45, wPct * 0.04))
        val padY = min(0.75, max(0.35, hPct * 0.08))
        val fx = max(0.0, xPct - padX)
        val fy = max(0.0, yPct - padY)
        val fw = min(100.0 - fx, wPct + padX * 2.0)
        val fh = min(100.0 - fy, hPct + padY * 2.0)

        val cleanLabel = rawText.replace("\n", " ").replace(Regex("\\s+"), " ").trim().take(60)
        out.add(
            MaskBox(
                x = round2(fx),
                y = round2(fy),
                w = round2(fw),
                h = round2(fh),
                angle = computeTiltDeg(corners),
                label = cleanLabel
            )
        )
    }

    fun detectSlideTextMasksOffline(base64Image: String?): String {
        val out = JSONObject()
        var bmp: Bitmap? = null
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            if (base64Image.isNullOrBlank()) {
                return errorJson("Empty image payload")
            }
            val cleanB64 = if (base64Image.contains(",")) {
                base64Image.substringAfter(",")
            } else {
                base64Image
            }.trim()

            val bytes = Base64.decode(cleanB64, Base64.DEFAULT)
            if (bytes.isEmpty()) return errorJson("Invalid image bytes")

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            val srcW = bounds.outWidth
            val srcH = bounds.outHeight
            if (srcW < 40 || srcH < 40) return errorJson("Image too small")

            var sampleSize = 1
            while (srcW / sampleSize > 1800 || srcH / sampleSize > 1400) {
                sampleSize *= 2
            }

            bmp = BitmapFactory.decodeByteArray(
                bytes,
                0,
                bytes.size,
                BitmapFactory.Options().apply {
                    inSampleSize = sampleSize
                    inPreferredConfig = Bitmap.Config.ARGB_8888
                }
            ) ?: return errorJson("Failed to decode slide bitmap")

            val imgW = bmp.width.toDouble()
            val imgH = bmp.height.toDouble()

            val inputImage = InputImage.fromBitmap(bmp, 0)
            val visionText: Text = Tasks.await(recognizer.process(inputImage), 12, TimeUnit.SECONDS)

            val boxes = mutableListOf<MaskBox>()
            for (block in visionText.textBlocks) {
                val bRect = block.boundingBox ?: continue
                val bHPct = (bRect.height().toDouble() / imgH) * 100.0
                val lines = block.lines

                // If ML Kit grouped two separate stacked labels into one tall block (>10.5% height or >3 lines),
                // split into individual lines so adjacent terms never fuse into one giant box.
                val shouldSplitByLines = lines.size > 3 || (lines.size >= 2 && bHPct > 10.5)
                if (shouldSplitByLines) {
                    for (line in lines) {
                        pushRect(boxes, line.boundingBox, line.cornerPoints, line.text, imgW, imgH)
                    }
                } else {
                    pushRect(boxes, bRect, block.cornerPoints, block.text, imgW, imgH)
                }
            }

            // Sort top-to-bottom, left-to-right for clean numbering
            val sorted = boxes.sortedWith(
                compareBy<MaskBox>({ (it.y / 6.0).roundToInt() }, { it.x })
            ).take(48)

            val masksArr = JSONArray()
            for (m in sorted) {
                val obj = JSONObject()
                obj.put("x", m.x)
                obj.put("y", m.y)
                obj.put("w", m.w)
                obj.put("h", m.h)
                if (m.angle != null) obj.put("angle", m.angle)
                if (m.label.isNotBlank()) obj.put("label", m.label)
                masksArr.put(obj)
            }

            out.put("ok", true)
            out.put("engine", "mlkit_ocr_offline")
            out.put("masks", masksArr)
            return out.toString()
        } catch (e: Exception) {
            return errorJson(e.message ?: "Offline ML Kit OCR detection failed")
        } finally {
            try {
                recognizer.close()
            } catch (_: Throwable) {
            }
            try {
                bmp?.recycle()
            } catch (_: Throwable) {
            }
        }
    }

    private fun errorJson(msg: String): String {
        val obj = JSONObject()
        obj.put("ok", false)
        obj.put("engine", "mlkit_ocr_offline")
        obj.put("error", msg)
        obj.put("masks", JSONArray())
        return obj.toString()
    }
}
