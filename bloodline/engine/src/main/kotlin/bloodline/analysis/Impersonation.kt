package bloodline.analysis

import bloodline.model.Flag
import bloodline.model.Severity
import bloodline.model.Token
import kotlinx.serialization.Serializable
import java.text.Normalizer

@Serializable
data class KnownToken(
    val mint: String,
    val symbol: String,
    val name: String,
    val liquidityUsd: Double = 0.0,
    val mcapUsd: Double = 0.0,
    val strict: Boolean = false,
)

/**
 * Catches tokens dressed up as famous ones: a new "USDC", a "JUP" with a different mint, a "BТC"
 * spelt with a Cyrillic Т. Backed by Jupiter's verified list (refreshed every few days) and a
 * built-in list of majors for when that list hasn't loaded yet.
 */
class VerifiedIndex(tokens: List<KnownToken>) {
    private val all = (tokens + BUILT_IN).distinctBy { it.mint }
    private val mints = all.mapTo(HashSet()) { it.mint }
    private val bySymbol = all.groupBy { normalize(it.symbol) }
    private val byName = all.filter { normalize(it.name).length >= 4 }.groupBy { normalize(it.name) }
    val size: Int get() = all.size

    fun isKnown(mint: String) = mint in mints

    fun check(t: Token): Flag? {
        if (t.verified || t.mint in mints) return null
        val sym = normalize(t.symbol)
        val name = normalize(t.name)
        if (sym.isEmpty()) return null
        val matches = (bySymbol[sym].orEmpty() + byName[name].orEmpty() + byName[sym].orEmpty())
            .distinctBy { it.mint }.filter { it.mint != t.mint }
        val top = matches.maxByOrNull { it.liquidityUsd + it.mcapUsd / 50 }
        if (top != null) {
            val byTicker = bySymbol[sym]?.contains(top) == true
            // Two-letter tickers ("AI", "GO") collide by accident; only the giants count for those.
            val short = byTicker && sym.length < 3
            val notable = (top.liquidityUsd >= 1_000_000 || top.mcapUsd >= 50_000_000) && (!short || top.mcapUsd >= 500_000_000)
            val real = "the real ${top.symbol} is ${top.mint.take(4)}…${top.mint.takeLast(4)}"
            if (notable) {
                return Flag("impersonation", Severity.CRITICAL, "Pretends to be ${top.name.ifBlank { top.symbol }}", "Same ${if (byTicker) "ticker" else "name"} as a verified token, different mint: $real.")
            }
            if (top.liquidityUsd >= 250_000 && !short) {
                return Flag("lookalike", Severity.HIGH, "Same ticker as verified ${top.symbol}", "Not the verified token: $real.")
            }
        }
        MAJOR_TICKERS[sym]?.let { coin ->
            return Flag("impersonation", Severity.CRITICAL, "Uses $coin's ticker", "\$${t.symbol} isn't $coin. No genuine $coin token on Solana is called just ${sym}.")
        }
        MAJOR_NAMES[name]?.let { coin ->
            return Flag("impersonation", Severity.CRITICAL, "Uses $coin's name", "\"${t.name}\" isn't $coin.")
        }
        return null
    }

    companion object {
        /** Upper-case letters and digits only, with lookalike letters folded to Latin. */
        fun normalize(s: String): String {
            val n = Normalizer.normalize(s, Normalizer.Form.NFKD)
            val sb = StringBuilder()
            for (ch in n) {
                if (Character.getType(ch) == Character.NON_SPACING_MARK.toInt()) continue
                val c = (HOMOGLYPHS[ch] ?: ch).uppercaseChar()
                if (!c.isLetterOrDigit()) continue
                sb.append(
                    when (c) {
                        '0' -> 'O'
                        '1' -> 'I'
                        else -> c
                    },
                )
            }
            return sb.toString()
        }

        private val HOMOGLYPHS: Map<Char, Char> = buildMap {
            // Cyrillic
            "АAВBСCЕEНHІIЈJКKМMОOРPЅSТTХXУYаaсcеeоoрpхxуyіiјjѕsԁdһhӏl".chunked(2).forEach { put(it[0], it[1]) }
            // Greek
            "ΑAΒBΕEΖZΗHΙIΚKΜMΝNΟOΡPΤTΥYΧXοoαaνvιiκkρpτtυuχx".chunked(2).forEach { put(it[0], it[1]) }
        }

        /** Tickers of big coins with no Solana token by exactly that ticker: using one is bait. */
        private val MAJOR_TICKERS = mapOf(
            "BTC" to "Bitcoin", "ETH" to "Ethereum", "XRP" to "XRP", "BNB" to "BNB", "DOGE" to "Dogecoin",
            "ADA" to "Cardano", "TRX" to "TRON", "TON" to "Toncoin", "AVAX" to "Avalanche", "DOT" to "Polkadot",
            "LTC" to "Litecoin", "SHIB" to "Shiba Inu", "XLM" to "Stellar", "XMR" to "Monero", "BCH" to "Bitcoin Cash",
        )
        private val MAJOR_NAMES = mapOf(
            "BITCOIN" to "Bitcoin", "ETHEREUM" to "Ethereum", "SOLANA" to "Solana", "TETHER" to "Tether",
            "USDCOIN" to "USD Coin", "WRAPPEDSOL" to "Wrapped SOL", "BINANCECOIN" to "BNB",
        )

        /** Majors whose real mints are certain, so impersonators are caught even before Jupiter's list loads. */
        val BUILT_IN = listOf(
            KnownToken("So11111111111111111111111111111111111111112", "SOL", "Wrapped SOL", 5e8, 4e10, true),
            KnownToken("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "USDC", "USD Coin", 3e8, 9e9, true),
            KnownToken("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT", "USDT", 3e7, 2e9, true),
            KnownToken("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "JUP", "Jupiter", 2e7, 1e9, true),
            KnownToken("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "Bonk", "Bonk", 1e7, 1e9, true),
            KnownToken("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "WIF", "dogwifhat", 1e7, 5e8, true),
            KnownToken("6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", "TRUMP", "OFFICIAL TRUMP", 1e7, 1e9, true),
            KnownToken("pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", "PUMP", "Pump", 2e7, 1e9, true),
            KnownToken("cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", "cbBTC", "Coinbase Wrapped BTC", 1e7, 1e9, true),
            KnownToken("J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "JitoSOL", "Jito Staked SOL", 1e7, 1e9, true),
            KnownToken("mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", "mSOL", "Marinade staked SOL", 5e6, 5e8, true),
            KnownToken("4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", "RAY", "Raydium", 5e6, 5e8, true),
            KnownToken("HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", "PYTH", "Pyth Network", 5e6, 5e8, true),
            KnownToken("jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", "JTO", "JITO", 5e6, 5e8, true),
        )

        fun fromVerified(tokens: List<Token>): List<KnownToken> = tokens.map {
            KnownToken(it.mint, it.symbol, it.name, it.liquidityUsd ?: 0.0, it.mcapUsd ?: 0.0, "strict" in it.tags)
        }
    }
}
