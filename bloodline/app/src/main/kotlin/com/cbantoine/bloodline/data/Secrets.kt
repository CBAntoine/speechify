package com.cbantoine.bloodline.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import bloodline.solana.Keypair
import bloodline.solana.Signer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** AES-GCM with a key that lives in Android's keystore and never leaves the phone. */
object Secrets {
    private const val ALIAS = "bloodline-secrets"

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

    fun encrypt(plain: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(plain)
        return Base64.encodeToString(out, Base64.NO_WRAP)
    }

    fun decrypt(text: String): ByteArray {
        val raw = Base64.decode(text, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
        return c.doFinal(raw, 12, raw.size - 12)
    }
}

/**
 * The bot's own Solana wallet. Its secret is encrypted at rest and decrypted only for the instant
 * it signs; nothing ever sends it anywhere. Keep only what you're willing to lose in it.
 */
class Wallet(context: Context) {
    private val prefs = context.getSharedPreferences("wallet", Context.MODE_PRIVATE)

    val address: String? get() = prefs.getString("address", null)

    fun create(): String = save(Keypair.generate())

    fun import(secret: String): String = save(Keypair.import(secret))

    private fun save(kp: Keypair): String {
        val seed = kp.seed()
        try {
            prefs.edit(commit = true) {
                putString("seed", Secrets.encrypt(seed))
                putString("address", kp.address)
            }
        } finally {
            seed.fill(0)
        }
        return kp.address
    }

    private fun keypair(): Keypair? {
        val enc = prefs.getString("seed", null) ?: return null
        val seed = Secrets.decrypt(enc)
        return try {
            Keypair.fromSeed(seed)
        } finally {
            seed.fill(0)
        }
    }

    /** The secret key in the format Phantom and Solflare import. */
    fun exportSecret(): String? = keypair()?.exportSecret()

    fun remove() = prefs.edit(commit = true) { clear() }

    fun signer(): Signer? {
        val addr = address ?: return null
        return object : Signer {
            override val address = addr
            override fun sign(message: ByteArray): ByteArray = (keypair() ?: error("wallet removed")).sign(message)
        }
    }
}

/** App-side settings that aren't the engine's business, plus the optional Helius key. */
class Prefs(context: Context) {
    private val prefs = context.getSharedPreferences("bloodline", Context.MODE_PRIVATE)

    var botOn: Boolean
        get() = prefs.getBoolean("bot_on", false)
        set(v) = prefs.edit { putBoolean("bot_on", v) }

    var notifyPaperTrades: Boolean
        get() = prefs.getBoolean("notify_paper", false)
        set(v) = prefs.edit { putBoolean("notify_paper", v) }

    var notifyLiveTrades: Boolean
        get() = prefs.getBoolean("notify_live", true)
        set(v) = prefs.edit { putBoolean("notify_live", v) }

    var setupSeen: Boolean
        get() = prefs.getBoolean("setup_seen", false)
        set(v) = prefs.edit { putBoolean("setup_seen", v) }

    var customRpc: String?
        get() = prefs.getString("rpc", null)?.takeIf { it.isNotBlank() }
        set(v) = prefs.edit { if (v.isNullOrBlank()) remove("rpc") else putString("rpc", v.trim()) }

    fun heliusKey(): String? = prefs.getString("helius", null)?.let { runCatching { Secrets.decrypt(it).decodeToString() }.getOrNull() }?.takeIf { it.isNotBlank() }

    fun setHeliusKey(key: String?) = prefs.edit {
        val k = key?.trim()
        if (k.isNullOrEmpty()) remove("helius") else putString("helius", Secrets.encrypt(k.toByteArray()))
    }
}
