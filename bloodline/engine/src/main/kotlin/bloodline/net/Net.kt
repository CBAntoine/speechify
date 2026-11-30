package bloodline.net

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.GZIPInputStream

class HttpResponse(val code: Int, val body: String, val headers: Map<String, String> = emptyMap())

/** The engine's only way out to the network, so tests can stand in for every API. */
fun interface Transport {
    suspend fun send(method: String, url: String, body: String?, headers: Map<String, String>): HttpResponse
}

/** Plain HttpURLConnection: present on every JVM and on Android, and it honours the system proxy. */
class UrlTransport(
    private val userAgent: String = "Bloodline/1.0 (+https://github.com/CBAntoine/speechify)",
    private val timeoutMs: Int = 20_000,
) : Transport {
    override suspend fun send(method: String, url: String, body: String?, headers: Map<String, String>): HttpResponse =
        withContext(Dispatchers.IO) {
            val conn = (URI(url).toURL().openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Accept-Encoding", "gzip")
                setRequestProperty("User-Agent", userAgent)
                for ((k, v) in headers) setRequestProperty(k, v)
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
            }
            try {
                if (body != null) conn.outputStream.use { it.write(body.toByteArray()) }
                val code = conn.responseCode
                val stream = if (code >= 400) conn.errorStream else conn.inputStream
                val text = stream?.let { s ->
                    val input = if (conn.contentEncoding.equals("gzip", ignoreCase = true)) GZIPInputStream(s) else s
                    input.use { it.readBytes().decodeToString() }
                } ?: ""
                val hs = HashMap<String, String>()
                for ((k, v) in conn.headerFields) if (k != null) hs[k.lowercase()] = v.joinToString(",")
                HttpResponse(code, text, hs)
            } finally {
                conn.disconnect()
            }
        }
}

class ApiException(val code: Int, message: String) : IOException(message)

/** Spaces out requests to one host so the free APIs never see a burst from us. */
class Pace(private val minIntervalMs: Long) {
    private val mutex = Mutex()
    private var next = 0L

    suspend fun await() {
        val wait = mutex.withLock {
            val now = System.currentTimeMillis()
            val at = maxOf(now, next)
            next = at + minIntervalMs
            at - now
        }
        if (wait > 0) delay(wait)
    }

    suspend fun pushBack(ms: Long) = mutex.withLock { next = maxOf(next, System.currentTimeMillis() + ms) }
}

/**
 * JSON over HTTP with a polite pace per host, retries on 429/5xx (honouring Retry-After) and
 * counters for the status screen.
 */
class Net(private val transport: Transport = UrlTransport(), private val paced: Boolean = true) {
    val json = Json { ignoreUnknownKeys = true; isLenient = true; explicitNulls = false }

    private val paces = HashMap<String, Pace>()
    private val intervals = mapOf(
        "frontend-api-v3.pump.fun" to 350L,
        "lite-api.jup.ag" to 1_000L,
        "api.jup.ag" to 1_000L,
        "api.dexscreener.com" to 250L,
        "api.geckoterminal.com" to 2_500L,
        "api.rugcheck.xyz" to 1_000L,
        "api.mainnet-beta.solana.com" to 220L,
    )

    val requests = AtomicLong()
    val failures = AtomicLong()

    /** Per host: requests, failures, and time spent waiting on answers (not on our own pacing). */
    class HostStats {
        val requests = AtomicLong()
        val failures = AtomicLong()
        val millis = AtomicLong()
    }

    private val stats = java.util.concurrent.ConcurrentHashMap<String, HostStats>()

    fun hostStats(): Map<String, HostStats> = stats.toMap()

    private fun pace(host: String): Pace = synchronized(paces) { paces.getOrPut(host) { Pace(if (paced) intervals[host] ?: 250L else 0L) } }

    suspend fun get(url: String, headers: Map<String, String> = emptyMap(), errorBody: Boolean = false): JsonElement =
        call("GET", url, null, headers, errorBody)

    suspend fun post(url: String, body: String, headers: Map<String, String> = emptyMap(), errorBody: Boolean = false): JsonElement =
        call("POST", url, body, headers, errorBody)

    /**
     * [errorBody]: for APIs that explain a 4xx in JSON the caller wants to read (Jupiter's "No routes
     * found"), return that JSON instead of throwing.
     */
    private suspend fun call(method: String, url: String, body: String?, headers: Map<String, String>, errorBody: Boolean): JsonElement {
        val host = runCatching { URI(url).host }.getOrNull() ?: "?"
        val pace = pace(host)
        val hs = stats.getOrPut(host) { HostStats() }
        var attempt = 0
        while (true) {
            pace.await()
            requests.incrementAndGet()
            hs.requests.incrementAndGet()
            val sentAt = System.currentTimeMillis()
            val res = try {
                transport.send(method, url, body, headers)
            } catch (e: IOException) {
                failures.incrementAndGet()
                hs.failures.incrementAndGet()
                if (attempt++ < 2) {
                    delay(800L * attempt)
                    continue
                }
                throw e
            } finally {
                hs.millis.addAndGet(System.currentTimeMillis() - sentAt)
            }
            if (res.code == 429 || res.code in 500..599) {
                failures.incrementAndGet()
                hs.failures.incrementAndGet()
                // Jupiter says when its window resets (epoch seconds); others send Retry-After.
                val reset = res.headers["x-ratelimit-reset"]?.trim()?.toLongOrNull()?.let { r ->
                    (if (r > 100_000_000_000L) r else r * 1000) - System.currentTimeMillis() + 250
                }?.takeIf { it > 0 }
                val retryAfter = res.headers["retry-after"]?.trim()?.toLongOrNull()?.times(1000) ?: reset ?: (1_500L * (attempt + 1))
                pace.pushBack(retryAfter.coerceIn(500, 15_000))
                if (attempt++ < 3) continue
                throw ApiException(res.code, "$host answered ${res.code}")
            }
            if (res.code >= 400) {
                if (errorBody) {
                    val el = runCatching { json.parseToJsonElement(res.body) }.getOrNull()
                    if (el != null) return el
                }
                throw ApiException(res.code, "$host answered ${res.code}: ${res.body.take(160)}")
            }
            if (res.body.isBlank()) return JsonNull
            return try {
                json.parseToJsonElement(res.body)
            } catch (e: Exception) {
                throw ApiException(res.code, "$host sent something that isn't JSON: ${res.body.take(80)}")
            }
        }
    }
}
