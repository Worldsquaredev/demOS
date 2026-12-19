// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
package expo.modules.backgroundsync

import android.content.Context
import android.util.Log
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.net.InetSocketAddress
import java.net.Proxy
import java.util.concurrent.TimeUnit

/**
 * ADR 084: every phone runs Tor and publishes its sync server (RelayServer,
 * port 43183) as an onion service, so other demOS devices reach it from any
 * network with no port forwarding and no demOS server.
 *
 * Tor is C tor 0.4.9 from tor-android (Guardian Project, BSD-3). Its
 * libtor.so is a position-independent executable as well as a library; the
 * app runs it as a child process from the native library directory (where
 * Android allows executing app code). Tor's state, including the onion
 * service key that is this device's Tor identity, lives in the app's
 * private storage and survives restarts and updates.
 *
 * Outgoing requests to .onion addresses go through Tor's local SOCKS port
 * (fetch()), which resolves the onion name inside Tor.
 */
object TorNode {
  private const val TAG = "DemosTorNode"
  /** Port the onion service answers on (the address is http://<id>.onion). */
  const val ONION_PORT = 80
  /** Tor's local SOCKS port, loopback only (next to demOS's 43180–43183). */
  const val SOCKS_PORT = 43184

  @Volatile private var process: Process? = null
  /** Whether the running Tor publishes the onion service (ADR 085: "Support the network"). */
  @Volatile private var publishing = true
  @Volatile private var bootstrap = 0
  @Volatile private var lastError: String? = null

  private fun root(context: Context) = File(context.filesDir, "tor")
  private fun hiddenServiceDir(context: Context) = File(root(context), "onion-service")

  private fun privateDir(dir: File) {
    if (!dir.exists()) dir.mkdirs()
    // Tor refuses a group- or world-readable data or onion service directory.
    dir.setReadable(false, false); dir.setReadable(true, true)
    dir.setWritable(false, false); dir.setWritable(true, true)
    dir.setExecutable(false, false); dir.setExecutable(true, true)
  }

  /**
   * Start Tor. `publish` false runs Tor as a client only: this device still
   * syncs with others, but nobody can reach it (Support the network off, or
   * off on mobile data). A change of `publish` restarts Tor.
   */
  @Synchronized
  fun start(context: Context, publish: Boolean = true): Boolean {
    if (process?.isAlive == true && publishing == publish) return true
    if (process?.isAlive == true) stop()
    publishing = publish
    return try {
      val binary = File(context.applicationInfo.nativeLibraryDir, "libtor.so")
      check(binary.exists()) { "Tor is not included in this build" }
      val base = root(context)
      val data = File(base, "data")
      val hs = hiddenServiceDir(context)
      privateDir(base); privateDir(data); privateDir(hs)
      val torrc = File(base, "torrc")
      torrc.writeText(
        listOf(
          "DataDirectory ${data.absolutePath}",
          "SocksPort 127.0.0.1:$SOCKS_PORT",
          "ControlPort 0",
          "AvoidDiskWrites 1",
          "Log notice stdout",
        ).plus(
          if (publish) listOf(
            "HiddenServiceDir ${hs.absolutePath}",
            "HiddenServicePort $ONION_PORT 127.0.0.1:${RelayServer.PORT}",
          ) else emptyList(),
        ).joinToString("\n", postfix = "\n"),
      )
      bootstrap = 0
      lastError = null
      val p = ProcessBuilder(binary.absolutePath, "-f", torrc.absolutePath, "--ignore-missing-torrc")
        .directory(base)
        .redirectErrorStream(true)
        .start()
      process = p
      // Read Tor's log for bootstrap progress and errors (never logged in full).
      Thread {
        runCatching {
          p.inputStream.bufferedReader().forEachLine { line ->
            Regex("Bootstrapped (\\d+)%").find(line)?.let { bootstrap = it.groupValues[1].toInt() }
            if (line.contains("[err]") || line.contains("[warn]")) lastError = line.substringAfter("] ").take(200)
          }
        }
        if (process === p) { process = null; bootstrap = 0 }
      }.apply { isDaemon = true; name = "demos-tor-log" }.start()
      true
    } catch (e: Exception) {
      lastError = e.message ?: e.toString()
      Log.w(TAG, "Tor start failed", e)
      false
    }
  }

  @Synchronized
  fun stop() {
    process?.destroy()
    process = null
    bootstrap = 0
  }

  /** The device's onion origin once Tor has created it, else null. */
  fun onionOrigin(context: Context): String? {
    val host = runCatching { File(hiddenServiceDir(context), "hostname").readText().trim() }.getOrNull()
    return if (host != null && host.endsWith(".onion")) "http://$host" else null
  }

  fun status(context: Context): Map<String, Any?> = mapOf(
    "running" to (process?.isAlive == true),
    "bootstrap" to bootstrap,
    "socksPort" to if (process?.isAlive == true) SOCKS_PORT else -1,
    "onion" to if (publishing) onionOrigin(context) else null,
    "publishing" to publishing,
    "error" to lastError,
  )

  private val baseClient by lazy {
    OkHttpClient.Builder()
      .retryOnConnectionFailure(false)
      .proxy(Proxy(Proxy.Type.SOCKS, InetSocketAddress.createUnresolved("127.0.0.1", SOCKS_PORT)))
      .build()
  }

  /**
   * One HTTP request through Tor. Returns status, body and response headers
   * (lower-cased). Throws when Tor is not running or not bootstrapped.
   */
  fun fetch(url: String, method: String, headers: Map<String, String>, body: String?, timeoutMs: Long): Map<String, Any?> {
    check(process?.isAlive == true) { "Tor is not running" }
    check(bootstrap >= 100) { "Tor is still connecting ($bootstrap%)" }
    val client = baseClient.newBuilder()
      .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
      .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
      .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
      .build()
    val builder = Request.Builder().url(url)
    for ((k, v) in headers) builder.header(k, v)
    val contentType = headers.entries.firstOrNull { it.key.equals("content-type", true) }?.value
    val requestBody = if (method == "GET" || method == "HEAD") null
      else (body ?: "").toRequestBody(contentType?.toMediaTypeOrNull())
    builder.method(method, requestBody)
    client.newCall(builder.build()).execute().use { res ->
      val out = HashMap<String, String>()
      for (name in res.headers.names()) out[name.lowercase()] = res.headers[name] ?: ""
      return mapOf("status" to res.code, "body" to (res.body?.string() ?: ""), "headers" to out)
    }
  }
}
