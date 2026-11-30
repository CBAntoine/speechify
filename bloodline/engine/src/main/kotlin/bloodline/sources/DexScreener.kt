package bloodline.sources

import bloodline.json.a
import bloodline.json.asArray
import bloodline.json.dbl
import bloodline.json.lng
import bloodline.json.o
import bloodline.json.str
import bloodline.model.Token
import bloodline.net.Net

/** DexScreener: a second opinion on price and liquidity when Jupiter has nothing on a token. */
class DexScreener(private val net: Net, private val base: String = "https://api.dexscreener.com") {

    /**
     * The token traded in a pool. DexScreener's links carry the pool's address in lower case, which
     * its API still accepts. Returns the side that isn't SOL or a stablecoin.
     */
    suspend fun tokenOfPool(pool: String): String? {
        val pair = net.get("$base/latest/dex/pairs/solana/$pool").a("pairs")?.firstOrNull() ?: return null
        val baseMint = pair.o("baseToken")?.str("address")
        val quoteMint = pair.o("quoteToken")?.str("address")
        val boring = setOf(SOL_MINT, USDC_MINT, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB")
        return if (baseMint in boring && quoteMint != null) quoteMint else baseMint
    }

    /** Up to 30 mints per request; keeps each token's deepest pool. */
    suspend fun tokens(mints: Collection<String>): Map<String, Token> {
        val out = HashMap<String, Token>()
        for (chunk in mints.distinct().chunked(30)) {
            for (pair in net.get("$base/tokens/v1/solana/${chunk.joinToString(",")}").asArray) {
                val mint = pair.o("baseToken")?.str("address") ?: continue
                val liq = pair.o("liquidity")?.dbl("usd")
                val prev = out[mint]
                if (prev != null && (prev.liquidityUsd ?: 0.0) >= (liq ?: 0.0)) continue
                out[mint] = Token(
                    mint = mint,
                    symbol = pair.o("baseToken")?.str("symbol") ?: "?",
                    name = pair.o("baseToken")?.str("name") ?: "",
                    priceUsd = pair.str("priceUsd")?.toDoubleOrNull(),
                    mcapUsd = pair.dbl("marketCap") ?: pair.dbl("fdv"),
                    liquidityUsd = liq,
                    createdAt = pair.lng("pairCreatedAt"),
                )
            }
        }
        return out
    }
}
