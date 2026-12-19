package expo.modules.backgroundsync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/** Protects the existing in-process JS node; does not bootstrap a headless JS runtime. */
class DemosNodeService : Service() {
  companion object {
    const val SYNC_CHANNEL = "demos-sync-quiet"

    /** The background-sync channel at the lowest priority: no sound, no
     *  status-bar icon, in the shade's Silent section. Creating it again
     *  never overrides a choice the person made in Android's settings. */
    fun ensureSyncChannel(context: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.deleteNotificationChannel("demos-sync")
      manager.createNotificationChannel(NotificationChannel(SYNC_CHANNEL, "demOS background sync", NotificationManager.IMPORTANCE_MIN))
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // A null intent is a system restart after process death: no JS node
    // exists to protect, and Android 12+ forbids starting a foreground
    // service from the background — stop instead of crashing.
    if (intent == null || !getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("enabled", true)) {
      stopSelf()
      return START_NOT_STICKY
    }
    // Android requires a foreground service to show a notification, and
    // Android 15 shows it even on a channel created as hidden (checked on
    // the lab emulator, 2026-12-17). The owner wants it out of the way: it
    // is as quiet as Android allows, the person can swipe it away (Android
    // 14+), and switching the channel off in Android's settings hides it
    // for good while syncing continues. Settings → Background sync opens
    // that switch directly. The old channel from 0.1.6 and earlier, which
    // was louder and could not be dismissed, is removed.
    ensureSyncChannel(this)
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, SYNC_CHANNEL) else Notification.Builder(this)
    builder.setContentTitle("demOS is syncing in the background")
      .setContentText("Syncing continues without it. To hide it, long-press and turn it off.")
      .setSmallIcon(applicationInfo.icon)
    if (Build.VERSION.SDK_INT < 26) builder.setPriority(Notification.PRIORITY_MIN)
    if (launch != null) builder.setContentIntent(PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(43180, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else startForeground(43180, builder.build())
    } catch (e: RuntimeException) {
      // ForegroundServiceStartNotAllowedException (API 31+), or the
      // dataSync allowance is used up: give up quietly; the app restarts
      // the service the next time it is opened.
      stopSelf()
      return START_NOT_STICKY
    }
    // M7b: serve the staged share kit on the LAN while the process lives.
    if (getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("kitServe", true)) {
      KitServer.start(this)
    }
    // JS timers are suspended while backgrounded/locked — the JS node
    // drives its periodic work off this 15 s tick instead.
    NodeTicker.start()
    // Not sticky: a restarted service without the app process can't
    // restore the JS node, and restarting from the background crashes.
    return START_NOT_STICKY
  }

  // Android 15 gives dataSync services a shared six-hour allowance per 24 hours.
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopForeground(STOP_FOREGROUND_REMOVE)
    KitServer.stop()
    NodeTicker.stop()
    stopSelf()
  }

  override fun onDestroy() {
    KitServer.stop()
    NodeTicker.stop()
    super.onDestroy()
  }
}
