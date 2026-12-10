package market.grogoni.app.webbundle

import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class WebBundleStoreTest {
    @get:Rule val temporary = TemporaryFolder()

    private val keys = newKeys()
    private var packagedSequence = 100L
    private var packagedFiles = mapOf("index.html" to "packaged", "heavy.wasm" to "heavy")
    private val packaged = object : PackagedWeb {
        override val sequence get() = packagedSequence
        override fun hash(path: String) = packagedFiles[path]?.let { WebUpdateManifest.sha256(it.toByteArray()) }
        override fun read(path: String) = packagedFiles[path]?.toByteArray()
    }
    private val root by lazy { temporary.newFolder("root") }
    private val store get() = WebBundleStore(root, packaged, 6, keys.public)

    private fun newKeys() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

    private fun zip(files: Map<String, String>) = ByteArrayOutputStream().also { bytes ->
        ZipOutputStream(bytes).use { out -> files.forEach { (path, text) -> out.putNextEntry(ZipEntry(path)); out.write(text.toByteArray()) } }
    }.toByteArray()

    private class Build(val envelope: ByteArray, val zip: ByteArray)

    private fun build(
        sequence: Long,
        files: Map<String, String> = mapOf("index.html" to "web $sequence", "heavy.wasm" to "heavy"),
        zipped: Map<String, String> = files,
        host: Int = 6,
        signer: java.security.PrivateKey = keys.private,
        url: String = "https://example.test/app.zip",
    ): Build {
        val zip = zip(zipped)
        val list = JSONObject()
        files.forEach { (path, text) ->
            list.put(path, JSONObject().put("sha256", WebUpdateManifest.sha256(text.toByteArray())).put("bytes", text.length))
        }
        val part = JSONObject().put("url", url).put("sha256", WebUpdateManifest.sha256(zip)).put("bytes", zip.size).put("files", list)
        val payload = JSONObject().put("schemaVersion", 1).put("sequence", sequence).put("buildId", "b")
            .put("minHostVersionCode", host).put("parts", JSONArray().put(part)).toString().toByteArray()
        val signature = Signature.getInstance("SHA256withECDSA").run { initSign(signer); update(payload); sign() }
        return Build(WebUpdateManifest.hex(signature).toByteArray() + '\n'.code.toByte() + payload, zip)
    }

    private fun install(build: Build) =
        store.install(WebUpdateManifest.verify(build.envelope, keys.public)) { _, file -> file.writeBytes(build.zip) }

    private fun WebBundle?.page() = this?.read("index.html")?.let { String(it) }

    private fun builds() = root.list()!!.filterNot { it.startsWith("highest") }.toSet()

    private fun refused(block: () -> Unit) {
        assertThrows(WebUpdateException::class.java) { block() }
    }

    @Test fun `a signed newer build opens, sharing unchanged files with the app`() {
        assertNull(store.select())
        install(build(200))
        val bundle = store.select()
        assertEquals("web 200", bundle.page())
        assertEquals("heavy", String(bundle!!.read("heavy.wasm")!!))
        assertFalse(File(root, "200/files/heavy.wasm").exists())
        assertNull(bundle.read("manifest"))
        assertNull(bundle.read("../manifest"))
    }

    @Test fun `nothing is downloaded when the phone has every file`() {
        val build = build(200, packagedFiles)
        store.install(WebUpdateManifest.verify(build.envelope, keys.public)) { _, _ -> fail("downloaded") }
        assertEquals("packaged", store.select().page())
    }

    @Test fun `files are reused from the previous build`() {
        val files = mapOf("index.html" to "one", "new.wasm" to "same")
        install(build(200, files))
        val next = build(201, mapOf("new.wasm" to "same", "index.html" to "one"))
        store.install(WebUpdateManifest.verify(next.envelope, keys.public)) { _, _ -> fail("downloaded") }
        assertEquals("one", store.select().page())
    }

    @Test fun `another key, altered bytes and unsigned lists are refused`() {
        refused { install(build(200, signer = newKeys().private)) }
        val good = build(200).envelope
        for (index in listOf(0, good.size / 2, good.size - 2)) {
            refused { WebUpdateManifest.verify(good.copyOf().also { it[index] = (it[index] + 1).toByte() }, keys.public) }
        }
        refused { WebUpdateManifest.verify(good.copyOfRange(good.indexOf(10), good.size), keys.public) }
        refused { WebUpdateManifest.verify(ByteArray(0), keys.public) }
        refused { WebUpdateManifest.verify(ByteArray(WebUpdateManifest.MAX_MANIFEST_BYTES + 1), keys.public) }
        assertNull(store.select())
    }

    @Test fun `unsafe paths and plain HTTP are refused even when signed`() {
        for (path in listOf("../x", "a/../x", "/x", "a//x", ".x", "a/.x", "a\\x", "")) {
            refused { install(build(200, mapOf("index.html" to "x", path to "x"))) }
        }
        refused { install(build(200, url = "http://example.test/app.zip")) }
        refused { install(build(200, mapOf("other.html" to "x"))) }
    }

    @Test fun `a build older than the app, older than the last or needing a newer app is refused`() {
        install(build(100))
        install(build(200, host = 7))
        assertNull(store.select())
        install(build(200))
        install(build(199))
        assertEquals(200L, store.select()!!.sequence)
    }

    @Test fun `a wrong, incomplete or interrupted download changes nothing`() {
        install(build(200))
        val files = mapOf("index.html" to "new", "a.js" to "code")
        refused { install(build(201, files, files + ("a.js" to "evil"))) }
        val oversized = assertThrows(WebUpdateException::class.java) {
            install(build(201, files, files + ("a.js" to "longer than signed")))
        }
        assertTrue(oversized.message!!.contains("oversized"))
        refused { install(build(201, files, files - "a.js")) }
        val good = build(201, files)
        refused { store.install(WebUpdateManifest.verify(good.envelope, keys.public)) { _, file -> file.writeBytes(good.zip.copyOf(20)) } }
        assertThrows(java.io.IOException::class.java) {
            store.install(WebUpdateManifest.verify(good.envelope, keys.public)) { _, _ -> throw java.io.IOException("offline") }
        }
        assertEquals("web 200", store.select().page())
        assertEquals(setOf("200"), builds())
        install(good)
        assertEquals("new", store.select().page())
    }

    @Test fun `an interrupted download continues, and a spoiled one starts over`() {
        val good = build(200)
        val manifest = WebUpdateManifest.verify(good.envelope, keys.public)
        fun attempt(bytes: ByteArray) = assertThrows(java.io.IOException::class.java) {
            store.install(manifest) { _, file -> file.appendBytes(bytes); throw java.io.IOException("cut off") }
        }
        assertFalse(store.resuming(manifest))
        attempt(good.zip.copyOf(20))
        assertTrue(store.resuming(manifest))
        store.install(manifest) { _, file ->
            assertEquals(20L, file.length())
            file.appendBytes(good.zip.copyOfRange(20, good.zip.size))
        }
        assertEquals("web 200", store.select().page())
        assertFalse(store.resuming(manifest))

        val next = build(201)
        val nextManifest = WebUpdateManifest.verify(next.envelope, keys.public)
        refused { store.install(nextManifest) { _, file -> file.writeBytes(ByteArray(next.zip.size)) } }
        assertFalse(store.resuming(nextManifest))
        assertNull(root.list()!!.find { it.endsWith(".part") })
    }

    @Test fun `files outside the signed list are not written`() {
        val files = mapOf("index.html" to "new")
        install(build(200, files, files + ("../../escaped" to "x") + ("extra.js" to "x")))
        assertFalse(File(root, "200/files/extra.js").exists())
        assertFalse(File(root, "escaped").exists())
        assertEquals("new", store.select().page())
    }

    @Test fun `a build that never starts gives way to the last good one, and is not downloaded again`() {
        install(build(200))
        store.select()!!.confirm()
        install(build(201))
        repeat(WebBundleStore.MAX_TRIALS) { assertEquals(201L, store.select()!!.sequence) }
        assertEquals(200L, store.select()!!.sequence)
        assertFalse(store.wants(WebUpdateManifest.verify(build(201).envelope, keys.public)))
        install(build(202))
        assertEquals(202L, store.select()!!.sequence)
    }

    @Test fun `with no good build the packaged one opens`() {
        install(build(200))
        repeat(WebBundleStore.MAX_TRIALS) { store.select() }
        assertNull(store.select())
    }

    @Test fun `a confirmed build is kept and older ones are removed`() {
        for (sequence in 200L..204L) { install(build(sequence)); store.select()!!.confirm() }
        repeat(20) { assertEquals(204L, store.select()!!.sequence) }
        assertEquals(setOf("203", "204"), builds())
    }

    @Test fun `updating the app past a build removes it`() {
        install(build(200))
        packagedSequence = 300
        assertNull(store.select())
        assertEquals(emptySet<String>(), builds())
    }

    @Test fun `a build that shared files with a replaced app is downloaded again`() {
        install(build(200))
        packagedFiles = packagedFiles + ("heavy.wasm" to "changed")
        assertNull(store.select())
        install(build(200))
        assertEquals("heavy", String(store.select()!!.read("heavy.wasm")!!))
    }

    @Test fun `deleting the newest build does not let an older one back in`() {
        install(build(200))
        packagedFiles = packagedFiles + ("heavy.wasm" to "changed")
        assertNull(store.select())
        install(build(150))
        assertNull(store.select())
        install(build(200))
        assertEquals(200L, store.select()!!.sequence)
    }

    @Test fun `a new key is not outranked by what the old one signed`() {
        install(build(9_000_000_000))
        repeat(WebBundleStore.MAX_TRIALS + 1) { store.select() }
        val replacement = newKeys()
        val updated = WebBundleStore(root, packaged, 7, replacement.public)
        assertNull(updated.select())
        val next = build(300, signer = replacement.private)
        updated.install(WebUpdateManifest.verify(next.envelope, replacement.public)) { _, file -> file.writeBytes(next.zip) }
        assertEquals(300L, updated.select()!!.sequence)
    }

    @Test fun `only files the app lacks need storage`() {
        val build = build(200)
        val manifest = WebUpdateManifest.verify(build.envelope, keys.public)
        assertEquals(build.zip.size + "web 200".length.toLong(), store.bytesNeeded(manifest))
        assertEquals(0L, store.bytesNeeded(WebUpdateManifest.verify(build(201, packagedFiles).envelope, keys.public)))
    }

    @Test fun `screens share one build until all close, and rotation is not a new opening`() {
        install(build(200))
        val context = android.content.ContextWrapper(null)
        val open = { _: android.content.Context -> store.select() }
        val first = WebBundles.acquire(context, open)
        install(build(201))
        assertSame(first, WebBundles.acquire(context, open))
        WebBundles.release()
        WebBundles.release(restart = true)
        assertSame(first, WebBundles.acquire(context, open))
        WebBundles.release()
        assertEquals(201L, WebBundles.acquire(context, open)!!.sequence)
        WebBundles.release()
        // A failure to open falls back to the packaged copy.
        assertNull(WebBundles.acquire(context) { throw IllegalStateException() })
        WebBundles.release()
    }

    @Test fun `downloads are bounded, and daily on mobile data`() {
        fun copy(limit: Long) = ByteArrayOutputStream().also { copyAtMost(ByteArray(100).inputStream(), it, limit) }.size()
        assertEquals(100, copy(100))
        refused { copy(99) }
        refused { copyAtMost(ByteArray(1).inputStream(), ByteArrayOutputStream(), 9) { true } }
        val hour = 3_600_000L
        assertTrue(mayDownload(false, hour))
        assertFalse(mayDownload(true, hour))
        assertTrue(mayDownload(true, 25 * hour))
        // The clock went back.
        assertTrue(mayDownload(true, -hour))
    }

    @Test fun `a build altered on the phone is not opened`() {
        install(build(200))
        File(root, "200/manifest").appendText(" ")
        assertNull(store.select())
        install(build(200))
        File(root, "200/files/index.html").delete()
        assertNull(store.select())
    }

    /** Signed by scripts/android-web-update.mjs: tests/android-web-update.test.ts keeps it current. */
    @Test fun `the app reads what the publishing script signs`() {
        fun fixture(name: String) = javaClass.getResourceAsStream("/web-update/$name")!!.readBytes()
        val key = KeyFactory.getInstance("EC").generatePublic(
            X509EncodedKeySpec(java.util.Base64.getDecoder().decode(String(fixture("public-key.txt")).trim()))
        )
        val manifest = WebUpdateManifest.verify(fixture("web-update"), key)
        assertEquals(setOf("index.html", "assets/app.js", "tesseract/core.wasm.gz"), manifest.files.keys)
        assertEquals(6, manifest.minHostVersionCode)
    }
}
