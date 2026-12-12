package market.grogoni.app.webbundle

import android.content.Context
import android.net.ConnectivityManager
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import market.grogoni.app.BuildConfig
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import market.grogoni.app.webbundle.WebUpdateManifest.Companion.MAX_MANIFEST_BYTES

internal fun mayDownload(metered: Boolean, sinceLastMillis: Long): Boolean =
    !metered || sinceLastMillis !in 0 until TimeUnit.DAYS.toMillis(1)

/** A server that sends more than was announced cannot fill the phone. */
internal fun copyAtMost(input: InputStream, output: java.io.OutputStream, limit: Long, stopped: () -> Boolean = { false }) {
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
        if (stopped()) throw WebUpdateException("The update was stopped.")
        val read = input.read(buffer)
        if (read < 0) return
        total += read
        if (total > limit) throw WebUpdateException("The download is larger than announced.")
        output.write(buffer, 0, read)
    }
}

/** Fetches the newest signed web build in the background. It is used the next time the app opens. */
class WebUpdateWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result {
        if (!WebBundles.enabled) return Result.success()
        return runCatching { update() }.fold(
            onSuccess = { Result.success() },
            onFailure = { error ->
                android.util.Log.w("GrogoniWebUpdate", "Web update failed: ${error.message}")
                // The next opening or the periodic run tries again; a bad build is not retried in a loop.
                Result.failure()
            }
        )
    }

    private fun update() {
        val store = WebBundles.store(applicationContext)
        val key = WebBundles.publicKeyForUpdates()
        val manifest = WebUpdateManifest.verify(
            fetch(BuildConfig.WEB_UPDATE_URL) { input, _ -> readAtMost(input, MAX_MANIFEST_BYTES) }, key
        )
        if (!store.wants(manifest)) return
        val preferences = applicationContext.getSharedPreferences("web-updates", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        // On mobile data, at most one build a day: several can be published in one.
        val sinceLast = now - preferences.getLong("downloadedAt", 0)
        if (!store.resuming(manifest) && !mayDownload(metered(), sinceLast)) return
        if (WebBundles.root(applicationContext).usableSpace < store.bytesNeeded(manifest) + SPARE_BYTES) throw WebUpdateException("Not enough storage.")
        store.install(manifest) { part, target ->
            preferences.edit().putLong("downloadedAt", now).apply()
            if (target.length() < part.bytes) download(part, target)
        }
    }

    private fun metered(): Boolean =
        (applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered

    private fun <T> fetch(url: String, from: Long = 0, read: (InputStream, resumed: Boolean) -> T): T {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.useCaches = false
            if (from > 0) connection.setRequestProperty("Range", "bytes=$from-")
            val code = connection.responseCode
            if (code != 200 && code != 206) throw WebUpdateException("HTTP $code")
            return connection.inputStream.use { read(it, from > 0 && code == 206) }
        } finally {
            connection.disconnect()
        }
    }

    private fun readAtMost(input: InputStream, limit: Int): ByteArray {
        val output = java.io.ByteArrayOutputStream()
        copyAtMost(input, output, limit.toLong()) { isStopped }
        return output.toByteArray()
    }

    private fun download(part: WebPart, target: File) {
        val have = target.length()
        fetch(part.url, have) { input, resumed ->
            FileOutputStream(target, resumed).use { output ->
                copyAtMost(input, output, if (resumed) part.bytes - have else part.bytes) { isStopped }
            }
        }
    }

    companion object {
        private const val SPARE_BYTES = 20L * 1024 * 1024

        fun schedule(context: Context) {
            if (!WebBundles.enabled) return
            val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            WorkManager.getInstance(context).run {
                enqueueUniqueWork(
                    "web-update", ExistingWorkPolicy.KEEP,
                    OneTimeWorkRequestBuilder<WebUpdateWorker>().setConstraints(online).build()
                )
                enqueueUniquePeriodicWork(
                    "web-update-periodic", ExistingPeriodicWorkPolicy.KEEP,
                    PeriodicWorkRequestBuilder<WebUpdateWorker>(12, TimeUnit.HOURS).setConstraints(online).build()
                )
            }
        }
    }
}
