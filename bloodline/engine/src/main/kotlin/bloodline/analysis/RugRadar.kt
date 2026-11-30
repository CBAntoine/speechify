package bloodline.analysis

import bloodline.model.Backing
import bloodline.model.Cohort
import bloodline.model.Flag
import bloodline.model.Lineage
import bloodline.model.Report
import bloodline.model.RoundTrip
import bloodline.model.Severity
import bloodline.model.Token
import bloodline.model.Verdict
import bloodline.sources.Curve
import bloodline.sources.MintInfo
import bloodline.sources.ShieldWarning
import java.math.BigInteger
import kotlin.math.abs
import kotlin.math.roundToInt

/** Whatever has been gathered about a token; the more is filled in, the deeper the check. */
data class Evidence(
    val token: Token,
    val lineage: Lineage? = null,
    val mint: MintInfo? = null,
    val curve: Curve? = null,
    /** Tokens still sitting in the bonding curve's own token account. */
    val curveTokens: BigInteger? = null,
    val roundTrip: RoundTrip? = null,
    val shield: List<ShieldWarning>? = null,
    val solUsd: Double? = null,
) {
    val deep: Boolean get() = mint != null || roundTrip != null || curve != null
}

/**
 * The false-token detector. Every check produces a flag with a plain explanation; the verdict
 * follows from the worst ones:
 * FAKE: built so you can't get money out (impersonator, honeypot, phantom price, tokens that can be
 * taken or frozen). DANGER: other critical risks. CAUTION: high-risk signs. SAFE: nothing found,
 * which for a memecoin still isn't the same as safe.
 */
class RugRadar(@Volatile var index: VerifiedIndex = VerifiedIndex(emptyList())) {

    fun assess(e: Evidence, now: Long): Report {
        val t = e.token
        val f = ArrayList<Flag>()
        val ageMin = t.ageMin(now)
        val unverified = !t.verified && !index.isKnown(t.mint)

        index.check(t)?.let(f::add)

        // ── Authorities and Token-2022 extensions ────────────────────────────────────────────────
        val mintAuthority = e.mint?.mintAuthority != null || t.audit?.mintAuthorityDisabled == false
        val freezeAuthority = e.mint?.freezeAuthority != null || t.audit?.freezeAuthorityDisabled == false
        if (mintAuthority) {
            f += if (unverified) Flag("mint_authority", Severity.CRITICAL, "Creator can print more tokens", "Mint authority is still on, so the supply (and your share) can be diluted at will.")
            else Flag("mint_authority", Severity.INFO, "Issuer can mint (normal for this verified token)")
        }
        if (freezeAuthority) {
            f += if (unverified) Flag("freeze_authority", Severity.CRITICAL, "Creator can freeze your tokens", "Freeze authority is still on: they can lock your wallet's tokens so you can't sell.")
            else Flag("freeze_authority", Severity.INFO, "Issuer can freeze (normal for stablecoins)")
        }
        e.mint?.let { m ->
            if (m.permanentDelegate != null) f += Flag("permanent_delegate", Severity.CRITICAL, "Someone can take your tokens", "Token-2022 permanent delegate ${short(m.permanentDelegate)} can move or burn any holder's tokens.")
            if (m.nonTransferable) f += Flag("non_transferable", Severity.CRITICAL, "Tokens can't be transferred", "Marked non-transferable: there is no way to sell.")
            if (m.defaultFrozen) f += Flag("default_frozen", Severity.CRITICAL, "New holders start frozen", "Every new token account begins frozen until the creator thaws it.")
            if (m.pausable && unverified) f += Flag("pausable", Severity.CRITICAL, if (m.paused) "Transfers are paused right now" else "Creator can pause all transfers", "Token-2022 pausable extension.")
            m.transferHookProgram?.let { hook ->
                f += Flag("transfer_hook", if (unverified) Severity.CRITICAL else Severity.WARN, "Runs custom code on every transfer", "Transfer hook program ${short(hook)} can block or tax sells.")
            }
            m.transferFeeBps?.takeIf { it > 0 }?.let { bps ->
                val pct = bps / 100.0
                val sev = when {
                    bps >= 500 -> Severity.CRITICAL
                    bps >= 100 -> Severity.HIGH
                    else -> Severity.WARN
                }
                f += Flag("transfer_fee", sev, "${fmt(pct)}% tax on every transfer", "Token-2022 transfer fee: you pay it on the buy and again on the sell.")
            }
            if (m.transferFeeAuthority != null && unverified) f += Flag("fee_authority", Severity.HIGH, "Transfer tax can be raised later", "The fee authority ${short(m.transferFeeAuthority)} can change the tax.")
            if (m.metadataUpdateAuthority != null && unverified) f += Flag("mutable_metadata", Severity.WARN, "Name and logo can be changed", "Metadata update authority is still set.")
            if (m.confidential) f += Flag("confidential", Severity.WARN, "Hidden balances", "Confidential transfers can hide who holds what.")
            if (m.scaledUi && unverified) f += Flag("rebasing", Severity.WARN, "Displayed balances can be rescaled", "An interest/scaling extension changes how balances display.")
            if (m.mintCloseAuthority != null && unverified) f += Flag("mint_close", Severity.WARN, "Mint can be closed", "Mint close authority is set.")
            if (t.circSupply != null && t.totalSupply != null && t.totalSupply > t.circSupply * 1.05 && t.launchpad == "pump.fun") {
                f += Flag("extra_supply", Severity.WARN, "Extra supply outside the market", "${compact(t.totalSupply)} minted but only ${compact(t.circSupply)} circulating.")
            }
        }

        // ── Can you get out? ─────────────────────────────────────────────────────────────────────
        val backing = e.curve?.let { backing(it, e.mint?.supply, e.curveTokens) }
        backing?.let { b ->
            if (!b.standardCurve && b.coverage < 0.5 && b.holdersCanPullSol >= 0.5) {
                val usd = e.solUsd
                val behind = if (usd != null) "\$${compact(b.realSol * usd)}" else "${fmt(b.realSol)} SOL"
                val shown = t.mcapUsd?.let { " behind a \$${compact(it)} market cap" } ?: ""
                val why = if (b.mayhem) " It's a pump.fun Mayhem-mode coin: an AI agent holds the other billion tokens and trades against buyers." else ""
                f += Flag(
                    "phantom_price", Severity.CRITICAL, "Price isn't backed by real money",
                    "Only $behind of real SOL$shown. Holders could sell for ${fmt(b.holdersCanPullSol)} SOL at this price, but the curve can pay ${pct(b.coverage)} of that, so any buyer's SOL is their exit.$why",
                )
            } else if (!b.standardCurve) {
                f += Flag("nonstandard_curve", Severity.WARN, "Unusual bonding curve", "Its reserves don't follow pump.fun's standard maths (virtual ${fmt(b.virtualSol)} SOL, real ${fmt(b.realSol)} SOL).")
            }
        }
        val phantom = f.any { it.id == "phantom_price" }
        e.roundTrip?.let { rt ->
            when {
                rt.buyRoute == null -> f += Flag("no_route", Severity.WARN, "Jupiter can't trade it yet", rt.error ?: "No buy route.")
                // On a phantom curve the sell fails because the SOL isn't there; that flag already says so.
                !rt.sellable && phantom -> Unit
                !rt.sellable && rt.partialSell -> f += Flag("thin_exit", Severity.HIGH, "Only small sells go through", "Jupiter can sell a tenth of a ${fmt(rt.sizeSol)} SOL position back, not all of it.")
                !rt.sellable -> f += Flag("honeypot", Severity.CRITICAL, "You can buy but not sell", "Jupiter finds a buy route but no way to sell ${fmt(rt.sizeSol)} SOL worth back.")
                rt.returnPct != null && rt.returnPct < -40 -> f += Flag("roundtrip_loss", Severity.CRITICAL, "Selling back loses ${fmt(-rt.returnPct)}%", "Buying ${fmt(rt.sizeSol)} SOL and selling straight back returns ${fmt(100 + rt.returnPct)}%.")
                rt.returnPct != null && rt.returnPct < -15 -> f += Flag("roundtrip_loss", Severity.HIGH, "Selling back loses ${fmt(-rt.returnPct)}%", "Fees, tax or a thin pool.")
                rt.returnPct != null && rt.returnPct < -8 -> f += Flag("roundtrip_loss", Severity.WARN, "Selling back loses ${fmt(-rt.returnPct)}%", "More than fees alone.")
            }
        }
        if (!t.onCurve && t.mcapUsd != null && t.liquidityUsd != null && t.mcapUsd > 20_000 && t.liquidityUsd / t.mcapUsd < 0.03) {
            f += Flag("thin_liquidity", Severity.HIGH, "Market cap is ${(t.mcapUsd / t.liquidityUsd.coerceAtLeast(1.0)).roundToInt()}x its liquidity", "\$${compact(t.liquidityUsd)} of liquidity behind \$${compact(t.mcapUsd)}: selling any size moves the price a lot.")
        } else if (!t.onCurve && t.liquidityUsd != null && t.liquidityUsd < 3_000 && (ageMin ?: 0.0) > 30) {
            f += Flag("low_liquidity", Severity.WARN, "Tiny pool (\$${compact(t.liquidityUsd)})", "Hard to sell without moving the price.")
        }

        // ── Who holds it and who trades it ───────────────────────────────────────────────────────
        val settled = (ageMin ?: 999.0) > 5
        t.audit?.topHoldersPct?.let { top ->
            if (settled && top > 50) f += Flag("top_holders", Severity.HIGH, "Top 10 wallets hold ${fmt(top)}%", "A few wallets can crash the price.")
            else if (settled && top > 30) f += Flag("top_holders", Severity.WARN, "Top 10 wallets hold ${fmt(top)}%")
        }
        t.audit?.devBalancePct?.let { dev ->
            if (dev > 15) f += Flag("dev_holds", Severity.HIGH, "Creator still holds ${fmt(dev)}%", "Enough to dump on buyers.")
            else if (dev > 5) f += Flag("dev_holds", Severity.WARN, "Creator holds ${fmt(dev)}%")
        }
        if (t.holders != null && t.mcapUsd != null && t.holders < 10 && t.mcapUsd >= 20_000 && settled) {
            f += Flag("few_holders", Severity.HIGH, "\$${compact(t.mcapUsd)} market cap, ${t.holders} holders", "A big valuation almost nobody owns: typical of a painted price.")
        }
        val h1 = t.s1h
        if (h1 != null) {
            val traders = h1.numTraders ?: 0
            if (t.organicLabel == "low" && h1.volume >= 3_000) {
                f += Flag("wash_trading", Severity.HIGH, "Volume looks automated", "Jupiter rates its activity low-organic despite \$${compact(h1.volume)} traded in the last hour.")
            } else if (h1.trades >= 60 && traders in 1..6) {
                f += Flag("wash_trading", Severity.HIGH, "${h1.trades} trades from $traders wallets", "The same few wallets trading back and forth.")
            }
        }

        // ── Bloodline ────────────────────────────────────────────────────────────────────────────
        e.lineage?.let { l ->
            if (l.cohort == Cohort.ROTTEN) f += Flag("rotten_bloodline", Severity.HIGH, "Rotten bloodline", l.reason)
        }
        if (t.hasSocials == false && unverified) f += Flag("no_socials", Severity.INFO, "No website or socials")

        // ── Jupiter Shield ───────────────────────────────────────────────────────────────────────
        e.shield.orEmpty().forEach { w ->
            // Authorities are checked above, where verified tokens are let off (USDC's issuer can
            // freeze, as stablecoins do); Shield would count them again without that exemption.
            val type = w.type.uppercase()
            if ("FREEZE" in type || "MINT_AUTH" in type) return@forEach
            val sev = when (w.severity.lowercase()) {
                "critical" -> Severity.CRITICAL
                "warning" -> Severity.HIGH
                else -> null
            } ?: return@forEach
            f += Flag("shield_${w.type.lowercase()}", sev, "Jupiter: ${w.message.ifBlank { w.type }}")
        }

        val flags = f.distinctBy { it.id + it.title }.sortedByDescending { it.severity.ordinal }
        val score = flags.sumOf { weight(it.severity) }.coerceAtMost(100)
        val crit = flags.filter { it.severity == Severity.CRITICAL }
        val highs = flags.count { it.severity == Severity.HIGH }
        val verdict = when {
            crit.any { isFakeFlag(it.id) } -> Verdict.FAKE
            crit.isNotEmpty() || highs >= 3 -> Verdict.DANGER
            highs >= 1 || score >= 20 -> Verdict.CAUTION
            else -> Verdict.SAFE
        }
        return Report(t.mint, verdict, score, flags, now, e.deep, backing, e.roundTrip)
    }

    companion object {
        private const val STANDARD_VIRTUAL_SOL = 30.0
        /** Initial virtual minus initial real token reserves on pump.fun's curve (279.9M tokens, 6 decimals). */
        private const val STANDARD_TOKEN_GAP = 279_900_000_000_000L
        private const val STANDARD_INITIAL_REAL_TOKENS = 793_100_000_000_000L

        fun isFakeFlag(id: String) = id in setOf("impersonation", "honeypot", "phantom_price", "permanent_delegate", "non_transferable", "default_frozen") ||
            (id.startsWith("shield_") && (id.contains("sell") || id.contains("imperson") || id.contains("honeypot")))

        private fun weight(s: Severity) = when (s) {
            Severity.CRITICAL -> 45
            Severity.HIGH -> 18
            Severity.WARN -> 6
            Severity.INFO -> 0
        }

        /**
         * On an honest pump.fun curve, every holder selling at once gets back exactly the real SOL in
         * it (the virtual reserves cancel out). If the curve's virtual SOL was inflated, the price
         * says holders are owed far more SOL than exists, and whoever buys is their exit.
         */
        fun backing(c: Curve, mintSupply: BigInteger?, curveTokens: BigInteger?): Backing {
            val vs = c.virtualSol / 1e9
            val vt = c.virtualTokens.toDouble()
            val rs = c.realSol / 1e9
            val outside = when {
                mintSupply != null && curveTokens != null -> (mintSupply - curveTokens).toDouble()
                else -> (STANDARD_INITIAL_REAL_TOKENS - c.realTokens).toDouble()
            }.coerceAtLeast(0.0)
            val pull = if (vt + outside > 0) vs - vs * vt / (vt + outside) else 0.0
            val coverage = if (pull <= 1e-9) 1.0 else (rs / pull).coerceIn(0.0, 1.0)
            val standard = !c.mayhem && abs(vs - (STANDARD_VIRTUAL_SOL + rs)) < 0.5 &&
                abs((c.virtualTokens - c.realTokens) - STANDARD_TOKEN_GAP) < 1_000_000_000_000L
            return Backing(rs, vs, pull, coverage, standard, c.mayhem)
        }

        private fun short(a: String) = "${a.take(4)}…${a.takeLast(4)}"
        fun fmt(x: Double): String = when {
            abs(x) >= 100 -> x.roundToInt().toString()
            abs(x) >= 10 -> String.format(java.util.Locale.US, "%.1f", x)
            abs(x) >= 0.01 -> String.format(java.util.Locale.US, "%.2f", x)
            else -> String.format(java.util.Locale.US, "%.4f", x)
        }
        private fun pct(x: Double) = "${fmt(x * 100)}%"
        fun compact(x: Double): String = when {
            x >= 1e9 -> String.format(java.util.Locale.US, "%.1fB", x / 1e9)
            x >= 1e6 -> String.format(java.util.Locale.US, "%.1fM", x / 1e6)
            x >= 1e3 -> String.format(java.util.Locale.US, "%.1fK", x / 1e3)
            else -> String.format(java.util.Locale.US, "%.0f", x)
        }
    }
}
