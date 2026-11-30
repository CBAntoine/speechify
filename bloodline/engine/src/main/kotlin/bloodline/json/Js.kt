package bloodline.json

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

// Forgiving readers for API JSON: a missing key, a null or a number sent as text all come back sensibly.

private fun JsonElement?.prim(k: String): JsonPrimitive? = ((this as? JsonObject)?.get(k)) as? JsonPrimitive

fun JsonElement?.str(k: String): String? = prim(k)?.contentOrNull?.takeIf { it.isNotEmpty() }

fun JsonElement?.dbl(k: String): Double? = prim(k)?.let { it.doubleOrNull ?: it.contentOrNull?.toDoubleOrNull() }?.takeIf { it.isFinite() }

fun JsonElement?.lng(k: String): Long? = prim(k)?.let { it.longOrNull ?: it.contentOrNull?.toDoubleOrNull()?.toLong() }

fun JsonElement?.int(k: String): Int? = lng(k)?.toInt()

fun JsonElement?.bool(k: String): Boolean? = prim(k)?.let { it.booleanOrNull ?: it.contentOrNull?.toBooleanStrictOrNull() }

fun JsonElement?.o(k: String): JsonObject? = (this as? JsonObject)?.get(k) as? JsonObject

fun JsonElement?.a(k: String): JsonArray? = (this as? JsonObject)?.get(k) as? JsonArray

val JsonElement?.asArray: JsonArray get() = this as? JsonArray ?: JsonArray(emptyList())

val JsonElement?.asObject: JsonObject? get() = this as? JsonObject
