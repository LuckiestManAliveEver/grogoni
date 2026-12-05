package market.grogoni.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenWakePolicyTest {
    @Test
    fun `keeps the screen on only while the page asks and the activity is resumed`() {
        val policy = ScreenWakePolicy()
        assertFalse(policy.keepScreenOn)
        assertFalse(policy.onPageRequest(true))
        assertTrue(policy.onResume())
        assertFalse(policy.onPageRequest(false))
        assertTrue(policy.onPageRequest(true))
    }

    @Test
    fun `clears in the background and restores on resume`() {
        val policy = ScreenWakePolicy().apply { onResume(); onPageRequest(true) }
        assertFalse(policy.onPause())
        assertTrue(policy.pageRequested)
        assertTrue(policy.onResume())
    }

    @Test
    fun `a request arriving after the activity paused never turns the flag on`() {
        val policy = ScreenWakePolicy().apply { onResume(); onPause() }
        assertFalse(policy.onPageRequest(true))
        assertTrue(policy.onResume())
    }

    @Test
    fun `a new page load forgets the previous page's request`() {
        val policy = ScreenWakePolicy().apply { onResume(); onPageRequest(true) }
        assertFalse(policy.onPageReset())
        assertFalse(policy.onPause())
        assertFalse(policy.onResume())
    }
}
