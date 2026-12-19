package org.umed2.dictengine.nativebridge

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore AES/GCM/NoPadding encryption manager
 * for protecting sensitive secrets (such as Telegram backup bot tokens).
 */
object KeystoreCryptoManager {

    private const val KEYSTORE_ALIAS = "UMEDT_BOT_TOKEN_KEY_V1"
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"

    @Throws(Exception::class)
    private fun getOrCreateKeystoreSecretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE)
        keyStore.load(null)
        if (!keyStore.containsAlias(KEYSTORE_ALIAS)) {
            val keyGenerator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                ANDROID_KEYSTORE
            )
            val spec = KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            keyGenerator.init(spec)
            return keyGenerator.generateKey()
        }
        val entry = keyStore.getEntry(KEYSTORE_ALIAS, null) as KeyStore.SecretKeyEntry
        return entry.secretKey
    }

    fun encryptSecretWithKeystore(plainText: String?): String {
        val res = JSONObject()
        try {
            if (plainText.isNullOrEmpty()) {
                res.put("ok", true)
                res.put("cipherText", "")
                return res.toString()
            }
            val secretKey = getOrCreateKeystoreSecretKey()
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey)
            val iv = cipher.iv
            val encryptedBytes = cipher.doFinal(plainText.toByteArray(StandardCharsets.UTF_8))
            val ivBase64 = Base64.encodeToString(iv, Base64.NO_WRAP)
            val ctBase64 = Base64.encodeToString(encryptedBytes, Base64.NO_WRAP)
            res.put("ok", true)
            res.put("cipherText", "aks_v1:$ivBase64:$ctBase64")
        } catch (_: Exception) {
            try {
                res.put("ok", false)
                res.put("error", "Keystore encryption error")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }

    fun decryptSecretWithKeystore(encryptedPayload: String?): String {
        val res = JSONObject()
        try {
            if (encryptedPayload.isNullOrEmpty()) {
                res.put("ok", true)
                res.put("plainText", "")
                return res.toString()
            }
            if (!encryptedPayload.startsWith("aks_v1:")) {
                res.put("ok", false)
                res.put("error", "Invalid Keystore envelope")
                return res.toString()
            }
            val parts = encryptedPayload.split(":", limit = 3)
            if (parts.size != 3) {
                res.put("ok", false)
                res.put("error", "Malformed Keystore payload")
                return res.toString()
            }
            val iv = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipherBytes = Base64.decode(parts[2], Base64.NO_WRAP)
            val secretKey = getOrCreateKeystoreSecretKey()
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            val spec = GCMParameterSpec(128, iv)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, spec)
            val plainBytes = cipher.doFinal(cipherBytes)
            res.put("ok", true)
            res.put("plainText", String(plainBytes, StandardCharsets.UTF_8))
        } catch (_: Exception) {
            try {
                res.put("ok", false)
                res.put("error", "Keystore decryption error")
            } catch (_: Exception) {
            }
        }
        return res.toString()
    }
}
