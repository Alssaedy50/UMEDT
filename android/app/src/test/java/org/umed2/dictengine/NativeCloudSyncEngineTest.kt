package org.umed2.dictengine

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.umed2.dictengine.engine.NativeCloudSyncEngine

class NativeCloudSyncEngineTest {

    @Test
    fun canonicalizeForHash_sortsKeysAndIgnoresTransientFields() {
        val a = JSONObject()
            .put("title", "Heart Failure")
            .put("id", "tp-hf")
            .put("lastOpenedAt", "2026-01-01T00:00:00Z")
            .put("studyCount", 5)
            .toString()
        val b = JSONObject()
            .put("id", "tp-hf")
            .put("title", "Heart Failure")
            .put("lastOpenedAt", "2026-12-21T10:00:00Z")
            .put("localCachedPath", "/tmp/x")
            .toString()

        val ca = NativeCloudSyncEngine.canonicalizeForHash("topic", a)
        val cb = NativeCloudSyncEngine.canonicalizeForHash("topic", b)
        assertEquals("topic:{\"id\":\"tp-hf\",\"title\":\"Heart Failure\"}", ca)
        assertEquals(ca, cb)
        assertEquals(
            NativeCloudSyncEngine.computeEntitySha256Hex("topic", a),
            NativeCloudSyncEngine.computeEntitySha256Hex("topic", b)
        )
        assertEquals(64, NativeCloudSyncEngine.computeEntitySha256Hex("topic", a).length)
    }

    @Test
    fun computeDeterministicFastHashHex_producesStable64HexChars() {
        val h1 = NativeCloudSyncEngine.computeDeterministicFastHashHex("topic:{\"id\":\"1\"}")
        val h2 = NativeCloudSyncEngine.computeDeterministicFastHashHex("topic:{\"id\":\"1\"}")
        assertEquals(64, h1.length)
        assertEquals(h1, h2)
    }

    @Test
    fun deduplicateTopicMediaAndAttachments_removesDuplicateImagesAttachmentsAndBlocks() {
        val topic = JSONObject()
            .put("id", "tp-ecg")
            .put(
                "images",
                JSONArray()
                    .put(JSONObject().put("id", "i1").put("url", "https://example.org/ecg.png"))
                    .put(JSONObject().put("id", "i2").put("url", "https://example.org/ecg.png "))
            )
            .put(
                "attachments",
                JSONArray()
                    .put(JSONObject().put("id", "a1").put("fileName", "guide.pdf").put("contentDataUrlOrText", "https://example.org/g.pdf"))
                    .put(JSONObject().put("id", "a2").put("fileName", "guide.pdf").put("contentDataUrlOrText", "https://example.org/g.pdf"))
            )
            .put(
                "sections",
                JSONArray().put(
                    JSONObject().put("id", "s1").put(
                        "contentBlocks",
                        JSONArray()
                            .put(JSONObject().put("id", "b1").put("type", "image").put("mediaUrl", "https://example.org/x.png"))
                            .put(JSONObject().put("id", "b2").put("type", "image").put("mediaUrl", "https://example.org/x.png"))
                            .put(JSONObject().put("id", "b3").put("type", "text").put("contentEn", "Keep text"))
                    )
                )
            )
            .toString()

        val deduped = JSONObject(NativeCloudSyncEngine.deduplicateTopicMediaAndAttachmentsJson(topic))
        assertEquals(1, deduped.getJSONArray("images").length())
        assertEquals(1, deduped.getJSONArray("attachments").length())
        assertEquals(
            2,
            deduped.getJSONArray("sections").getJSONObject(0).getJSONArray("contentBlocks").length()
        )
    }
}
