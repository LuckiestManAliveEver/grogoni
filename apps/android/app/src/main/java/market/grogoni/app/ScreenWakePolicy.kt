package market.grogoni.app

/**
 * Decides FLAG_KEEP_SCREEN_ON for the foreground activity (docs/frontend/screen-wake-lock.md).
 *
 * The shared web build asks for the screen to stay on through the pinned-origin channel
 * ("setKeepScreenOn"); its WakeLockManager already applies the user's setting, the signed-in
 * check and page visibility. The host adds the one rule it alone can enforce: the flag is set
 * only while this activity is resumed, so it is cleared the moment Grogoni goes to the background
 * and restored when it comes back.
 *
 * Deliberately not involved: PowerManager wake locks (the window flag needs none, so background
 * CPU is never held awake), the system screen-timeout setting (never written), and the keyguard
 * (the flag does not stop the power button locking the phone). The SMS gateway and WhatsApp
 * sidecar run in their own receivers, WorkManager jobs and foreground service and never read
 * this state.
 *
 * Pure Kotlin so it is unit tested without a device.
 */
class ScreenWakePolicy {
    /** What the page last asked for. Forgotten on every page load. */
    var pageRequested = false
        private set
    var resumed = false
        private set

    val keepScreenOn: Boolean get() = pageRequested && resumed

    fun onPageRequest(keepOn: Boolean): Boolean { pageRequested = keepOn; return keepScreenOn }

    /** A new page (navigation, reload, a new intent) starts without a request. */
    fun onPageReset(): Boolean { pageRequested = false; return keepScreenOn }

    fun onResume(): Boolean { resumed = true; return keepScreenOn }

    fun onPause(): Boolean { resumed = false; return keepScreenOn }
}
