package bloodline.solana

import java.math.BigInteger

/** Bitcoin-alphabet base58, as Solana uses for addresses, signatures and secret keys. */
object Base58 {
    private const val ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    private val INDEX = IntArray(128) { -1 }.also { idx -> ALPHABET.forEachIndexed { i, c -> idx[c.code] = i } }
    private val BASE = BigInteger.valueOf(58)

    fun encode(bytes: ByteArray): String {
        if (bytes.isEmpty()) return ""
        var n = BigInteger(1, bytes)
        val sb = StringBuilder()
        while (n.signum() > 0) {
            val (q, r) = n.divideAndRemainder(BASE)
            sb.append(ALPHABET[r.toInt()])
            n = q
        }
        for (b in bytes) {
            if (b.toInt() != 0) break
            sb.append('1')
        }
        return sb.reverse().toString()
    }

    fun decode(s: String): ByteArray {
        val text = s.trim()
        require(text.isNotEmpty()) { "empty base58" }
        var n = BigInteger.ZERO
        for (c in text) {
            val d = if (c.code < 128) INDEX[c.code] else -1
            require(d >= 0) { "not base58: '$c'" }
            n = n.multiply(BASE).add(BigInteger.valueOf(d.toLong()))
        }
        val body = n.toByteArray().let { if (it.size > 1 && it[0].toInt() == 0) it.copyOfRange(1, it.size) else it }
        val zeros = text.takeWhile { it == '1' }.length
        val bodyBytes = if (n.signum() == 0) ByteArray(0) else body
        return ByteArray(zeros) + bodyBytes
    }

    /** A valid 32-byte Solana address? (Says nothing about whether it's on the curve.) */
    fun isAddress(s: String): Boolean = runCatching { decode(s).size == 32 }.getOrDefault(false)
}
