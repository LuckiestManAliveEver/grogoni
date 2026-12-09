package market.grogoni.app.webbundle

import org.json.JSONObject
import java.security.MessageDigest
import java.security.PublicKey
import java.security.Signature

/** One file of the web application, by the hash it must have. */
data class WebFile(val sha256: String, val bytes: Long)

/** A zip holding some of the files. Parts whose files the phone already has are not downloaded. */
data class WebPart(val url: String, val sha256: String, val bytes: Long, val files: Map<String, WebFile>)

class WebUpdateException(message: String) : Exception(message)

/**
 * A build of apps/web offered to installed apps. Only [verify] makes one from downloaded bytes, so
 * nothing in it is read before its signature is checked.
 *
 * Wire format: the ECDSA P-256 / SHA-256 signature in hex, a newline, then the signed JSON.
 */
class WebUpdateManifest private constructor(
    val sequence: Long,
    val buildId: String,
    val minHostVersionCode: Int,
    val parts: List<WebPart>,
    val raw: ByteArray,
) {
    val files: Map<String, WebFile> = parts.fold(emptyMap()) { all, part -> all + part.files }

    companion object {
        const val MAX_MANIFEST_BYTES = 1_000_000
        const val MAX_PART_BYTES = 64L * 1024 * 1024
        private const val MAX_TOTAL_BYTES = 128L * 1024 * 1024
        private val HASH = Regex("[0-9a-f]{64}")
        private val PATH = Regex("[A-Za-z0-9._@-]+(/[A-Za-z0-9._@-]+)*")

        fun verify(envelope: ByteArray, key: PublicKey): WebUpdateManifest {
            if (envelope.size > MAX_MANIFEST_BYTES) throw WebUpdateException("The update manifest is too large.")
            val newline = envelope.indexOf('\n'.code.toByte())
            if (newline !in 2..400) throw WebUpdateException("The update manifest is not signed.")
            val payload = envelope.copyOfRange(newline + 1, envelope.size)
            val genuine = runCatching {
                Signature.getInstance("SHA256withECDSA").run {
                    initVerify(key)
                    update(payload)
                    verify(unhex(String(envelope, 0, newline, Charsets.US_ASCII)))
                }
            }.getOrDefault(false)
            if (!genuine) throw WebUpdateException("The update signature is not valid.")
            return parse(payload, envelope)
        }

        /** The signed bytes are ours, but a mistake in them must fail here rather than in the app. */
        private fun parse(payload: ByteArray, envelope: ByteArray): WebUpdateManifest {
            val json = JSONObject(String(payload, Charsets.UTF_8))
            if (json.getInt("schemaVersion") != 1) throw WebUpdateException("Unknown update format.")
            val sequence = json.getLong("sequence")
            if (sequence <= 0) throw WebUpdateException("The update has no sequence.")
            val partList = json.getJSONArray("parts")
            val parts = (0 until partList.length()).map { index ->
                val part = partList.getJSONObject(index)
                val files = part.getJSONObject("files")
                val entries = files.keys().asSequence().associateWith { path ->
                    if (!safePath(path)) throw WebUpdateException("Unsafe path in the update: $path")
                    val file = files.getJSONObject(path)
                    WebFile(hash(file.getString("sha256")), size(file.getLong("bytes")))
                }
                val url = part.getString("url")
                if (!url.startsWith("https://")) throw WebUpdateException("Updates must use HTTPS.")
                WebPart(url, hash(part.getString("sha256")), size(part.getLong("bytes")), entries)
            }
            val manifest = WebUpdateManifest(
                sequence, json.getString("buildId"), json.getInt("minHostVersionCode"), parts, envelope
            )
            if ("index.html" !in manifest.files) throw WebUpdateException("The update has no index.html.")
            if (manifest.files.values.sumOf { it.bytes } > MAX_TOTAL_BYTES) throw WebUpdateException("The update is too large.")
            return manifest
        }

        fun safePath(path: String): Boolean =
            path.length <= 300 && PATH.matches(path) && path.split('/').none { it.startsWith(".") }

        private fun hash(value: String): String =
            if (HASH.matches(value)) value else throw WebUpdateException("Invalid hash in the update.")

        private fun size(value: Long): Long =
            if (value in 0..MAX_PART_BYTES) value else throw WebUpdateException("Invalid size in the update.")

        fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }

        fun sha256(bytes: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(bytes))

        private fun unhex(text: String): ByteArray {
            require(text.length % 2 == 0)
            return ByteArray(text.length / 2) { text.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
        }
    }
}
