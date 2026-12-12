package market.grogoni.app.webbundle

import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import market.grogoni.app.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** The real app, with a signed build that is the packaged one plus a marker in index.html. */
@RunWith(AndroidJUnit4::class)
class WebBundleInstrumentedTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val keys = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()

    @Before @After fun clean() { WebBundles.root(context).deleteRecursively() }

    @Test fun theAppServesASignedBuildAndThePageConfirmsIt() {
        val packaged = AssetPackagedWeb(context)
        val index = String(packaged.read("index.html")!!).replace("<body", "<body data-live-update=\"yes\"").toByteArray()
        val zip = ByteArrayOutputStream().also { bytes ->
            ZipOutputStream(bytes).use { it.putNextEntry(ZipEntry("index.html")); it.write(index) }
        }.toByteArray()

        val bundled = JSONObject(context.assets.open("web-bundle.json").bufferedReader().use { it.readText() }).getJSONObject("files")
        val files = JSONObject()
        for (name in bundled.keys()) {
            val path = name.removeSuffix(".bin").takeIf { it.endsWith(".gz") } ?: name
            files.put(path, JSONObject().put("sha256", bundled.getString(name)).put("bytes", 0))
        }
        files.put("index.html", JSONObject().put("sha256", WebUpdateManifest.sha256(index)).put("bytes", index.size))
        val part = JSONObject().put("url", "https://example.test/app.zip").put("sha256", WebUpdateManifest.sha256(zip))
            .put("bytes", zip.size).put("files", files)
        val sequence = packaged.sequence + 1
        val payload = JSONObject().put("schemaVersion", 1).put("sequence", sequence).put("buildId", "test")
            .put("minHostVersionCode", 1).put("parts", JSONArray().put(part)).toString().toByteArray()
        val signature = Signature.getInstance("SHA256withECDSA").run { initSign(keys.private); update(payload); sign() }
        val envelope = WebUpdateManifest.hex(signature).toByteArray() + '\n'.code.toByte() + payload

        val store = WebBundles.store(context, keys.public)
        var downloads = 0
        store.install(WebUpdateManifest.verify(envelope, keys.public)) { _, file -> downloads++; file.writeBytes(zip) }
        assertEquals(1, downloads)

        // Debug builds have live updates off, so open the bundle first; the activity shares it.
        assertEquals(sequence, WebBundles.acquire(context) { store.select() }!!.sequence)
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                val confirmed = File(WebBundles.root(context), "$sequence/confirmed")
                val deadline = SystemClock.elapsedRealtime() + 90_000
                while (!confirmed.exists() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(250)
                assertTrue("The page did not report that it started", confirmed.exists())

                var marker = ""
                val answered = CountDownLatch(1)
                scenario.onActivity { activity ->
                    activity.webView.evaluateJavascript("document.body.dataset.liveUpdate") { marker = it; answered.countDown() }
                }
                assertTrue(answered.await(10, TimeUnit.SECONDS))
                assertEquals("\"yes\"", marker)
            }
        } finally {
            WebBundles.release()
        }
    }
}
