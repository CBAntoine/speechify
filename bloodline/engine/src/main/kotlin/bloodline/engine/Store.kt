package bloodline.engine

import bloodline.analysis.KnownToken
import bloodline.model.Account
import bloodline.model.EquityPoint
import bloodline.model.FamilyNode
import bloodline.model.LearnerState
import bloodline.model.Lineage
import bloodline.model.LogLine
import bloodline.model.PastCoin
import bloodline.model.Position
import bloodline.model.Report
import bloodline.model.Scorecard
import bloodline.model.Settings
import bloodline.model.Token
import bloodline.model.Tracked
import bloodline.model.Trade
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File

/** What a wallet's earlier launches and first funder looked like when last checked. */
@Serializable
data class CreatorRecord(
    val dev: String,
    val checkedAt: Long,
    val past: List<PastCoin>? = null,
    val pastCheckedAt: Long = 0,
    val traced: Boolean = false,
    val funder: String? = null,
    val funderLabel: String? = null,
    val hub: Boolean = false,
    val busy: Boolean = false,
)

@Serializable
data class ScanSummary(
    val at: Long,
    val newClassified: Int,
    val trending: Int,
    val rotten: Int,
    val unknown: Int,
    val clean: Int,
    val fake: Int,
    val danger: Int,
    val deepChecked: Int,
    val opened: Int,
    val tookMs: Long,
    val errors: List<String> = emptyList(),
    /** Older tokens the survivor strategy looked at, including ones already being followed. */
    val trendingSeen: Int = 0,
    val screens: List<ScreenTally> = emptyList(),
)

/** What one strategy made of a scan: how many tokens it looked at, how far they got, and why the rest didn't. */
@Serializable
data class ScreenTally(
    val strategy: String,
    val name: String,
    val considered: Int,
    val passedScreen: Int,
    val fullyChecked: Int = 0,
    val passedFullCheck: Int = 0,
    val bought: Int = 0,
    /** Set when the strategy couldn't buy at all this scan: its open positions are full, it's paused, and so on. */
    val blocked: String? = null,
    /** Why tokens were passed over, most common first. */
    val reasons: Map<String, Int> = emptyMap(),
) {
    fun topReasons(n: Int = 3): List<Pair<String, Int>> = reasons.entries.sortedByDescending { it.value }.take(n).map { it.key to it.value }

    /** "12 of 98 fit its screen · 8 fully checked · 3 passed · 1 bought", or why it couldn't buy. */
    fun summary(): String {
        val fit = "$passedScreen of $considered fit its screen"
        return if (blocked != null) "not buying ($blocked) · $fit" else "$fit · $fullyChecked fully checked · $passedFullCheck passed · $bought bought"
    }

    fun reasonsLine(n: Int = 3): String? =
        topReasons(n).takeIf { it.isNotEmpty() }?.joinToString(", ", prefix = "Most often passed over: ") { (why, count) -> "$why ($count)" }
}

/** Everything the bot remembers between runs, except finished experiment rows (see [Store.appendDone]). */
@Serializable
data class EngineState(
    val version: Int = 1,
    val startedAt: Long,
    val settings: Settings = Settings(),
    val accounts: List<Account> = emptyList(),
    val positions: List<Position> = emptyList(),
    val trades: List<Trade> = emptyList(),
    /** The experiment's tokens still inside their 24-hour follow-up. */
    val tracked: List<Tracked> = emptyList(),
    /** Detail for recently seen tokens, for the app's token screens (capped). */
    val tokens: Map<String, Token> = emptyMap(),
    val reports: Map<String, Report> = emptyMap(),
    val lineages: Map<String, Lineage> = emptyMap(),
    val creators: Map<String, CreatorRecord> = emptyMap(),
    val family: Map<String, FamilyNode> = emptyMap(),
    val scorecards: List<Scorecard> = emptyList(),
    val learner: LearnerState = LearnerState(),
    val log: List<LogLine> = emptyList(),
    val equity: Map<String, List<EquityPoint>> = emptyMap(),
    val lastScanAt: Long = 0,
    val lastCheckAt: Long = 0,
    val lastScorecardDay: String = "",
    val verifiedAt: Long = 0,
    val lastScan: ScanSummary? = null,
    val scans: Int = 0,
    /** Mints of the latest scan, newest first, for the scanner list. */
    val latest: List<String> = emptyList(),
    val liveDay: String = "",
    val liveDayPnlSol: Double = 0.0,
    val liveHalted: String? = null,
    val doneCount: Int = 0,
)

interface Store {
    fun load(): EngineState?
    fun save(state: EngineState)
    /** The most recent [limit] finished rows. */
    fun loadDone(limit: Int = Int.MAX_VALUE): List<Tracked>
    fun appendDone(rows: List<Tracked>)
    fun clearDone()
    fun loadVerified(): List<KnownToken>
    fun saveVerified(list: List<KnownToken>)
}

/** JSON files in one folder; each save writes a temp file and renames it, so a crash can't corrupt state. */
class FileStore(private val dir: File) : Store {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = false }
    private val stateFile = File(dir, "state.json")
    private val doneFile = File(dir, "experiment-done.jsonl")
    private val verifiedFile = File(dir, "verified.json")

    init {
        dir.mkdirs()
    }

    private fun writeAtomic(f: File, text: String) {
        val tmp = File(f.parentFile, f.name + ".tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(f)) {
            f.delete()
            tmp.renameTo(f)
        }
    }

    override fun load(): EngineState? = runCatching {
        if (stateFile.exists()) json.decodeFromString(EngineState.serializer(), stateFile.readText()) else null
    }.getOrNull()

    @Synchronized
    override fun save(state: EngineState) = writeAtomic(stateFile, json.encodeToString(EngineState.serializer(), state))

    override fun loadDone(limit: Int): List<Tracked> = runCatching {
        if (!doneFile.exists()) return emptyList()
        // Keep only the last [limit] lines as text, then parse just those.
        val tail = ArrayDeque<String>()
        doneFile.useLines { lines ->
            for (l in lines) {
                if (l.isBlank()) continue
                tail.addLast(l)
                if (tail.size > limit) tail.removeFirst()
            }
        }
        tail.mapNotNull { runCatching { json.decodeFromString(Tracked.serializer(), it) }.getOrNull() }
    }.getOrDefault(emptyList())

    /** Every finished row ever recorded, one at a time, oldest first. */
    fun forEachDone(block: (Tracked) -> Unit) {
        if (!doneFile.exists()) return
        doneFile.useLines { lines ->
            for (l in lines) if (l.isNotBlank()) runCatching { json.decodeFromString(Tracked.serializer(), l) }.getOrNull()?.let(block)
        }
    }

    @Synchronized
    override fun appendDone(rows: List<Tracked>) {
        if (rows.isEmpty()) return
        doneFile.appendText(rows.joinToString("") { json.encodeToString(Tracked.serializer(), it.copy(features = emptyList())) + "\n" })
    }

    override fun clearDone() {
        doneFile.delete()
    }

    override fun loadVerified(): List<KnownToken> = runCatching {
        if (verifiedFile.exists()) json.decodeFromString(ListSerializer(KnownToken.serializer()), verifiedFile.readText()) else emptyList()
    }.getOrDefault(emptyList())

    override fun saveVerified(list: List<KnownToken>) = writeAtomic(verifiedFile, json.encodeToString(ListSerializer(KnownToken.serializer()), list))

    /** Every experiment row (all finished ones from disk, then [active]) as CSV, for a spreadsheet. */
    fun exportCsv(active: List<Tracked>, out: File): Int {
        var n = 0
        out.printWriter().use { w ->
            w.println("mint,symbol,population,classified_at,age_min,cohort,cohort_reason,verdict,risk_score,flags,price0,mcap0,ret_15m,ret_1h,ret_4h,ret_24h,bought")
            fun write(r: Tracked) {
                n++
                fun q(s: String) = "\"" + s.replace("\"", "'") + "\""
                w.println(listOf(
                    r.mint, q(r.symbol), r.population, r.t0, r.ageMin ?: "", r.cohort, q(r.cohortReason), r.verdict, r.score,
                    q(r.flags.joinToString(" ")), r.start.price ?: "", r.start.mcap ?: "",
                    r.ret("15m") ?: "", r.ret("1h") ?: "", r.ret("4h") ?: "", r.ret("24h") ?: "", r.bought,
                ).joinToString(","))
            }
            forEachDone(::write)
            active.forEach(::write)
        }
        return n
    }
}

/** For tests and for running without a disk. */
class MemoryStore : Store {
    var state: EngineState? = null
    val done = ArrayList<Tracked>()
    var verified: List<KnownToken> = emptyList()
    override fun load() = state
    override fun save(state: EngineState) { this.state = state }
    override fun loadDone(limit: Int): List<Tracked> = done.takeLast(limit)
    override fun appendDone(rows: List<Tracked>) { done += rows }
    override fun clearDone() = done.clear()
    override fun loadVerified() = verified
    override fun saveVerified(list: List<KnownToken>) { verified = list }
}
