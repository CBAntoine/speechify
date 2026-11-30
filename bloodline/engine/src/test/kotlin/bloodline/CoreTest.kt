package bloodline

import bloodline.model.Cohort
import bloodline.model.Defaults
import bloodline.model.Mode
import bloodline.model.Position
import bloodline.model.Verdict
import bloodline.research.Stats
import bloodline.solana.Base58
import bloodline.solana.Keypair
import bloodline.solana.Tx
import bloodline.sources.Jupiter
import bloodline.trading.Exits
import com.google.common.truth.Truth.assertThat
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import org.junit.Test

class CoreTest {
    @Test
    fun base58RoundTrips() {
        val sys = Base58.decode("11111111111111111111111111111111")
        assertThat(sys.size).isEqualTo(32)
        assertThat(sys.all { it.toInt() == 0 }).isTrue()
        val usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
        assertThat(Base58.encode(Base58.decode(usdc))).isEqualTo(usdc)
        assertThat(Base58.isAddress(usdc)).isTrue()
        assertThat(Base58.isAddress("not-an-address")).isFalse()
    }

    @Test
    fun ed25519MatchesRfc8032() {
        // RFC 8032 test 1: empty message.
        val seed = hex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60")
        val kp = Keypair.fromSeed(seed)
        assertThat(hexOf(kp.publicKey)).isEqualTo("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
        assertThat(hexOf(kp.sign(ByteArray(0)))).isEqualTo(
            "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
        )
        // Phantom-style export imports back to the same wallet.
        assertThat(Keypair.import(kp.exportSecret()).address).isEqualTo(kp.address)
    }

    @Test
    fun signsOnlyTransactionsForOurWallet() {
        val me = Keypair.generate()
        val other = Keypair.generate()
        val tx = Tx.transfer(me, other.address, 1_000, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")
        val parsed = Tx.parse(tx)
        assertThat(parsed.signers).containsExactly(me.address)
        // Re-signing someone else's transaction is refused.
        val theirs = Tx.transfer(other, me.address, 1_000, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")
        val err = runCatching { Tx.signSingle(theirs, me) }.exceptionOrNull()
        assertThat(err).isNotNull()
        // The signature verifies over the message.
        val resigned = Tx.signSingle(tx, me)
        val msg = resigned.copyOfRange(parsed.messageOffset, resigned.size)
        val v = Ed25519Signer().apply { init(false, Ed25519PublicKeyParameters(me.publicKey, 0)); update(msg, 0, msg.size) }
        assertThat(v.verifySignature(resigned.copyOfRange(1, 65))).isTrue()
    }

    @Test
    fun parsesJupiterQuotes() {
        val order = Fixtures.json("jup_quote_buy.json")
        assertThat(Jupiter.parseQuote(order)?.route).isEqualTo("Pump.fun")
    }

    @Test
    fun readsARealUltraSwapAndOnlySignsForItsTaker() {
        // A real Jupiter Ultra order (0.01 SOL → USDC) built for another wallet: a v0 transaction.
        val order = Jupiter.parseQuote(Fixtures.json("ultra_order.json"))!!
        assertThat(order.requestId).isNotEmpty()
        val tx = java.util.Base64.getDecoder().decode(order.transaction)
        val parsed = Tx.parse(tx)
        assertThat(parsed.versioned).isTrue()
        assertThat(parsed.signers).containsExactly("9nX1MFF7kb8N4JCCTodYEnXkXZD9oqu8RkfqsusNcE9T")
        assertThat(parsed.messageOffset).isEqualTo(1 + 64)
        // Our wallet must never sign someone else's swap.
        assertThat(runCatching { Tx.signSingle(tx, Keypair.generate()) }.isFailure).isTrue()
        // A taker's signature lands in slot 0 and covers the message, whatever the message's version.
        val me = Keypair.generate()
        val mine = tx.copyOf().also { System.arraycopy(Base58.decode(me.address), 0, it, parsed.messageOffset + 1 + 3 + 1, 32) }
        val signed = Tx.signSingle(mine, me)
        val msg = signed.copyOfRange(parsed.messageOffset, signed.size)
        val v = Ed25519Signer().apply { init(false, Ed25519PublicKeyParameters(me.publicKey, 0)); update(msg, 0, msg.size) }
        assertThat(v.verifySignature(signed.copyOfRange(1, 65))).isTrue()
        assertThat(Tx.signatureOf(signed)).isEqualTo(Base58.encode(signed.copyOfRange(1, 65)))
    }

    @Test
    fun statistics() {
        // Fisher exact: a classic table (Agresti's tea tasting) has two-sided p = 0.486.
        assertThat(Stats.fisher(3, 1, 1, 3)).isWithin(0.001).of(0.486)
        assertThat(Stats.fisher(50, 50, 50, 50)).isWithin(1e-9).of(1.0)
        assertThat(Stats.fisher(90, 10, 60, 40)).isLessThan(0.001)
        val (lo, hi) = Stats.wilson(50, 100)
        assertThat(lo).isWithin(0.005).of(0.404)
        assertThat(hi).isWithin(0.005).of(0.596)
        assertThat(Stats.mannWhitney(List(50) { it.toDouble() }, List(50) { it + 40.0 })).isLessThan(0.001)
        assertThat(Stats.mannWhitney(List(50) { it.toDouble() }, List(50) { it.toDouble() })).isGreaterThan(0.9)
        assertThat(Stats.auc(listOf(0.9, 0.8, 0.7, 0.6, 0.55, 0.4, 0.3, 0.2, 0.1, 0.05), listOf(1, 1, 1, 1, 1, 0, 0, 0, 0, 0))).isEqualTo(1.0)
        assertThat(Stats.maxDrawdownPct(listOf(100.0, 120.0, 90.0, 130.0))).isWithin(1e-9).of(25.0)
    }

    @Test
    fun exits() {
        val cfg = Defaults.strategies.first { it.id == "survivor" }
        val t0 = 1_000_000L
        val p = Position("id", cfg.id, Mode.PAPER, "m", "M", 6, t0, 30.0, 0.4, "1000", Cohort.UNKNOWN, Verdict.SAFE, stopPct = cfg.stopLossPct)
        assertThat(Exits.decide(cfg, p, -25.0, 0.0, t0 + 60_000, null)?.reason).contains("Stop-loss")
        val tp = Exits.decide(cfg, p, 45.0, 45.0, t0 + 60_000, null)!!
        assertThat(tp.fraction).isEqualTo(0.5)
        val after = p.copy(tookProfit = true, stopPct = Exits.stopFor(cfg, p.copy(tookProfit = true), 45.0))
        assertThat(after.stopPct).isEqualTo(2.0)
        // Trailing: 60% peak, trail 20% → floor at +28%.
        assertThat(Exits.decide(cfg, after, 27.0, 60.0, t0 + 60_000, null)?.reason).contains("Trailing")
        assertThat(Exits.decide(cfg, after, 35.0, 60.0, t0 + 60_000, null)).isNull()
        assertThat(Exits.decide(cfg, p, 1.0, 3.0, t0 + 300 * 60_000L, null)?.reason).contains("Going nowhere")
        assertThat(Exits.decide(cfg, p, 10.0, 10.0, t0 + 60_000, "liquidity pulled")?.reason).contains("Rug alarm")
    }

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private fun hexOf(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
}
