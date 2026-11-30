package bloodline.solana

import java.math.BigInteger
import java.security.MessageDigest

/** Program-derived addresses: where pump.fun keeps a coin's bonding curve and its token account. */
object Pda {
    const val ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
    const val PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"

    private val P = BigInteger.TWO.pow(255) - BigInteger.valueOf(19)
    private val D = BigInteger.valueOf(-121665).mod(P) * BigInteger.valueOf(121666).modInverse(P) % P

    /** Whether 32 bytes decode to a point on Ed25519 (a PDA must not). */
    fun onCurve(b: ByteArray): Boolean {
        require(b.size == 32)
        val le = b.copyOf()
        le[31] = (le[31].toInt() and 0x7F).toByte()
        val y = BigInteger(1, le.reversedArray())
        if (y >= P) return false
        val y2 = y * y % P
        val u = (y2 - BigInteger.ONE).mod(P)
        val v = (D * y2 + BigInteger.ONE) % P
        val x2 = u * v.modPow(P - BigInteger.TWO, P) % P
        if (x2.signum() == 0) return true
        return x2.modPow((P - BigInteger.ONE) / BigInteger.TWO, P) == BigInteger.ONE
    }

    fun find(seeds: List<ByteArray>, program: String): String {
        val prog = Base58.decode(program)
        for (bump in 255 downTo 0) {
            val md = MessageDigest.getInstance("SHA-256")
            seeds.forEach(md::update)
            md.update(byteArrayOf(bump.toByte()))
            md.update(prog)
            md.update("ProgramDerivedAddress".toByteArray())
            val h = md.digest()
            if (!onCurve(h)) return Base58.encode(h)
        }
        error("no program address for these seeds")
    }

    fun pumpCurve(mint: String) = find(listOf("bonding-curve".toByteArray(), Base58.decode(mint)), PUMP_PROGRAM)

    fun ata(owner: String, mint: String, tokenProgram: String) =
        find(listOf(Base58.decode(owner), Base58.decode(tokenProgram), Base58.decode(mint)), ATA_PROGRAM)
}
