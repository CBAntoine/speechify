package bloodline.solana

import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.security.SecureRandom

/** Signs for one wallet. On the phone the secret stays encrypted by Android's keystore until a signature is needed. */
interface Signer {
    val address: String
    fun sign(message: ByteArray): ByteArray
}

/** An Ed25519 keypair from its 32-byte seed. */
class Keypair private constructor(private val seed: ByteArray) : Signer {
    private val priv = Ed25519PrivateKeyParameters(seed, 0)
    val publicKey: ByteArray = priv.generatePublicKey().encoded
    override val address: String = Base58.encode(publicKey)

    override fun sign(message: ByteArray): ByteArray {
        val s = Ed25519Signer()
        s.init(true, priv)
        s.update(message, 0, message.size)
        return s.generateSignature()
    }

    /** The 32-byte seed. Handle with care. */
    fun seed(): ByteArray = seed.copyOf()

    /** The 64-byte secret key (seed + public key) in base58: the format Phantom and Solflare import. */
    fun exportSecret(): String = Base58.encode(seed + publicKey)

    companion object {
        fun generate(random: SecureRandom = SecureRandom()): Keypair = Keypair(ByteArray(32).also(random::nextBytes))

        fun fromSeed(seed: ByteArray): Keypair {
            require(seed.size == 32) { "a seed is 32 bytes" }
            return Keypair(seed.copyOf())
        }

        /**
         * Accepts a base58 secret key (64 bytes, as Phantom exports, or a 32-byte seed) or a JSON byte
         * array like Solana CLI's id.json.
         */
        fun import(text: String): Keypair {
            val t = text.trim()
            val bytes = if (t.startsWith("[")) {
                t.removePrefix("[").removeSuffix("]").split(",").map { it.trim().toInt().toByte() }.toByteArray()
            } else {
                Base58.decode(t)
            }
            return when (bytes.size) {
                32 -> fromSeed(bytes)
                64 -> {
                    val kp = fromSeed(bytes.copyOfRange(0, 32))
                    require(kp.publicKey.contentEquals(bytes.copyOfRange(32, 64))) {
                        "that secret key doesn't match its own public key"
                    }
                    kp
                }
                else -> throw IllegalArgumentException("expected a 64-byte secret key or a 32-byte seed, got ${bytes.size} bytes")
            }
        }
    }
}
