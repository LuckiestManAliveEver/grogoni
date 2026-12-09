package market.grogoni.app.webbundle

import android.content.Context
import android.util.Base64
import market.grogoni.app.BuildConfig
import org.json.JSONObject
import java.io.File
import java.security.KeyFactory
import java.security.PublicKey
import java.security.spec.X509EncodedKeySpec

/** The web application inside the APK (scripts/bundle-android-web.mjs). */
class AssetPackagedWeb(private val context: Context) : PackagedWeb {
    private val manifest by lazy {
        context.assets.open("web-bundle.json").bufferedReader().use { JSONObject(it.readText()) }
    }
    override val sequence: Long get() = manifest.optLong("sequence", 0)
    // Gradle renames .gz assets, so they are packaged with a .bin suffix.
    private fun packagedName(path: String) = if (path.endsWith(".gz")) "$path.bin" else path
    override fun hash(path: String): String? =
        manifest.getJSONObject("files").optString(packagedName(path)).ifEmpty { null }
    override fun read(path: String): ByteArray? =
        runCatching { context.assets.open("web/${packagedName(path)}").use { it.readBytes() } }.getOrNull()
}

/**
 * The build every open page is served from. All screens share one, so a page never mixes the
 * files of two builds; a newer one is taken up when the app is next opened with no screen left.
 */
object WebBundles {
    private var users = 0
    private var active: WebBundle? = null
    private var restarting = false

    /** Off without a key or URL, as in debug builds: tests run the code packaged with them. */
    val enabled: Boolean get() = BuildConfig.WEB_UPDATE_URL.isNotEmpty() && BuildConfig.WEB_UPDATE_PUBLIC_KEY.isNotEmpty()

    fun store(context: Context, key: PublicKey = publicKeyForUpdates()): WebBundleStore =
        WebBundleStore(root(context), AssetPackagedWeb(context.applicationContext), BuildConfig.VERSION_CODE, key)

    fun root(context: Context): File = File(context.noBackupFilesDir, "web-updates").apply { mkdirs() }

    fun publicKeyForUpdates(): PublicKey = KeyFactory.getInstance("EC")
        .generatePublic(X509EncodedKeySpec(Base64.decode(BuildConfig.WEB_UPDATE_PUBLIC_KEY, Base64.DEFAULT)))

    @Synchronized
    fun acquire(context: Context, open: (Context) -> WebBundle? = { if (enabled) store(it).select() else null }): WebBundle? {
        // Whatever is wrong with a downloaded build, the packaged one opens.
        if (users++ == 0 && !restarting) active = runCatching { open(context) }.getOrNull()
        restarting = false
        return active
    }

    /** [restart]: the screen is coming straight back, as on rotation, which is not a new opening. */
    @Synchronized
    fun release(restart: Boolean = false) {
        users--
        restarting = restart && users == 0
    }
}
