package bloodline.solana

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Just enough of Solana's transaction format to sign Jupiter's swaps and to send SOL. */
object Tx {
    const val SYSTEM_PROGRAM = "11111111111111111111111111111111"

    /** Solana's compact-u16 length prefix: (value, bytes used). */
    fun readCompactU16(b: ByteArray, at: Int): Pair<Int, Int> {
        var value = 0
        var size = 0
        while (true) {
            require(at + size < b.size) { "transaction ends mid-length" }
            val byte = b[at + size].toInt() and 0xFF
            value = value or ((byte and 0x7F) shl (7 * size))
            size++
            if (byte and 0x80 == 0) break
            require(size < 3) { "length too long" }
        }
        return value to size
    }

    fun writeCompactU16(out: ByteArrayOutputStream, value: Int) {
        var v = value
        while (true) {
            var byte = v and 0x7F
            v = v ushr 7
            if (v != 0) byte = byte or 0x80
            out.write(byte)
            if (v == 0) break
        }
    }

    class Parsed(val signatureCount: Int, val messageOffset: Int, val signers: List<String>, val versioned: Boolean)

    /** Reads the signature slots and the message's signer addresses (legacy or v0). */
    fun parse(tx: ByteArray): Parsed {
        val (sigCount, n) = readCompactU16(tx, 0)
        val msgAt = n + 64 * sigCount
        require(msgAt < tx.size) { "transaction has no message" }
        var p = msgAt
        val versioned = (tx[p].toInt() and 0x80) != 0
        if (versioned) {
            require((tx[p].toInt() and 0x7F) == 0) { "only v0 messages are supported" }
            p++
        }
        val numRequired = tx[p].toInt() and 0xFF
        p += 3
        val (keyCount, kn) = readCompactU16(tx, p)
        p += kn
        require(keyCount >= numRequired) { "fewer keys than signers" }
        val signers = (0 until numRequired).map { i ->
            val start = p + 32 * i
            require(start + 32 <= tx.size) { "transaction ends inside its keys" }
            Base58.encode(tx.copyOfRange(start, start + 32))
        }
        require(sigCount == numRequired) { "signature slots don't match signers" }
        return Parsed(sigCount, msgAt, signers, versioned)
    }

    /**
     * Signs a transaction someone else built (a Jupiter swap). Refuses unless our wallet is its only
     * signer and pays its fees, so a bad or tampered response can't make us sign for another wallet.
     */
    fun signSingle(tx: ByteArray, signer: Signer): ByteArray {
        val parsed = parse(tx)
        require(parsed.signers.size == 1 && parsed.signers[0] == signer.address) {
            "this transaction expects signer ${parsed.signers.joinToString()} and not our wallet ${signer.address}"
        }
        val message = tx.copyOfRange(parsed.messageOffset, tx.size)
        val sig = signer.sign(message)
        val out = tx.copyOf()
        val (_, n) = readCompactU16(tx, 0)
        System.arraycopy(sig, 0, out, n, 64)
        return out
    }

    /** First signature of a signed transaction, in base58: its transaction id. */
    fun signatureOf(signed: ByteArray): String {
        val (_, n) = readCompactU16(signed, 0)
        return Base58.encode(signed.copyOfRange(n, n + 64))
    }

    /** A legacy transaction sending [lamports] SOL from [from] to [to]. */
    fun transfer(from: Signer, to: String, lamports: Long, recentBlockhash: String): ByteArray {
        require(lamports > 0) { "nothing to send" }
        val fromKey = Base58.decode(from.address)
        val toKey = Base58.decode(to)
        require(toKey.size == 32) { "not a Solana address: $to" }
        require(!fromKey.contentEquals(toKey)) { "that's this wallet's own address" }
        val msg = ByteArrayOutputStream()
        msg.write(1) // signatures required
        msg.write(0) // read-only signed
        msg.write(1) // read-only unsigned (the system program)
        writeCompactU16(msg, 3)
        msg.write(fromKey)
        msg.write(toKey)
        msg.write(Base58.decode(SYSTEM_PROGRAM))
        msg.write(Base58.decode(recentBlockhash).also { require(it.size == 32) { "bad blockhash" } })
        writeCompactU16(msg, 1) // one instruction
        msg.write(2) // program: system
        writeCompactU16(msg, 2)
        msg.write(0)
        msg.write(1)
        val data = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN).putInt(2).putLong(lamports).array()
        writeCompactU16(msg, data.size)
        msg.write(data)
        val message = msg.toByteArray()
        val out = ByteArrayOutputStream()
        writeCompactU16(out, 1)
        out.write(from.sign(message))
        out.write(message)
        return out.toByteArray()
    }
}
