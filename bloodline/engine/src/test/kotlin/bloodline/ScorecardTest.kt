package bloodline

import bloodline.model.Cohort
import bloodline.model.Settings
import bloodline.model.Snap
import bloodline.model.Test
import bloodline.model.Tracked
import bloodline.model.Verdict
import bloodline.research.Scorecards
import com.google.common.truth.Truth.assertThat
import org.junit.Test as JTest
import java.time.ZoneOffset

class ScorecardTest {
    @JTest
    fun theMainTestStandsAloneAndTheRestFaceHolm() {
        fun t(id: String, p: Double) = Test(id, 0.2, 0.1, p, 100, 100, id)
        assertThat(Scorecards.realGaps(listOf(t(Scorecards.CRASH50, 0.04)))).containsExactly(Scorecards.CRASH50)

        // Four extra tests: the smallest p must beat 0.05/4, the next 0.05/3, and so on until one misses.
        val tests = listOf(t(Scorecards.CRASH50, 0.30), t("a", 0.005), t("b", 0.03), t("c", 0.012), t("d", 0.5))
        val real = Scorecards.realGaps(tests)
        assertThat(real).containsExactly("a", "c")
        assertThat(Scorecards.label(tests[2], real)).startsWith("suggestive")
        assertThat(Scorecards.label(tests[4], real)).isEqualTo("could be luck")
        assertThat(Scorecards.label(tests[1], real)).isEqualTo("real difference")
    }

    @JTest
    fun aGapMadeOfFakesIsCalledOut() {
        val now = 1_796_000_000_000L
        val t0 = now - 3_600_000L
        fun row(i: Int, cohort: Cohort, verdict: Verdict, at15m: Double) = Tracked(
            mint = "m$cohort$i", symbol = "T$i", population = "new", t0 = t0, ageMin = 2.0,
            start = Snap(t0, price = 1.0, holders = 5), cohort = cohort, cohortReason = "test", verdict = verdict,
            checks = mapOf("15m" to Snap(t0 + 15 * 60_000L, price = at15m, holders = 5)),
        )
        // Rotten: 30 fakes that all collapse, 30 that pass the fake check and hold. Unknown: 40 that
        // pass the check, 4 of which halve.
        val rows = (0 until 30).map { row(it, Cohort.ROTTEN, Verdict.FAKE, 0.05) } +
            (30 until 60).map { row(it, Cohort.ROTTEN, Verdict.CAUTION, 1.0) } +
            (0 until 40).map { row(it, Cohort.UNKNOWN, Verdict.SAFE, if (it < 4) 0.4 else 1.0) }
        val card = Scorecards.build(rows, emptyList(), emptyList(), emptyList(), emptyMap(), Settings(), null, t0, now, ZoneOffset.UTC)

        val byId = card.tests.associateBy { it.id }
        assertThat(byId.keys).containsAtLeast(Scorecards.CRASH50, Scorecards.CRASH50_PASSED, Scorecards.FAKE_RATE)
        assertThat(byId.getValue(Scorecards.CRASH50).rottenRate).isWithin(1e-9).of(0.5)
        assertThat(byId.getValue(Scorecards.CRASH50_PASSED).rottenRate).isWithin(1e-9).of(0.0)
        assertThat(byId.getValue(Scorecards.CRASH50_PASSED).unknownRate).isWithin(1e-9).of(0.1)
        assertThat(byId.getValue(Scorecards.FAKE_RATE).rottenRate).isWithin(1e-9).of(0.5)

        // The overall gap is real, but it's all fakes, which the strategies never buy.
        assertThat(card.text).contains("but mostly ones the fake-token check already rejects")
        assertThat(card.text).contains("the only ones the strategies buy, 0% of rotten vs 10% of unknown fell 50%+")
        assertThat(card.text).contains("Also a real gap")
        assertThat(card.text).contains("rated fake by the fake-token check (rotten 50% vs unknown 0%")
        assertThat(card.text).doesNotContain("working as a filter")
    }
}
