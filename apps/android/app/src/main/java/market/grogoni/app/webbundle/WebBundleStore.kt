package market.grogoni.app.webbundle

import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.security.PublicKey
import java.util.zip.ZipInputStream

/** The web application built into this app, and the sequence of the commit it came from. */
interface PackagedWeb {
    val sequence: Long
    fun hash(path: String): String?
    fun read(path: String): ByteArray?
}

/** A downloaded build, ready to serve. */
class WebBundle internal constructor(
    val sequence: Long,
    private val directory: File,
    private val files: Map<String, WebFile>,
    private val packaged: PackagedWeb,
) {
    fun read(path: String): ByteArray? {
        if (path !in files) return null
        val file = File(directory, "files/$path")
        // Files identical to the packaged ones are not stored twice (WebBundleStore.usable).
        return runCatching { if (file.isFile) file.readBytes() else packaged.read(path) }.getOrNull()
    }

    /** The page started. Until this is called, the build is on trial. */
    fun confirm() {
        // On a full disk the build stays on trial; the page asks again at the next opening.
        runCatching { File(directory, CONFIRMED).createNewFile() }
    }

    internal companion object { const val CONFIRMED = "confirmed" }
}

/**
 * Downloaded builds of apps/web, one directory per sequence. A build is written to a staging
 * directory, checked file by file against the signed manifest, and only then renamed into place,
 * so a directory named by a sequence is always complete. One that never reports the page started
 * is given up on after [MAX_TRIALS] openings, for the newest earlier build that works or the one
 * packaged in the app.
 */
class WebBundleStore(
    private val root: File,
    private val packaged: PackagedWeb,
    private val hostVersionCode: Int,
    private val key: PublicKey,
) {
    /** The build to open with, or null for the packaged one. Call only while no page is open. */
    fun select(): WebBundle? {
        var chosen: WebBundle? = null
        var kept = 0
        for (directory in directories()) {
            val rejected = File(directory, REJECTED).exists()
            when {
                // The app itself was updated past this build.
                sequenceOf(directory) <= packaged.sequence -> directory.deleteRecursively()
                // Its marker stays, so the same build is not downloaded again.
                rejected -> Unit
                chosen == null -> {
                    chosen = open(directory)
                }
                // One earlier build that is known to work is the way back.
                kept == 0 && File(directory, WebBundle.CONFIRMED).exists() -> kept++
                else -> directory.deleteRecursively()
            }
        }
        return chosen
    }

    private fun open(directory: File): WebBundle? {
        val manifest = runCatching { WebUpdateManifest.verify(File(directory, MANIFEST).readBytes(), key) }.getOrNull()
        if (manifest == null || !usable(directory, manifest)) {
            // Not its fault: say, an app update replaced packaged files it shared. Download it again.
            directory.deleteRecursively()
            return null
        }
        if (!File(directory, WebBundle.CONFIRMED).exists()) {
            val trials = File(directory, TRIALS)
            val count = runCatching { trials.readText().toInt() }.getOrDefault(0)
            if (count >= MAX_TRIALS) {
                reject(directory)
                return null
            }
            trials.writeText((count + 1).toString())
        }
        return WebBundle(manifest.sequence, directory, manifest.files, packaged)
    }

    /** Every file is here, or is byte for byte the one packaged in this version of the app. */
    private fun usable(directory: File, manifest: WebUpdateManifest): Boolean =
        manifest.minHostVersionCode <= hostVersionCode && manifest.files.all { (path, file) ->
            File(directory, "files/$path").length() == file.bytes && File(directory, "files/$path").isFile ||
                packaged.hash(path) == file.sha256
        }

    private fun reject(directory: File) {
        // Marked first, so a full disk cannot lose the mark and download the same build again.
        File(directory, REJECTED).createNewFile()
        File(directory, "files").deleteRecursively()
    }

    /**
     * Whether this build should be downloaded: newer than anything installed before, and this app
     * can run it. The newest one itself may be downloaded again if its files are gone.
     */
    fun wants(manifest: WebUpdateManifest): Boolean =
        manifest.minHostVersionCode <= hostVersionCode && manifest.sequence > packaged.sequence &&
            manifest.sequence >= highest() && !File(root, manifest.sequence.toString()).exists()

    /** Kept apart from the builds, so deleting one never lets an older one back in. */
    private fun highest(): Long = runCatching { highestFile.readText().toLong() }.getOrDefault(0)

    /** One per signing key: whatever an exposed key signed must not outrank its replacement. */
    private val highestFile = File(root, "highest-${WebUpdateManifest.sha256(key.encoded).take(16)}")

    private fun remember(sequence: Long) {
        val next = File(root, "highest.new")
        write(next, sequence.toString().toByteArray())
        if (!next.renameTo(highestFile)) throw WebUpdateException("The update could not be saved.")
    }

    /** Storage the install takes: the files this app does not already contain, and their zips. */
    fun bytesNeeded(manifest: WebUpdateManifest): Long = manifest.parts.sumOf { part ->
        val missing = part.files.filter { (path, file) -> packaged.hash(path) != file.sha256 }
        if (missing.isEmpty()) 0 else part.bytes + missing.values.sumOf { it.bytes }
    }

    /** Downloads what is missing ([download] may find the start of the file there), verifies all of it, and leaves the build for the next opening. */
    // One lock for every store: the two kinds of scheduled update can run at once.
    fun install(manifest: WebUpdateManifest, download: (WebPart, File) -> Unit) = synchronized(WebBundleStore) {
        if (!wants(manifest)) return@synchronized
        val staging = File(root, STAGING)
        staging.deleteRecursively()
        val files = File(staging, "files")
        val parts = manifest.parts.map { partial(it).name }
        root.listFiles { file -> file.name.endsWith(".part") && file.name !in parts }?.forEach { it.delete() }
        try {
            if (!files.mkdirs()) throw WebUpdateException("No space for the update.")
            for (part in manifest.parts) {
                val missing = part.files.filterNot { (path, file) -> packaged.hash(path) == file.sha256 || reuse(path, file, files) }
                if (missing.isEmpty()) continue
                val zip = partial(part)
                download(part, zip)
                val genuine = zip.length() == part.bytes && zip.inputStream().use { digest(it) } == part.sha256
                if (!genuine) zip.delete()
                if (!genuine) throw WebUpdateException("The update download does not match its signature.")
                unpack(zip, missing, files)
            }
            write(File(staging, MANIFEST), manifest.raw)
            if (!usable(staging, manifest)) throw WebUpdateException("The update is incomplete.")
            remember(manifest.sequence)
            if (!staging.renameTo(File(root, manifest.sequence.toString()))) throw WebUpdateException("The update could not be saved.")
            manifest.parts.forEach { partial(it).delete() }
        } finally {
            staging.deleteRecursively()
        }
    }

    /** Kept when a download is interrupted, so that the next attempt continues it. */
    private fun partial(part: WebPart) = File(root, "${part.sha256}.part")

    /** Whether an interrupted download of this build is waiting to be continued. */
    fun resuming(manifest: WebUpdateManifest): Boolean = manifest.parts.any { partial(it).length() > 0 }

    /** Large files rarely change: take them from a build already here. */
    private fun reuse(path: String, wanted: WebFile, into: File): Boolean {
        for (directory in directories()) {
            val source = File(directory, "files/$path")
            if (source.length() != wanted.bytes || !source.isFile) continue
            if (source.inputStream().use { digest(it) } != wanted.sha256) continue
            val target = File(into, path)
            target.parentFile?.mkdirs()
            FileOutputStream(target).use { output ->
                source.inputStream().use { it.copyTo(output) }
                output.fd.sync()
            }
            return true
        }
        return false
    }

    private fun unpack(zip: File, wanted: Map<String, WebFile>, into: File) {
        val left = wanted.toMutableMap()
        ZipInputStream(zip.inputStream().buffered()).use { input ->
            while (true) {
                val entry = input.nextEntry ?: break
                // Only names in the signed manifest are written, so an entry cannot escape.
                val file = left.remove(entry.name) ?: continue
                val target = File(into, entry.name)
                target.parentFile?.mkdirs()
                val hash = MessageDigest.getInstance("SHA-256")
                var size = 0L
                FileOutputStream(target).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        size += read
                        if (size > file.bytes) throw WebUpdateException("The update has an oversized file: ${entry.name}")
                        hash.update(buffer, 0, read)
                        output.write(buffer, 0, read)
                    }
                    output.fd.sync()
                }
                if (size != file.bytes || WebUpdateManifest.hex(hash.digest()) != file.sha256)
                    throw WebUpdateException("The update has a wrong file: ${entry.name}")
            }
        }
        if (left.isNotEmpty()) throw WebUpdateException("The update is missing ${left.keys.first()}.")
    }

    private fun write(file: File, bytes: ByteArray) = FileOutputStream(file).use { it.write(bytes); it.fd.sync() }

    private fun digest(input: InputStream): String {
        val hash = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val read = input.read(buffer)
            if (read < 0) return WebUpdateManifest.hex(hash.digest())
            hash.update(buffer, 0, read)
        }
    }

    /** Newest first. */
    private fun directories(): List<File> = root.listFiles().orEmpty()
        .filter { it.isDirectory && it.name.toLongOrNull() != null }.sortedByDescending(::sequenceOf)

    private fun sequenceOf(directory: File): Long = directory.name.toLong()

    companion object {
        const val MAX_TRIALS = 5
        private const val STAGING = "staging"
        private const val MANIFEST = "manifest"
        private const val TRIALS = "trials"
        private const val REJECTED = "rejected"
    }
}
