package com.cbantoine.pilot.agent

import java.text.Normalizer

data class AppEntry(val label: String, val packageName: String)

/** Finds the app someone means by "WhatsApp", "the camera", "texts" or "google maps". */
object AppMatcher {
    private val aliases: Map<String, List<String>> = buildMap {
        fun alias(vararg names: String, packages: List<String>) = names.forEach { put(it, packages) }
        alias("settings", "phone settings", "system settings", packages = listOf("com.android.settings"))
        alias(
            "phone", "dialer", "calls", "phone app",
            packages = listOf("com.google.android.dialer", "com.samsung.android.dialer", "com.android.dialer"),
        )
        alias(
            "messages", "sms", "texts", "text messages", "messaging",
            packages = listOf("com.google.android.apps.messaging", "com.samsung.android.messaging", "com.android.mms"),
        )
        alias(
            "camera",
            packages = listOf("com.google.android.GoogleCamera", "com.sec.android.app.camera", "com.android.camera"),
        )
        alias(
            "browser", "internet", "web", "web browser",
            packages = listOf("com.android.chrome", "com.sec.android.app.sbrowser", "org.mozilla.firefox"),
        )
        alias(
            "photos", "gallery", "pictures", "pics",
            packages = listOf("com.google.android.apps.photos", "com.sec.android.gallery3d"),
        )
        alias(
            "email", "mail", "inbox",
            packages = listOf("com.google.android.gm", "com.samsung.android.email.provider", "com.microsoft.office.outlook"),
        )
        alias(
            "clock", "alarm", "alarms", "timer", "stopwatch",
            packages = listOf("com.google.android.deskclock", "com.sec.android.app.clockpackage"),
        )
        alias("calendar", packages = listOf("com.google.android.calendar", "com.samsung.android.calendar"))
        alias("play store", "app store", "store", "google play", packages = listOf("com.android.vending"))
        alias("maps", "google maps", "navigation", packages = listOf("com.google.android.apps.maps"))
        alias("contacts", packages = listOf("com.google.android.contacts", "com.samsung.android.app.contacts"))
        alias(
            "files", "file manager", "my files", "downloads",
            packages = listOf("com.google.android.apps.nbu.files", "com.sec.android.app.myfiles", "com.google.android.documentsui"),
        )
        alias("calculator", packages = listOf("com.google.android.calculator", "com.sec.android.app.popupcalculator"))
        alias("x", "twitter", packages = listOf("com.twitter.android"))
        alias("youtube", packages = listOf("com.google.android.youtube"))
        alias("youtube music", "yt music", packages = listOf("com.google.android.apps.youtube.music"))
        alias("facebook", packages = listOf("com.facebook.katana"))
        alias("messenger", packages = listOf("com.facebook.orca"))
        alias("notes", packages = listOf("com.google.android.keep", "com.samsung.android.app.notes"))
    }

    fun normalize(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"), "")
        .lowercase()
        .replace(Regex("[^a-z0-9.]+"), " ")
        .trim()

    private fun cleanQuery(q: String): String {
        var s = normalize(q)
        for (p in listOf("open ", "the ", "my ")) if (s.startsWith(p)) s = s.removePrefix(p)
        for (x in listOf(" app", " application")) if (s.endsWith(x)) s = s.removeSuffix(x)
        return s.trim()
    }

    /** The apps that match, best first. */
    fun rank(query: String, apps: List<AppEntry>): List<AppEntry> {
        val q = cleanQuery(query)
        if (q.isEmpty()) return emptyList()
        return apps.map { it to score(q, it) }
            .filter { it.second > 0 }
            .sortedWith(compareByDescending<Pair<AppEntry, Int>> { it.second }.thenBy { it.first.label.length })
            .map { it.first }
    }

    /** The one app meant, when there's a clear winner. */
    fun best(query: String, apps: List<AppEntry>): AppEntry? {
        val q = cleanQuery(query)
        val scored = apps.map { it to score(q, it) }.filter { it.second > 0 }.sortedByDescending { it.second }
        val top = scored.firstOrNull() ?: return null
        val second = scored.getOrNull(1)
        // A weak match only counts if nothing else comes close.
        return if (top.second >= 70 || second == null || top.second - second.second >= 15) top.first else null
    }

    fun score(q: String, app: AppEntry): Int {
        val label = normalize(app.label)
        val pkg = app.packageName.lowercase()
        if (q == pkg) return 100
        aliases[q]?.let { if (app.packageName in it) return 98 - it.indexOf(app.packageName) }
        if (label == q) return 96
        val bareQ = q.replace(" ", "")
        if (label.replace(" ", "") == bareQ) return 94
        if (label.startsWith("$q ")) return 85
        if (q.startsWith("$label ")) return 75
        if (" $label ".contains(" $q ")) return 72
        if (q.length >= 3 && label.contains(q)) return 60
        if (bareQ.length >= 3 && pkg.split('.').any { it == bareQ }) return 58
        if (bareQ.length >= 4 && pkg.contains(bareQ)) return 50
        if (q.length >= 4 && levenshtein(label, q) <= maxOf(1, q.length / 4)) return 45
        val overlap = q.split(' ').filter { it.length > 2 }.toSet().intersect(label.split(' ').toSet()).size
        return if (overlap > 0) 30 + overlap * 5 else 0
    }

    private fun levenshtein(a: String, b: String): Int {
        val dp = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            var prev = dp[0]
            dp[0] = i
            for (j in 1..b.length) {
                val tmp = dp[j]
                dp[j] = minOf(dp[j] + 1, dp[j - 1] + 1, prev + if (a[i - 1] == b[j - 1]) 0 else 1)
                prev = tmp
            }
        }
        return dp[b.length]
    }
}
