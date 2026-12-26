package expo.modules.backgroundsync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream

class BackgroundSyncModule : Module() {
  private fun shareKitFile(context: Context, file: File, mimeType: String, title: String) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.demoskit.provider", file)
    val send = Intent(Intent.ACTION_SEND).apply {
      type = mimeType
      putExtra(Intent.EXTRA_STREAM, uri)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val chooser = Intent.createChooser(send, title)
    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(chooser)
  }

  companion object {
    /** ms epoch when the activity last entered background; null if never
     *  (or JS-only relock on a build without the hook). Kept until the
     *  next backgrounding — JS decides, it must not race the event. */
    @Volatile private var lastBackgroundedAt: Long? = null

    /** Whether the activity is foregrounded; null until the first
     *  lifecycle event. Authoritative for JS: AppState can still report
     *  'active' in the service-tick context (the R9 finding). */
    @Volatile private var foreground: Boolean? = null
  }

  override fun definition() = ModuleDefinition {
    Name("DemosBackgroundSync")
    Events("onRelayRequest", "onLanDatagram", "onNodeTick")

    OnCreate {
      NodeTicker.onTick = {
        runCatching {
          sendEvent("onNodeTick", mapOf("ts" to System.currentTimeMillis()))
        }
      }
    }
    OnDestroy { NodeTicker.onTick = null }

    // Re-lock clock: recorded natively at the moment the activity goes
    // to background — JS AppState events may only arrive on resume,
    // which would stamp the wrong time.
    OnActivityEntersForeground { foreground = true }
    OnActivityEntersBackground {
      foreground = false
      lastBackgroundedAt = System.currentTimeMillis()
    }
    AsyncFunction("lastBackgroundedAt") { lastBackgroundedAt }
    Function("isForeground") { foreground }

    AsyncFunction("checkPairedPresence") { host: String, message: String ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      LanSocket.checkPairedPresence(context, host, message)
    }

    // Synchronous so the JS network gate can decide before every
    // request without an await. Cellular active with neither Wi-Fi nor
    // Ethernet transport counts as "on mobile data"; any failure or no
    // network counts as not.
    Function("isOnCellular") {
      try {
        val context = appContext.reactContext ?: return@Function false
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
          ?: return@Function false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return@Function false
        caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) &&
          !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) &&
          !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)
      } catch (_: Exception) { false }
    }

    Function("peerSyncNetwork") {
      try {
        val context = appContext.reactContext ?: return@Function "unknown"
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
          ?: return@Function "unknown"
        val network = cm.activeNetwork ?: return@Function "offline"
        val caps = cm.getNetworkCapabilities(network) ?: return@Function "unknown"
        when {
          caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) -> "lan"
          caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
          else -> "unknown"
        }
      } catch (_: Exception) { "unknown" }
    }

    AsyncFunction("openAppSettings") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val intent = Intent(
        android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:" + context.packageName)
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    // Opens Android's own switch for the background-sync notice, so the
    // person can hide it in one step; syncing continues either way.
    AsyncFunction("openSyncNoticeSettings") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val intent = if (Build.VERSION.SDK_INT >= 26) {
        DemosNodeService.ensureSyncChannel(context)
        Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
          .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, DemosNodeService.SYNC_CHANNEL)
      } else {
        Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName))
      }
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("isEnabled") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      context.getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("enabled", true)
    }
    AsyncFunction("setEnabled") { enabled: Boolean ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val intent = Intent(context, DemosNodeService::class.java)
      val prefs = context.getSharedPreferences("demos-background", Context.MODE_PRIVATE)
      val previous = prefs.getBoolean("enabled", true)
      // Persist before starting: onStartCommand must not observe the old disabled flag.
      check(prefs.edit().putBoolean("enabled", enabled).commit()) { "Could not save background preference" }
      // Called only from the visible app, never a boot receiver (Android 15 restrictions).
      try {
        if (enabled) {
          if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
          else context.startService(intent)
        } else context.stopService(intent)
      } catch (error: Exception) {
        prefs.edit().putBoolean("enabled", previous).commit()
        throw error
      }
      // startForegroundService returns a ComponentName, which Expo cannot send to JS.
      Unit
    }

    // --- M7b share kit (ADR 027): LAN serving of the staged assets/kit ---
    AsyncFunction("isKitServeEnabled") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      context.getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("kitServe", true)
    }
    AsyncFunction("setKitServeEnabled") { enabled: Boolean ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val prefs = context.getSharedPreferences("demos-background", Context.MODE_PRIVATE)
      check(prefs.edit().putBoolean("kitServe", enabled).commit()) { "Could not save kit preference" }
      if (enabled) KitServer.start(context) else KitServer.stop()
    }
    // Starts the server if the preference is on; safe to call repeatedly.
    AsyncFunction("syncKitServing") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val enabled = context.getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("kitServe", true)
      if (enabled) KitServer.start(context) else KitServer.stop()
    }
    AsyncFunction("kitServeStatus") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val enabled = context.getSharedPreferences("demos-background", Context.MODE_PRIVATE).getBoolean("kitServe", true)
      mapOf(
        "enabled" to enabled,
        "running" to KitServer.running(),
        "port" to KitServer.PORT,
        "files" to KitServer.files(context),
      )
    }

    // Share this installed APK straight to a nearby phone (ACTION_SEND).
    AsyncFunction("shareApk") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val source = File(context.applicationInfo.sourceDir)
      check(source.isFile) { "Installed app package not found" }
      val outDir = File(context.cacheDir, "kit-share")
      outDir.mkdirs()
      val copy = File(outDir, "demOS-${context.packageManager.getPackageInfo(context.packageName, 0).versionName}.apk")
      FileInputStream(source).use { input -> FileOutputStream(copy).use { input.copyTo(it) } }
      shareKitFile(context, copy, "application/vnd.android.package-archive", "Send demOS to a nearby phone")
    }

    AsyncFunction("shareHelper") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val name = KitServer.HELPER_FILE
      check(name in KitServer.files(context)) { "This build does not include a helper bundle." }
      val outDir = File(context.cacheDir, "kit-share")
      outDir.mkdirs()
      val copy = File(outDir, name)
      context.assets.open("kit/$name").use { input -> FileOutputStream(copy).use { input.copyTo(it) } }
      shareKitFile(context, copy, "application/gzip", "Share the Linux / Raspberry Pi helper")
    }

    // --- ADR 039 phone relay hop (port 43183) -----------------------
    // JS handles each forwarded HTTP request; respondRelay completes it.
    AsyncFunction("startRelay") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      RelayServer.onRequest = { event -> runCatching { sendEvent("onRelayRequest", event) } }
      RelayServer.start(context)
    }
    AsyncFunction("stopRelay") {
      RelayServer.onRequest = null
      RelayServer.stop()
    }
    AsyncFunction("relayRunning") { RelayServer.running() }

    // --- ADR 084 Tor: onion service for the sync server, fetch over Tor ---
    AsyncFunction("torStart") { publish: Boolean? ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      TorNode.start(context, publish ?: true)
    }
    AsyncFunction("torStop") { TorNode.stop() }
    AsyncFunction("torStatus") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      TorNode.status(context)
    }
    AsyncFunction("torFetch") { url: String, method: String, headers: Map<String, String>, body: String?, timeoutMs: Double ->
      TorNode.fetch(url, method, headers, body, timeoutMs.toLong())
    }
    AsyncFunction("respondRelay") { id: String, status: Int, bodyJson: String, headersJson: String? ->
      RelayServer.respond(id, status, bodyJson, headersJson)
    }

    // --- ADR 012 LAN discovery socket (UDP 43181) --------------------
    AsyncFunction("startLan") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      LanSocket.onDatagram = { event -> runCatching { sendEvent("onLanDatagram", event) } }
      LanSocket.start(context)
    }
    AsyncFunction("stopLan") {
      LanSocket.onDatagram = null
      LanSocket.stop()
    }
    AsyncFunction("lanRunning") { LanSocket.running() }
    AsyncFunction("sendLanBroadcast") { text: String ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      LanSocket.send(context, text)
    }
    AsyncFunction("sendLanUnicast") { host: String, text: String ->
      LanSocket.sendTo(host, text)
    }

    // M7c: hand a verified downloaded APK to the system installer. The
    // package-installer dialog is the user's second confirmation (ADR 028);
    // a same-signature upgrade keeps app data, a mismatched signature fails
    // honestly in the OS.
    AsyncFunction("installApk") { path: String ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      val source = File(Uri.parse(path).path ?: path)
      check(source.isFile) { "Verified update package not found" }
      val outDir = File(context.cacheDir, "kit-share")
      outDir.mkdirs()
      val copy = File(outDir, "demos-update.apk")
      FileInputStream(source).use { input -> FileOutputStream(copy).use { input.copyTo(it) } }
      val uri: Uri = FileProvider.getUriForFile(context, "${context.packageName}.demoskit.provider", copy)
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(view)
    }

    // M7d: "ready to install" notification for a staged update — one per
    // version, tapping it opens the app. Without POST_NOTIFICATIONS (API
    // 33+) it returns false so JS does not mark the version as notified.
    AsyncFunction("showUpdateNotification") { version: String ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      if (Build.VERSION.SDK_INT >= 33 &&
        context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return@AsyncFunction false
      }
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(NotificationChannel("demos-updates", "demOS updates", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "demos-updates") else Notification.Builder(context)
      builder.setContentTitle("demOS $version is ready to install")
        .setContentText("Tap to open demOS and install it.")
        .setSmallIcon(context.applicationInfo.icon)
        .setAutoCancel(true)
      if (launch != null) builder.setContentIntent(
        PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
      )
      manager.notify(43181, builder.build())
      true
    }
    AsyncFunction("cancelUpdateNotification") {
      val context = appContext.reactContext ?: error("demOS context unavailable")
      context.getSystemService(NotificationManager::class.java).cancel(43181)
    }
    // 5b/F decision reminders — the JS duty loop posts one notification
    // per member per vote on the decisions channel.
    AsyncFunction("showNotification") { title: String, body: String, id: Int ->
      val context = appContext.reactContext ?: error("demOS context unavailable")
      if (Build.VERSION.SDK_INT >= 33 &&
        context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return@AsyncFunction false
      }
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(NotificationChannel("demos-decisions", "Decisions and votes", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, "demos-decisions") else Notification.Builder(context)
      builder.setContentTitle(title)
        .setContentText(body)
        .setSmallIcon(context.applicationInfo.icon)
        .setAutoCancel(true)
      if (launch != null) builder.setContentIntent(
        PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
      )
      manager.notify(id, builder.build())
      true
    }
  }
}
