package bloodline.analysis

import bloodline.model.Cohort
import bloodline.model.LearnerState
import bloodline.model.Lineage
import bloodline.model.Report
import bloodline.model.Token
import bloodline.research.Stats
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.tanh

/** What the learner sees about a token at the moment it's classified. Order matters: bump VERSION to change it. */
object Features {
    const val VERSION = 1
    val NAMES = listOf(
        "bias", "liquidity", "market cap", "age", "holders", "organic score", "buy share 1h",
        "net buyers 1h", "price change 1h", "top holders", "creator's coins", "graduation rate",
        "risk score", "rotten", "clean", "on bonding curve", "traders 1h",
    )

    /** Starting weights before any data: mild hunches, small enough for the data to overrule. */
    val PRIOR = listOf(
        -2.0, 0.3, 0.1, -0.1, 0.3, 0.8, 0.6, 0.5, 0.2, -0.6, -0.3, 0.4, -1.0, -0.3, 0.2, 0.0, 0.3,
    )

    fun of(t: Token, lineage: Lineage?, report: Report?, now: Long): List<Double> {
        val h1 = t.s1h
        val buyShare = h1?.let { w -> if (w.volume > 0) (w.buyVolume ?: 0.0) / w.volume - 0.5 else 0.0 } ?: 0.0
        val mints = lineage?.devMints ?: t.audit?.devMints
        val migr = lineage?.devMigrations ?: t.audit?.devMigrations
        return listOf(
            1.0,
            log10((t.liquidityUsd ?: 0.0) + 1) / 6,
            log10((t.mcapUsd ?: 0.0) + 1) / 7,
            log10((t.ageMin(now) ?: 0.0).coerceAtLeast(0.0) + 1) / 4,
            log10((t.holders ?: 0).toDouble() + 1) / 4,
            (t.organicScore ?: 0.0) / 100,
            buyShare,
            tanh((h1?.numNetBuyers ?: 0) / 20.0),
            tanh((h1?.priceChange ?: 0.0) / 100.0),
            (t.audit?.topHoldersPct ?: 0.0) / 100,
            log10((mints ?: 0).toDouble() + 1) / 4,
            if (mints != null && mints > 0) (migr ?: 0).toDouble() / mints else 0.0,
            (report?.score ?: 0) / 100.0,
            if (lineage?.cohort == Cohort.ROTTEN) 1.0 else 0.0,
            if (lineage?.cohort == Cohort.CLEAN) 1.0 else 0.0,
            if (t.onCurve) 1.0 else 0.0,
            tanh((h1?.numTraders ?: 0) / 50.0),
        )
    }
}

/**
 * Online logistic regression: predicts whether a token is up 20% or more an hour after it was
 * classified. It learns from every token the experiment follows, scores each prediction before
 * seeing the answer (so its accuracy is honest), and only gets a say in trading once that accuracy
 * beats a coin flip on enough tokens.
 */
class Learner(state: LearnerState) {
    private var w = DoubleArray(Features.PRIOR.size) { i -> state.weights.getOrNull(i) ?: Features.PRIOR[i] }
    private var n = if (state.featureVersion == Features.VERSION) state.n else 0
    private var positives = state.positives
    private val evalP = ArrayDeque(state.evalP)
    private val evalY = ArrayDeque(state.evalY)

    fun predict(x: List<Double>): Double {
        var z = 0.0
        for (i in w.indices) z += w[i] * (x.getOrNull(i) ?: 0.0)
        return 1 / (1 + exp(-z.coerceIn(-30.0, 30.0)))
    }

    /** [predicted] is what the model said at classification time, before this outcome was known. */
    fun learn(x: List<Double>, y: Boolean, predicted: Double?) {
        if (predicted != null) {
            evalP.addLast(predicted)
            evalY.addLast(if (y) 1 else 0)
            while (evalP.size > 2_000) {
                evalP.removeFirst()
                evalY.removeFirst()
            }
        }
        val p = predict(x)
        val err = (if (y) 1.0 else 0.0) - p
        val lr = 0.05 / (1 + n / 5_000.0)
        for (i in w.indices) {
            val xi = x.getOrNull(i) ?: 0.0
            val l2 = if (i == 0) 0.0 else 1e-4 * w[i]
            w[i] += lr * (err * xi - l2)
        }
        n++
        if (y) positives++
    }

    /** Area under the ROC curve of past predictions: 0.5 is a coin flip, 1.0 is perfect. */
    fun auc(): Double? = Stats.auc(evalP.toList(), evalY.toList())

    val labeled: Int get() = n
    val baseRate: Double? get() = if (n > 0) positives.toDouble() / n else null
    val evaluated: Int get() = evalP.size

    /** Trusted once it has scored 300+ tokens with an AUC of 0.55 or better. */
    fun trusted(): Boolean = evalP.size >= 300 && (auc() ?: 0.0) >= 0.55

    /** The score a token needs to be in the model's top 30% of recent predictions. */
    fun topThreshold(): Double? {
        if (evalP.size < 100) return null
        val sorted = evalP.sorted()
        return sorted[(sorted.size * 0.7).toInt().coerceAtMost(sorted.size - 1)]
    }

    fun state() = LearnerState(w.toList(), n, positives, evalP.toList(), evalY.toList(), Features.VERSION)

    fun logLoss(): Double? {
        if (evalP.isEmpty()) return null
        return evalP.zip(evalY).map { (p, y) -> -(if (y == 1) ln(p.coerceAtLeast(1e-9)) else ln((1 - p).coerceAtLeast(1e-9))) }.average()
    }
}
