package com.cbantoine.pilot.control

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import com.cbantoine.pilot.agent.AgentConfig
import com.cbantoine.pilot.agent.Models
import org.json.JSONArray
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Pilot's settings, the facts it remembers, and the API key (encrypted with a key that never leaves the phone). */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("pilot", Context.MODE_PRIVATE)

    var model: String
        get() = prefs.getString("model", null)?.takeIf { it in Models.all } ?: Models.DEFAULT
        set(v) = prefs.edit { putString("model", v) }

    /** low, medium or high. */
    var effort: String
        get() = prefs.getString("effort", "medium") ?: "medium"
        set(v) = prefs.edit { putString("effort", v) }

    var confirmRisky: Boolean
        get() = prefs.getBoolean("confirm", true)
        set(v) = prefs.edit { putBoolean("confirm", v) }

    var fast: Boolean
        get() = prefs.getBoolean("fast", false)
        set(v) = prefs.edit { putBoolean("fast", v) }

    /** When to read replies aloud: voice (after voice commands), always, never. */
    var speak: String
        get() = prefs.getString("speak", "voice") ?: "voice"
        set(v) = prefs.edit { putString("speak", v) }

    /** After answering a voice command out loud, listen for the next one. */
    var keepListening: Boolean
        get() = prefs.getBoolean("keep_listening", false)
        set(v) = prefs.edit { putBoolean("keep_listening", v) }

    var maxSteps: Int
        get() = prefs.getInt("max_steps", 40)
        set(v) = prefs.edit { putInt("max_steps", v.coerceIn(5, 100)) }

    var setupSeen: Boolean
        get() = prefs.getBoolean("setup_seen", false)
        set(v) = prefs.edit { putBoolean("setup_seen", v) }

    /** Only the e2e test build reads this: where to send Claude requests instead of Anthropic. */
    var testBaseUrl: String?
        get() = prefs.getString("test_base_url", null)
        set(v) = prefs.edit { if (v == null) remove("test_base_url") else putString("test_base_url", v) }

    fun config() = AgentConfig(model = model, effort = effort, confirmRisky = confirmRisky, maxSteps = maxSteps, fast = fast)

    // ── API key ───────────────────────────────────────────────────────────────────────────────────

    fun apiKey(): String? = prefs.getString("api_key", null)?.let(Secret::decrypt)?.takeIf { it.isNotBlank() }

    fun setApiKey(key: String?) = prefs.edit {
        val k = key?.trim()
        if (k.isNullOrEmpty()) remove("api_key") else putString("api_key", Secret.encrypt(k))
    }

    // ── Remembered facts ──────────────────────────────────────────────────────────────────────────

    fun memories(): List<String> = runCatching {
        val a = JSONArray(prefs.getString("memories", "[]"))
        List(a.length()) { a.getString(it) }
    }.getOrDefault(emptyList())

    private fun saveMemories(list: List<String>) = prefs.edit { putString("memories", JSONArray(list).toString()) }

    fun remember(fact: String): String {
        val f = fact.trim().take(300)
        val list = memories()
        if (list.any { it.equals(f, ignoreCase = true) }) return "Already saved."
        saveMemories((list + f).takeLast(100))
        return "Saved: $f"
    }

    fun forget(words: String): String {
        val w = words.trim().lowercase()
        val list = memories()
        val kept = list.filterNot { it.lowercase().contains(w) }
        if (kept.size == list.size) return "Nothing saved matches \"$words\"."
        saveMemories(kept)
        return "Forgot ${list.size - kept.size} saved fact(s)."
    }

    fun removeMemory(index: Int) {
        val list = memories().toMutableList()
        if (index in list.indices) {
            list.removeAt(index)
            saveMemories(list)
        }
    }

    fun clearMemories() = saveMemories(emptyList())
}

/** AES-GCM with a key kept in Android's keystore. */
private object Secret {
    private const val ALIAS = "pilot-api-key"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun encrypt(plain: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val body = c.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(c.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(body, Base64.NO_WRAP)
    }

    fun decrypt(stored: String): String? = runCatching {
        val (iv, body) = stored.split(":", limit = 2)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        String(c.doFinal(Base64.decode(body, Base64.NO_WRAP)), Charsets.UTF_8)
    }.getOrNull()
}
