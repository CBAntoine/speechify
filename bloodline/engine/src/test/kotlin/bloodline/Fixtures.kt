package bloodline

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

object Fixtures {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    fun text(name: String): String =
        requireNotNull(Fixtures::class.java.getResourceAsStream("/fixtures/$name")) { "missing fixture $name" }.readBytes().decodeToString()

    fun json(name: String): JsonElement = json.parseToJsonElement(text(name))
}
