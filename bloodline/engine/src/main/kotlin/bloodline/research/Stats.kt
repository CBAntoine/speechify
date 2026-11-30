package bloodline.research

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.sqrt

/** The statistics behind the scorecard's "is this difference real or luck?" lines. */
object Stats {

    /** 95% Wilson interval for k successes in n tries. */
    fun wilson(k: Int, n: Int, z: Double = 1.96): Pair<Double, Double> {
        if (n == 0) return 0.0 to 1.0
        val p = k.toDouble() / n
        val d = 1 + z * z / n
        val c = p + z * z / (2 * n)
        val r = z * sqrt(p * (1 - p) / n + z * z / (4.0 * n * n))
        return ((c - r) / d).coerceIn(0.0, 1.0) to ((c + r) / d).coerceIn(0.0, 1.0)
    }

    private fun logFactorials(n: Int): DoubleArray {
        val f = DoubleArray(n + 1)
        for (i in 2..n) f[i] = f[i - 1] + ln(i.toDouble())
        return f
    }

    /**
     * Two-sided Fisher exact test on the table [[a, b], [c, d]]: the chance of a split at least this
     * lopsided if both groups really had the same rate.
     */
    fun fisher(a: Int, b: Int, c: Int, d: Int): Double {
        val n = a + b + c + d
        if (n == 0) return 1.0
        val lf = logFactorials(n)
        val r1 = a + b
        val r2 = c + d
        val c1 = a + c
        val c2 = b + d
        fun logP(x: Int): Double = lf[r1] + lf[r2] + lf[c1] + lf[c2] - lf[n] - lf[x] - lf[r1 - x] - lf[c1 - x] - lf[r2 - c1 + x]
        val lo = maxOf(0, c1 - r2)
        val hi = minOf(r1, c1)
        val observed = logP(a)
        var p = 0.0
        for (x in lo..hi) {
            val lp = logP(x)
            if (lp <= observed + 1e-7) p += exp(lp)
        }
        return p.coerceIn(0.0, 1.0)
    }

    private fun erf(x: Double): Double {
        // Abramowitz & Stegun 7.1.26 (max error 1.5e-7).
        val t = 1 / (1 + 0.3275911 * abs(x))
        val y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x)
        return if (x >= 0) y else -y
    }

    fun normalCdf(z: Double): Double = 0.5 * (1 + erf(z / sqrt(2.0)))

    /** Two-sided Mann-Whitney U test: do two groups' returns come from the same distribution? */
    fun mannWhitney(x: List<Double>, y: List<Double>): Double {
        val n1 = x.size
        val n2 = y.size
        if (n1 < 3 || n2 < 3) return 1.0
        val all = (x.map { it to 0 } + y.map { it to 1 }).sortedBy { it.first }
        val ranks = DoubleArray(all.size)
        var i = 0
        var tieTerm = 0.0
        while (i < all.size) {
            var j = i
            while (j + 1 < all.size && all[j + 1].first == all[i].first) j++
            val r = (i + j) / 2.0 + 1
            for (k in i..j) ranks[k] = r
            val t = (j - i + 1).toDouble()
            tieTerm += t * t * t - t
            i = j + 1
        }
        val r1 = all.indices.filter { all[it].second == 0 }.sumOf { ranks[it] }
        val u1 = r1 - n1 * (n1 + 1) / 2.0
        val mu = n1 * n2 / 2.0
        val n = (n1 + n2).toDouble()
        val sigma = sqrt(n1 * n2 / 12.0 * ((n + 1) - tieTerm / (n * (n - 1))))
        if (sigma == 0.0) return 1.0
        val z = (abs(u1 - mu) - 0.5) / sigma
        return (2 * (1 - normalCdf(z.coerceAtLeast(0.0)))).coerceIn(0.0, 1.0)
    }

    /** ROC AUC from scores and 0/1 labels (the Mann-Whitney identity). */
    fun auc(scores: List<Double>, labels: List<Int>): Double? {
        val pos = scores.indices.filter { labels[it] == 1 }.map { scores[it] }
        val neg = scores.indices.filter { labels[it] == 0 }.map { scores[it] }
        if (pos.size < 5 || neg.size < 5) return null
        val all = (pos.map { it to 1 } + neg.map { it to 0 }).sortedBy { it.first }
        var rankSum = 0.0
        var i = 0
        while (i < all.size) {
            var j = i
            while (j + 1 < all.size && all[j + 1].first == all[i].first) j++
            val r = (i + j) / 2.0 + 1
            for (k in i..j) if (all[k].second == 1) rankSum += r
            i = j + 1
        }
        return (rankSum - pos.size * (pos.size + 1) / 2.0) / (pos.size.toDouble() * neg.size)
    }

    fun median(xs: List<Double>): Double? {
        if (xs.isEmpty()) return null
        val s = xs.sorted()
        val m = s.size / 2
        return if (s.size % 2 == 1) s[m] else (s[m - 1] + s[m]) / 2
    }

    /** Largest peak-to-trough fall of an equity curve, in percent. */
    fun maxDrawdownPct(equity: List<Double>): Double {
        var peak = Double.NEGATIVE_INFINITY
        var worst = 0.0
        for (e in equity) {
            if (e > peak) peak = e
            if (peak > 0) worst = maxOf(worst, (peak - e) / peak * 100)
        }
        return worst
    }
}
