package org.umed2.dictengine.storage

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/**
 * Durable native SQLite storage layer for UMEDT (Phase 2).
 * Provides transactional key-value JSON snapshots and verified UMED package registry
 * immune to WebView localStorage eviction.
 */
class NativeUmedtDatabase(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    companion object {
        private const val DB_NAME = "umedt_native_v2.db"
        private const val DB_VERSION = 1
        private const val TABLE_KV = "kv_store"
        private const val TABLE_PACKAGES = "package_registry"
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_KV (
                store_key TEXT PRIMARY KEY NOT NULL,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_PACKAGES (
                package_id TEXT PRIMARY KEY NOT NULL,
                package_name TEXT NOT NULL,
                package_version TEXT NOT NULL,
                sha256_hex TEXT NOT NULL,
                schema_version INTEGER NOT NULL,
                installed_at INTEGER NOT NULL,
                manifest_json TEXT NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        onCreate(db)
    }

    @Synchronized
    fun putItem(key: String?, valueJson: String?): Boolean {
        if (key.isNullOrBlank() || valueJson == null) return false
        return try {
            val values = ContentValues().apply {
                put("store_key", key.trim())
                put("value_json", valueJson)
                put("updated_at", System.currentTimeMillis())
            }
            writableDatabase.insertWithOnConflict(
                TABLE_KV,
                null,
                values,
                SQLiteDatabase.CONFLICT_REPLACE
            ) >= 0L
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun getItem(key: String?): String? {
        if (key.isNullOrBlank()) return null
        return try {
            readableDatabase.query(
                TABLE_KV,
                arrayOf("value_json"),
                "store_key = ?",
                arrayOf(key.trim()),
                null,
                null,
                null,
                "1"
            ).use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    fun removeItem(key: String?): Boolean {
        if (key.isNullOrBlank()) return false
        return try {
            writableDatabase.delete(TABLE_KV, "store_key = ?", arrayOf(key.trim())) > 0
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun recordInstalledPackage(
        packageId: String,
        packageName: String,
        packageVersion: String,
        sha256Hex: String,
        schemaVersion: Int,
        manifestJson: String
    ): Boolean {
        return try {
            val values = ContentValues().apply {
                put("package_id", packageId)
                put("package_name", packageName)
                put("package_version", packageVersion)
                put("sha256_hex", sha256Hex)
                put("schema_version", schemaVersion)
                put("installed_at", System.currentTimeMillis())
                put("manifest_json", manifestJson)
            }
            writableDatabase.insertWithOnConflict(
                TABLE_PACKAGES,
                null,
                values,
                SQLiteDatabase.CONFLICT_REPLACE
            ) >= 0L
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    fun getStatsJson(): String {
        val res = JSONObject()
        try {
            var kvCount = 0
            var totalBytes = 0L
            readableDatabase.rawQuery(
                "SELECT COUNT(*), COALESCE(SUM(LENGTH(value_json)), 0) FROM $TABLE_KV",
                null
            ).use { c ->
                if (c.moveToFirst()) {
                    kvCount = c.getInt(0)
                    totalBytes = c.getLong(1)
                }
            }
            var pkgCount = 0
            readableDatabase.rawQuery("SELECT COUNT(*) FROM $TABLE_PACKAGES", null).use { c ->
                if (c.moveToFirst()) {
                    pkgCount = c.getInt(0)
                }
            }
            val keysArr = JSONArray()
            readableDatabase.rawQuery(
                "SELECT store_key FROM $TABLE_KV ORDER BY updated_at DESC LIMIT 50",
                null
            ).use { c ->
                while (c.moveToNext()) {
                    keysArr.put(c.getString(0))
                }
            }
            res.put("ok", true)
            res.put("dbName", DB_NAME)
            res.put("dbVersion", DB_VERSION)
            res.put("kvCount", kvCount)
            res.put("totalCharsStored", totalBytes)
            res.put("installedPackagesCount", pkgCount)
            res.put("recentKeys", keysArr)
        } catch (e: Exception) {
            res.put("ok", false)
            res.put("error", e.message ?: "SQLite stats error")
        }
        return res.toString()
    }
}
