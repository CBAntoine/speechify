package bloodline.sources

import bloodline.json.a
import bloodline.json.asArray
import bloodline.json.bool
import bloodline.json.int
import bloodline.json.lng
import bloodline.json.o
import bloodline.json.str
import bloodline.net.Net
import bloodline.solana.Base58
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.math.BigInteger
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Base64

const val PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
const val TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
const val TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"

class RpcException(val code: Int, message: String) : IOException(message)

/** A token mint as the chain stores it, Token-2022 extensions included. */
data class MintInfo(
    val mint: String,
    val program: String,
    val decimals: Int,
    val supply: BigInteger,
    val mintAuthority: String?,
    val freezeAuthority: String?,
    val extensions: List<String>,
    val permanentDelegate: String? = null,
    val transferHookProgram: String? = null,
    val transferFeeBps: Int? = null,
    val transferFeeAuthority: String? = null,
    val defaultFrozen: Boolean = false,
    val nonTransferable: Boolean = false,
    val pausable: Boolean = false,
    val paused: Boolean = false,
    val metadataUpdateAuthority: String? = null,
    val confidential: Boolean = false,
    val scaledUi: Boolean = false,
    val mintCloseAuthority: String? = null,
)

/** pump.fun's bonding curve account. SOL amounts in lamports, tokens in base units. */
data class Curve(
    val virtualTokens: Long,
    val virtualSol: Long,
    val realTokens: Long,
    val realSol: Long,
    val totalSupply: Long,
    val complete: Boolean,
    val creator: String?,
    /** pump.fun's Mayhem mode: 2B supply, half held by its AI agent that trades the coin. */
    val mayhem: Boolean = false,
)

data class Sig(val signature: String, val blockTime: Long?, val failed: Boolean)

/** Solana JSON-RPC: the public endpoint by default, or your own (Helius and so on) from Settings. */
class Rpc(private val net: Net, @Volatile var url: String = DEFAULT_URL) {

    suspend fun call(method: String, params: JsonArray): JsonElement {
        val body = buildJsonObject {
            put("jsonrpc", "2.0")
            put("id", 1)
            put("method", method)
            put("params", params)
        }
        val res = net.post(url, body.toString(), errorBody = true)
        res.o("error")?.let { throw RpcException(it.int("code") ?: 0, it.str("message") ?: "RPC error") }
        return (res as? JsonObject)?.get("result") ?: JsonNull
    }

    /** getMultipleAccounts in chunks of 100; the result lines up with [keys]. */
    suspend fun accounts(keys: List<String>, encoding: String = "jsonParsed"): List<JsonObject?> {
        val out = ArrayList<JsonObject?>(keys.size)
        for (chunk in keys.chunked(100)) {
            val res = call("getMultipleAccounts", buildJsonArray {
                add(buildJsonArray { chunk.forEach { add(JsonPrimitive(it)) } })
                add(buildJsonObject { put("encoding", encoding) })
            })
            val values = res.a("value") ?: JsonArray(emptyList())
            for (i in chunk.indices) out += values.getOrNull(i) as? JsonObject
        }
        return out
    }

    suspend fun mints(mints: List<String>): Map<String, MintInfo> {
        val accs = accounts(mints)
        val out = HashMap<String, MintInfo>()
        mints.zip(accs).forEach { (m, acc) -> parseMint(m, acc)?.let { out[m] = it } }
        return out
    }

    suspend fun curves(curves: List<String>): Map<String, Curve> {
        val accs = accounts(curves, "base64")
        val out = HashMap<String, Curve>()
        curves.zip(accs).forEach { (c, acc) -> parseCurve(acc)?.let { out[c] = it } }
        return out
    }

    /** Balances of token accounts (base units). */
    suspend fun tokenAccountBalances(accounts: List<String>): Map<String, BigInteger> {
        val accs = accounts(accounts)
        val out = HashMap<String, BigInteger>()
        accounts.zip(accs).forEach { (k, acc) ->
            acc.o("data")?.o("parsed")?.o("info")?.o("tokenAmount")?.str("amount")?.toBigIntegerOrNull()?.let { out[k] = it }
        }
        return out
    }

    suspend fun signatures(address: String, limit: Int = 1000, before: String? = null): List<Sig> {
        val res = call("getSignaturesForAddress", buildJsonArray {
            add(JsonPrimitive(address))
            add(buildJsonObject {
                put("limit", limit)
                if (before != null) put("before", before)
            })
        })
        return res.asArray.mapNotNull {
            val s = it.str("signature") ?: return@mapNotNull null
            Sig(s, it.lng("blockTime"), (it as? JsonObject)?.get("err").let { e -> e != null && e !is JsonNull })
        }
    }

    suspend fun transaction(signature: String): JsonObject? =
        call("getTransaction", buildJsonArray {
            add(JsonPrimitive(signature))
            add(buildJsonObject {
                put("encoding", "jsonParsed")
                // Solana's v1 transactions (Nov 2026) are refused unless asked for; 1 covers v0 too.
                put("maxSupportedTransactionVersion", 1)
                put("commitment", "confirmed")
            })
        }) as? JsonObject

    suspend fun balance(address: String): Long =
        call("getBalance", buildJsonArray {
            add(JsonPrimitive(address))
            add(buildJsonObject { put("commitment", "confirmed") })
        }).lng("value") ?: 0L

    suspend fun latestBlockhash(): String =
        call("getLatestBlockhash", buildJsonArray { add(buildJsonObject { put("commitment", "confirmed") }) })
            .o("value")?.str("blockhash") ?: throw RpcException(0, "no blockhash")

    suspend fun send(transactionBase64: String): String =
        (call("sendTransaction", buildJsonArray {
            add(JsonPrimitive(transactionBase64))
            add(buildJsonObject {
                put("encoding", "base64")
                put("preflightCommitment", "confirmed")
                put("maxRetries", 5)
            })
        }) as? JsonPrimitive)?.content ?: throw RpcException(0, "no signature returned")

    /** "processed", "confirmed", "finalized", "failed", or null while unknown. */
    suspend fun status(signature: String): String? {
        val v = call("getSignatureStatuses", buildJsonArray {
            add(buildJsonArray { add(JsonPrimitive(signature)) })
            add(buildJsonObject { put("searchTransactionHistory", true) })
        }).a("value")?.getOrNull(0) as? JsonObject ?: return null
        val err = v["err"]
        if (err != null && err !is JsonNull) return "failed"
        return v.str("confirmationStatus")
    }

    /** How much of [mint] the wallet [owner] holds, across all its token accounts. */
    suspend fun tokenBalance(owner: String, mint: String): BigInteger {
        val res = call("getTokenAccountsByOwner", buildJsonArray {
            add(JsonPrimitive(owner))
            add(buildJsonObject { put("mint", mint) })
            add(buildJsonObject { put("encoding", "jsonParsed"); put("commitment", "confirmed") })
        })
        return res.a("value").asArray.sumOf {
            it.o("account")?.o("data")?.o("parsed")?.o("info")?.o("tokenAmount")?.str("amount")?.toBigIntegerOrNull() ?: BigInteger.ZERO
        }
    }

    companion object {
        const val DEFAULT_URL = "https://api.mainnet-beta.solana.com"

        fun heliusUrl(key: String) = "https://mainnet.helius-rpc.com/?api-key=$key"

        fun parseMint(mint: String, acc: JsonObject?): MintInfo? {
            val parsed = acc.o("data")?.o("parsed") ?: return null
            if (parsed.str("type") != "mint") return null
            val info = parsed.o("info") ?: return null
            var permanentDelegate: String? = null
            var hook: String? = null
            var feeBps: Int? = null
            var feeAuthority: String? = null
            var defaultFrozen = false
            var nonTransferable = false
            var pausable = false
            var paused = false
            var updateAuthority: String? = null
            var confidential = false
            var scaled = false
            var closeAuthority: String? = null
            val names = ArrayList<String>()
            for (ext in info.a("extensions").asArray) {
                val name = ext.str("extension") ?: continue
                names += name
                val st = ext.o("state")
                when (name) {
                    "permanentDelegate" -> permanentDelegate = st.str("delegate")
                    "transferHook" -> hook = st.str("programId")
                    "transferFeeConfig" -> {
                        feeAuthority = st.str("transferFeeConfigAuthority")
                        feeBps = listOfNotNull(
                            st.o("olderTransferFee")?.int("transferFeeBasisPoints"),
                            st.o("newerTransferFee")?.int("transferFeeBasisPoints"),
                        ).maxOrNull()
                    }
                    "defaultAccountState" -> defaultFrozen = st.str("accountState").equals("frozen", ignoreCase = true)
                    "nonTransferable" -> nonTransferable = true
                    "pausableConfig" -> {
                        pausable = st.str("authority") != null
                        paused = st.bool("paused") == true
                    }
                    "tokenMetadata" -> updateAuthority = st.str("updateAuthority")
                    "confidentialTransferMint" -> confidential = true
                    "scaledUiAmountConfig", "interestBearingConfig" -> scaled = true
                    "mintCloseAuthority" -> closeAuthority = st.str("closeAuthority")
                }
            }
            return MintInfo(
                mint = mint,
                program = acc.str("owner") ?: "",
                decimals = info.int("decimals") ?: 0,
                supply = info.str("supply")?.toBigIntegerOrNull() ?: BigInteger.ZERO,
                mintAuthority = info.str("mintAuthority"),
                freezeAuthority = info.str("freezeAuthority"),
                extensions = names,
                permanentDelegate = permanentDelegate,
                transferHookProgram = hook,
                transferFeeBps = feeBps,
                transferFeeAuthority = feeAuthority,
                defaultFrozen = defaultFrozen,
                nonTransferable = nonTransferable,
                pausable = pausable,
                paused = paused,
                metadataUpdateAuthority = updateAuthority,
                confidential = confidential,
                scaledUi = scaled,
                mintCloseAuthority = closeAuthority,
            )
        }

        fun parseCurve(acc: JsonObject?): Curve? {
            if (acc == null || acc.str("owner") != PUMP_PROGRAM) return null
            val b64 = (acc["data"] as? JsonArray)?.getOrNull(0)?.let { (it as? JsonPrimitive)?.content } ?: return null
            val raw = runCatching { Base64.getDecoder().decode(b64) }.getOrNull() ?: return null
            if (raw.size < 49) return null
            val bb = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN)
            val creator = if (raw.size >= 81) Base58.encode(raw.copyOfRange(49, 81)) else null
            return Curve(
                virtualTokens = bb.getLong(8),
                virtualSol = bb.getLong(16),
                realTokens = bb.getLong(24),
                realSol = bb.getLong(32),
                totalSupply = bb.getLong(40),
                complete = raw[48].toInt() != 0,
                creator = creator,
                mayhem = raw.size > 81 && raw[81].toInt() == 1,
            )
        }
    }
}
