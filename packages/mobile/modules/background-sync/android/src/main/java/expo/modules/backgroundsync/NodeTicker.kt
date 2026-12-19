package expo.modules.backgroundsync

import android.util.Log
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * While the foreground service is alive, invokes the module-registered
 * onTick callback every 15 s. React Native suspends JS timers while the
 * app is backgrounded or the screen is locked, so the JS node drives its
 * pull loop, duties, LAN announces and relay pool flushes off this tick.
 * The callback is a no-op until the Expo module registers it (and after
 * the module is destroyed); without the service nothing ticks.
 */
object NodeTicker {
  private const val TAG = "DemosNodeTicker"
  private const val TICK_MS = 15_000L

  @Volatile var onTick: (() -> Unit)? = null

  private var scheduler: ScheduledExecutorService? = null

  @Synchronized
  fun start() {
    if (scheduler != null) return
    scheduler = Executors.newSingleThreadScheduledExecutor().also { ex ->
      ex.scheduleWithFixedDelay({
        try { onTick?.invoke() } catch (e: Exception) {
          Log.w(TAG, "tick failed", e)
        }
      }, TICK_MS, TICK_MS, TimeUnit.MILLISECONDS)
    }
  }

  @Synchronized
  fun stop() {
    scheduler?.shutdownNow()
    scheduler = null
  }
}
