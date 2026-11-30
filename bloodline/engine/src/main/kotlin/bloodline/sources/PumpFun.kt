package bloodline.sources

import bloodline.json.asArray
import bloodline.json.bool
import bloodline.json.dbl
import bloodline.json.int
import bloodline.json.lng
import bloodline.json.str
import bloodline.model.PastCoin
import bloodline.model.Token
import bloodline.net.Net
import kotlinx.serialization.json.JsonElement
import java.net.URLEncoder

/** pump.fun's public site API: the newest launches and every coin a wallet has created. */
class PumpFun(private val net: Net, private val base: String = "https://frontend-api-v3.pump.fun") {

    suspend fun latest(limit: Int = 50, offset: Int = 0): List<Token> =
        net.get("$base/coins?offset=$offset&limit=$limit&sort=created_timestamp&order=DESC&includeNsfw=true")
            .asArray.mapNotNull(::parseCoin)

    /** Coins [creator] launched, newest first (one page; serial launchers have thousands). */
    suspend fun createdBy(creator: String, limit: Int = 50): List<PastCoin> =
        net.get("$base/coins?creator=${URLEncoder.encode(creator, "UTF-8")}&offset=0&limit=$limit&sort=created_timestamp&order=DESC&includeNsfw=true")
            .asArray.mapNotNull { el ->
                val c = parseCoin(el) ?: return@mapNotNull null
                // pump.fun ignores unknown filters; never count another wallet's coin as this one's.
                if (c.dev != creator) return@mapNotNull null
                PastCoin(c.mint, c.symbol, c.createdAt ?: 0L, c.mcapUsd, c.athMcapUsd, c.pumpComplete == true)
            }

    companion object {
        fun parseCoin(el: JsonElement): Token? {
            val mint = el.str("mint") ?: return null
            val socials = listOf("website", "twitter", "telegram").any { !el.str(it).isNullOrBlank() }
            return Token(
                mint = mint,
                symbol = el.str("symbol") ?: "?",
                name = el.str("name") ?: "",
                createdAt = el.lng("created_timestamp"),
                dev = el.str("creator"),
                launchpad = "pump.fun",
                tokenProgram = el.str("token_program"),
                decimals = el.int("base_decimals") ?: 6,
                mcapUsd = el.dbl("usd_market_cap") ?: el.dbl("market_cap_usd"),
                athMcapUsd = el.dbl("ath_market_cap"),
                bondingCurve = el.str("bonding_curve"),
                bondingCurveAta = el.str("associated_bonding_curve"),
                pumpComplete = el.bool("complete"),
                quoteMint = el.str("quote_mint"),
                hasSocials = socials,
                description = el.str("description")?.take(280),
                icon = el.str("image_uri"),
            )
        }
    }
}
