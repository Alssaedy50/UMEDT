package org.umed2.dictengine.engine

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.security.MessageDigest
import java.util.Locale

/**
 * Native Kotlin Cloud Library Sync, Canonical Hashing & Deduplication Engine.
 *
 * Provides 1:1 parity with canonicalizeForHash, computeDeterministicFastHashHex,
 * computeEntitySha256, and deduplicateTopicMediaAndAttachments in
 * src/services/cloudLibrarySyncService.ts behind the exact existing UMEDT UI.
 */
object NativeCloudSyncEngine {

    private val TRANSIENT_HASH_KEYS = setOf(
        "lastOpenedAt",
        "lastStudiedAt",
        "studyCount",
        "srsData",
        "alreadyKnown",
        "mediaIdbKey",
        "coverIdbKey",
        "localCachedPath"
    )

    fun computeDeterministicFastHashHex(canonicalText: String?): String {
        val text = canonicalText ?: ""
        val len = text.length
        var h1 = (0xdeadbeefL.toInt()) xor len
        var h2 = 0x41c6ce57 xor len
        var h3 = (0x9e3779b9L.toInt()) xor len
        var h4 = (0x85ebca6bL.toInt()) xor len

        val m1 = 2654435761L.toInt()
        val m2 = 1597334677L.toInt()
        val m3 = 2246822519L.toInt()
        val m4 = 3266489917L.toInt()

        for (i in 0 until len) {
            val ch = text[i].code
            h1 = (h1 xor ch) * m1
            h2 = (h2 xor ch) * m2
            h3 = (h3 xor ch) * m3
            h4 = (h4 xor ch) * m4
        }

        val f1 = 2246822507L.toInt()
        val f2 = 3266489909L.toInt()

        val nextH1 = ((h1 xor (h1 ushr 16)) * f1) xor ((h2 xor (h2 ushr 13)) * f2)
        val nextH2 = ((h2 xor (h2 ushr 16)) * f1) xor ((nextH1 xor (nextH1 ushr 13)) * f2)
        val nextH3 = ((h3 xor (h3 ushr 16)) * f1) xor ((h4 xor (h4 ushr 13)) * f2)
        val nextH4 = ((h4 xor (h4 ushr 16)) * f1) xor ((nextH3 xor (nextH3 ushr 13)) * f2)

        h1 = nextH1
        h2 = nextH2
        h3 = nextH3
        h4 = nextH4

        fun hex(n: Int): String = String.format(Locale.ROOT, "%08x", n)
        return hex(h1) +
            hex(h2) +
            hex(h3) +
            hex(h4) +
            hex(h1 xor h3) +
            hex(h2 xor h4) +
            hex(h1 xor h4) +
            hex(h2 xor h3)
    }

    private fun serializeCanonicalValue(value: Any?, sb: StringBuilder) {
        when (value) {
            null, JSONObject.NULL -> sb.append("null")
            is Boolean -> sb.append(if (value) "true" else "false")
            is Number -> {
                val d = value.toDouble()
                if (d.isNaN() || d.isInfinite()) {
                    sb.append("null")
                } else if (value is Int || value is Long || value is Short || value is Byte) {
                    sb.append(value.toString())
                } else if (d == d.toLong().toDouble()) {
                    sb.append(d.toLong().toString())
                } else {
                    sb.append(value.toString())
                }
            }
            is String -> sb.append(JSONObject.quote(value))
            is JSONArray -> {
                sb.append('[')
                for (i in 0 until value.length()) {
                    if (i > 0) sb.append(',')
                    serializeCanonicalValue(value.opt(i), sb)
                }
                sb.append(']')
            }
            is JSONObject -> {
                sb.append('{')
                val keys = ArrayList<String>()
                val iter = value.keys()
                while (iter.hasNext()) {
                    val k = iter.next()
                    if (!TRANSIENT_HASH_KEYS.contains(k)) {
                        keys.add(k)
                    }
                }
                keys.sort()
                for (i in keys.indices) {
                    if (i > 0) sb.append(',')
                    val k = keys[i]
                    sb.append(JSONObject.quote(k))
                    sb.append(':')
                    serializeCanonicalValue(value.opt(k), sb)
                }
                sb.append('}')
            }
            else -> sb.append(JSONObject.quote(value.toString()))
        }
    }

    fun canonicalizeForHash(entityType: String?, entityJson: String?): String {
        val type = entityType ?: ""
        if (entityJson == null) return ""
        val trimmed = entityJson.trim()
        if (trimmed.isEmpty() || trimmed == "null" || trimmed == "undefined") return ""
        return try {
            val parsed = JSONTokener(trimmed).nextValue()
            if (parsed !is JSONObject && parsed !is JSONArray) {
                return parsed?.toString() ?: ""
            }
            val sb = StringBuilder(trimmed.length + type.length + 2)
            sb.append(type).append(':')
            serializeCanonicalValue(parsed, sb)
            sb.toString()
        } catch (_: Exception) {
            entityJson
        }
    }

    fun computeEntitySha256Hex(entityType: String?, entityJson: String?): String {
        return try {
            val canonical = canonicalizeForHash(entityType, entityJson)
            val digest = MessageDigest.getInstance("SHA-256")
                .digest(canonical.toByteArray(Charsets.UTF_8))
            val sb = StringBuilder(digest.size * 2)
            for (b in digest) {
                sb.append(String.format(Locale.ROOT, "%02x", b))
            }
            sb.toString()
        } catch (_: Exception) {
            ""
        }
    }

    private fun optNonEmpty(obj: JSONObject, key: String): String {
        if (!obj.has(key) || obj.isNull(key)) return ""
        return obj.optString(key, "")
    }

    fun deduplicateTopicMediaAndAttachmentsJson(topicJson: String?): String {
        if (topicJson.isNullOrBlank()) return "{}"
        return try {
            val topic = JSONObject(topicJson)

            // 1. Deduplicate images
            val seenImageHashes = HashSet<String>()
            val dedupedImages = JSONArray()
            val images = topic.optJSONArray("images")
            if (images != null) {
                for (i in 0 until images.length()) {
                    val img = images.optJSONObject(i) ?: continue
                    val url = optNonEmpty(img, "url")
                    if (url.isEmpty()) continue
                    val hash = computeDeterministicFastHashHex("img:${url.trim()}")
                    if (seenImageHashes.add(hash)) {
                        dedupedImages.put(img)
                    }
                }
            }
            topic.put("images", dedupedImages)

            // 2. Deduplicate attachments
            val seenAttachmentHashes = HashSet<String>()
            val dedupedAttachments = JSONArray()
            val attachments = topic.optJSONArray("attachments")
            if (attachments != null) {
                for (i in 0 until attachments.length()) {
                    val att = attachments.optJSONObject(i) ?: continue
                    val content = optNonEmpty(att, "contentDataUrlOrText")
                    val fileName = optNonEmpty(att, "fileName")
                    if (content.isEmpty() && fileName.isEmpty()) continue
                    val hash = computeDeterministicFastHashHex("att:$fileName:$content")
                    if (seenAttachmentHashes.add(hash)) {
                        dedupedAttachments.put(att)
                    }
                }
            }
            topic.put("attachments", dedupedAttachments)

            // 3. Deduplicate inline media blocks inside sections
            val sections = topic.optJSONArray("sections")
            if (sections != null) {
                for (s in 0 until sections.length()) {
                    val sec = sections.optJSONObject(s) ?: continue
                    val blocks = sec.optJSONArray("contentBlocks")
                    if (blocks == null || blocks.length() == 0) continue
                    val seenBlockMediaHashes = HashSet<String>()
                    val filteredBlocks = JSONArray()
                    for (b in 0 until blocks.length()) {
                        val blk = blocks.optJSONObject(b)
                        if (blk == null) {
                            filteredBlocks.put(blocks.opt(b))
                            continue
                        }
                        val blkType = optNonEmpty(blk, "type")
                        if (blkType == "image" || blkType == "attachment" || blkType == "audio") {
                            val mediaKey = optNonEmpty(blk, "mediaIdbKey")
                                .ifEmpty { optNonEmpty(blk, "mediaUrl") }
                                .ifEmpty { optNonEmpty(blk, "imageUrl") }
                            if (mediaKey.isNotEmpty()) {
                                val mHash = computeDeterministicFastHashHex("$blkType:$mediaKey")
                                if (!seenBlockMediaHashes.add(mHash)) {
                                    continue
                                }
                            }
                        }
                        filteredBlocks.put(blk)
                    }
                    sec.put("contentBlocks", filteredBlocks)
                }
            }

            topic.toString()
        } catch (_: Exception) {
            topicJson
        }
    }
}
