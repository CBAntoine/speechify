package bloodline.analysis

import bloodline.json.a
import bloodline.json.asArray

import bloodline.json.o
import bloodline.json.str
import bloodline.model.Cohort
import bloodline.model.FamilyNode
import bloodline.model.Lineage
import bloodline.model.PastCoin
import bloodline.sources.Rpc
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * Sorting tokens by their creator's track record, the idea the scorecard tests:
 * ROTTEN: a serial launcher, a wallet whose earlier coins died, or part of a launcher family.
 * CLEAN: a creator whose earlier coins graduated or are still alive.
 * UNKNOWN: a first coin, or a history that says nothing either way.
 */
object Bloodline {
    /** Bump when the rules change, so the scorecard never mixes two definitions. */
    const val VERSION = 1

    fun isDead(c: PastCoin, now: Long): Boolean {
        if (c.complete) return false
        val ageMin = (now - c.createdAt) / 60_000.0
        val mcap = c.mcapUsd ?: 0.0
        return ageMin >= 60 && mcap < maxOf(5_000.0, 0.25 * (c.athMcapUsd ?: 0.0))
    }

    fun isAlive(c: PastCoin): Boolean = c.complete || (c.mcapUsd ?: 0.0) >= 25_000

    fun classify(
        dev: String?,
        devMints: Int?,
        devMigrations: Int?,
        past: List<PastCoin>?,
        selfMint: String,
        family: FamilyNode?,
        funderLabel: String?,
        now: Long,
    ): Lineage {
        val history = past?.filter { it.mint != selfMint }
        val priorCoins = history?.size ?: 0
        val dead = history?.count { isDead(it, now) } ?: 0
        val alive = history?.count { isAlive(it) } ?: 0
        val migrations = devMigrations ?: history?.count { it.complete } ?: 0
        val prior = devMints?.let { (it - 1).coerceAtLeast(0) } ?: priorCoins
        val total = devMints ?: (priorCoins + 1)
        val gradRate = if (total > 0) migrations.toDouble() / total else 0.0
        val familySize = family?.creators?.size ?: 0
        val familyRotten = family?.rottenCreators?.size ?: 0

        fun lineage(cohort: Cohort, reason: String) = Lineage(
            cohort = cohort, reason = reason, dev = dev, devMints = devMints, devMigrations = devMigrations,
            priorCoins = priorCoins, priorDead = dead, priorAlive = alive,
            funder = family?.funder, funderLabel = funderLabel ?: family?.label,
            familyCreators = familySize, familyRotten = familyRotten, version = VERSION,
        )

        if (family != null && !family.hub) {
            if (familyRotten >= 2) return lineage(Cohort.ROTTEN, "Funded by a wallet behind $familyRotten rotten creators")
            if (familySize >= 3) return lineage(Cohort.ROTTEN, "Launcher family: its funder set up $familySize creator wallets")
        }
        // A coin factory: 10+ earlier coins and fewer than 1 in 5 ever graduated, so most of them died.
        if (prior >= 10 && gradRate < 0.2) {
            return lineage(Cohort.ROTTEN, "Serial launcher: $total coins, $migrations graduated")
        }
        if (prior >= 5 && migrations == 0) {
            return lineage(Cohort.ROTTEN, "$total coins, none graduated")
        }
        if (history != null && priorCoins >= 3 && dead >= 0.8 * priorCoins && alive == 0) {
            return lineage(Cohort.ROTTEN, "$dead of its last $priorCoins coins died")
        }
        if (migrations >= 1 && gradRate >= 0.2 && prior <= 50) {
            return lineage(Cohort.CLEAN, "$migrations of $total coins graduated")
        }
        if (history != null && priorCoins >= 1 && alive >= 1 && dead * 2 <= priorCoins) {
            return lineage(Cohort.CLEAN, "$alive of its last $priorCoins coins are alive")
        }
        val why = when {
            prior == 0 -> "First coin from this wallet"
            history == null -> "$prior earlier coins, history not checked"
            else -> "Mixed history: $prior earlier coins"
        }
        return lineage(Cohort.UNKNOWN, if (funderLabel != null) "$why; funded from $funderLabel" else why)
    }
}

/**
 * Who funded a creator wallet: the sender of its very first SOL. Exchanges and bot services fund
 * thousands of wallets, which hides a family, so those are recognised and labelled as hubs.
 */
class FunderTracer(private val rpc: Rpc) {

    data class Result(val funder: String?, val label: String?, val hub: Boolean, val creatorBusy: Boolean)

    suspend fun trace(creator: String, known: Map<String, FamilyNode>): Result {
        // A fresh creator has a handful of transactions; 100+ means a long-lived or bot wallet.
        val sigs = rpc.signatures(creator, 100)
        if (sigs.size >= 100) return Result(null, "busy wallet (100+ transactions)", hub = false, creatorBusy = true)
        val first = sigs.lastOrNull() ?: return Result(null, null, false, false)
        val tx = rpc.transaction(first.signature) ?: return Result(null, null, false, false)
        val funder = funderIn(tx, creator) ?: return Result(null, null, false, false)
        KNOWN_HUBS[funder]?.let { return Result(funder, it, hub = true, creatorBusy = false) }
        known[funder]?.let { return Result(funder, it.label, it.hub, false) }
        // An exchange or bot hub does a hundred transactions in minutes; a family's funder doesn't.
        val theirs = rpc.signatures(funder, 100)
        val span = (theirs.firstOrNull()?.blockTime ?: 0) - (theirs.lastOrNull()?.blockTime ?: 0)
        if (theirs.size >= 100 && span in 0..3_600) {
            return Result(funder, "a busy hub wallet (exchange or bot service)", hub = true, creatorBusy = false)
        }
        return Result(funder, null, hub = false, creatorBusy = false)
    }

    companion object {
        /** Exchange hot wallets seen funding thousands of wallets a day. */
        val KNOWN_HUBS = mapOf(
            "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS" to "an exchange (Coinbase)",
            "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm" to "an exchange (Coinbase)",
            "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE" to "an exchange (Coinbase)",
            "is6MTRHEgyFLNTfYcuV4QBWLjrZBfmhVNYR6ccgr8KV" to "an exchange (OKX)",
            "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2" to "an exchange (Bybit)",
            "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6" to "an exchange (KuCoin)",
            "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ" to "an exchange (MEXC)",
            "A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR" to "an exchange (Bitget)",
        )

        /** The wallet that sent [creator] SOL in this transaction. */
        fun funderIn(tx: JsonObject, creator: String): String? {
            val msg = tx.o("transaction")?.o("message")
            val instructions = msg.a("instructions").asArray.toMutableList<JsonElement>()
            tx.o("meta").a("innerInstructions").asArray.forEach { inner -> instructions.addAll(inner.a("instructions").asArray) }
            for (ins in instructions) {
                if (ins.str("program") != "system") continue
                val parsed = ins.o("parsed") ?: continue
                val info = parsed.o("info") ?: continue
                when (parsed.str("type")) {
                    "transfer", "transferWithSeed" ->
                        if (info.str("destination") == creator && info.str("source") != creator) return info.str("source")
                    "createAccount", "createAccountWithSeed" ->
                        if (info.str("newAccount") == creator) return info.str("source")
                }
            }
            // Otherwise: whoever lost the most SOL while the creator gained.
            val keys = msg.a("accountKeys").asArray.map { it.str("pubkey") ?: (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
            val pre = tx.o("meta").a("preBalances").asArray.map { (it as? kotlinx.serialization.json.JsonPrimitive)?.content?.toLongOrNull() ?: 0L }
            val post = tx.o("meta").a("postBalances").asArray.map { (it as? kotlinx.serialization.json.JsonPrimitive)?.content?.toLongOrNull() ?: 0L }
            val me = keys.indexOf(creator)
            if (me < 0 || me >= pre.size || post[me] <= pre[me]) return null
            var best: String? = null
            var bestDrop = 0L
            for (i in keys.indices) {
                if (i == me || i >= pre.size) continue
                val drop = pre[i] - post[i]
                if (drop > bestDrop) {
                    bestDrop = drop
                    best = keys[i]
                }
            }
            return best
        }
    }
}

/** Records [creator] (and whether it's rotten on its own record) under its funder. */
fun FamilyNode.withCreator(creator: String, rotten: Boolean): FamilyNode = copy(
    creators = (creators + creator).distinct().takeLast(200),
    rottenCreators = if (rotten) (rottenCreators + creator).distinct().takeLast(200) else rottenCreators,
)

/** The family as seen by [creator]: everyone else its funder set up. */
fun FamilyNode.othersThan(creator: String): FamilyNode = copy(
    creators = creators - creator,
    rottenCreators = rottenCreators - creator,
)
