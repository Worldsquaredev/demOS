package expo.modules.backgroundsync

import android.content.Context
import android.util.Log
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Tiny LAN HTTP server (M7b, ADR 027) serving this device's share kit —
 * the staged `assets/kit/` files copied to `filesDir/demos-kit/` — so
 * nearby devices can fetch the app packages over Wi-Fi. It dies with the
 * app process ("while demOS is alive"), like the desktop LAN proxy's
 * public surface it exposes only:
 *   GET /api/kit/manifest[?full=1] -> manifest.json or manifest-full.json (receivers verify the
 *                           signature + package sha256/size themselves)
 *   GET /api/kit/package?platform=windows-x64|android-apk|linux-helper -> file bytes
 * Everything else is 404. Paths are hard-mapped, never taken from the URL.
 */
object KitServer {
  const val PORT = 43182
  const val HELPER_FILE = "demos-linux-helper.tar.gz"
  private const val TAG = "DemosKitServer"
  private val FILES = mapOf(
    "windows-x64" to "demos-windows-setup.exe",
    "android-apk" to "demos-android.apk",
    "linux-helper" to HELPER_FILE,
  )
  private const val MAX_HEAD_BYTES = 8 * 1024
  private const val MAX_CONNECTIONS = 8
  private val pool = Executors.newCachedThreadPool()
  private val active = AtomicInteger(0)
  @Volatile private var socket: ServerSocket? = null

  /** Copy the staged kit assets into filesDir/demos-kit (refresh each start). */
  private fun extract(context: Context): File? {
    val names = try { context.assets.list("kit")?.toList() ?: emptyList() } catch (_: Exception) { emptyList() }
    if (names.isEmpty()) return null
    val dir = File(context.filesDir, "demos-kit")
    dir.mkdirs()
    File(dir, "manifest-full.json").delete()
    for (name in names) {
      // Bare file names only; never allow a path out of the kit dir.
      if (!name.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,127}")) || name.contains("..")) continue
      try {
        context.assets.open("kit/$name").use { input ->
          File(dir, name).outputStream().use { input.copyTo(it) }
        }
      } catch (e: Exception) {
        Log.w(TAG, "could not extract kit asset $name", e)
      }
    }
    return dir
  }

  /** Start serving if a kit is bundled. Returns true when listening. */
  @Synchronized
  fun start(context: Context): Boolean {
    if (socket != null) return true
    val dir = extract(context.applicationContext) ?: return false
    val s = try { ServerSocket(PORT) } catch (e: Exception) {
      Log.w(TAG, "port $PORT unavailable", e)
      return false
    }
    socket = s
    pool.execute {
      while (!s.isClosed) {
        try {
          val conn = s.accept()
          if (active.incrementAndGet() > MAX_CONNECTIONS) {
            active.decrementAndGet()
            runCatching { conn.close() }
          } else {
            pool.execute {
              try { runCatching { handle(conn, dir) } } finally { active.decrementAndGet() }
            }
          }
        } catch (_: Exception) {
          if (!s.isClosed) Log.w(TAG, "accept failed")
        }
      }
    }
    Log.i(TAG, "serving ${dir.list()?.size ?: 0} kit files on 0.0.0.0:$PORT")
    return true
  }

  @Synchronized
  fun stop() {
    runCatching { socket?.close() }
    socket = null
  }

  fun running(): Boolean = socket != null

  /** Files the bundled kit carries (empty when nothing is staged). */
  fun files(context: Context): List<String> =
    try { context.assets.list("kit")?.toList() ?: emptyList() } catch (_: Exception) { emptyList() }

  private fun handle(conn: Socket, dir: File) {
    conn.soTimeout = 15_000
    conn.use { c ->
      // This server accepts no request body; only the request line is used.
      val requestLine = readHead(BufferedInputStream(c.getInputStream()))
        ?.substringBefore("\r\n") ?: return
      val parts = requestLine.split(' ')
      if (parts.size < 2 || parts[0] != "GET") return reply(c.getOutputStream(), 404, "application/json", "{\"error\":\"not-found\"}".toByteArray())
      val target = parts[1]
      val out = c.getOutputStream()
      when {
        target.substringBefore('?') == "/api/kit/manifest" -> {
          val full = target.substringAfter('?', "").split('&').contains("full=1")
          val name = if (full && File(dir, "manifest-full.json").isFile) "manifest-full.json" else "manifest.json"
          serveFile(out, dir, name, "application/json")
        }
        target.startsWith("/api/kit/package") -> {
          val platform = target.substringAfter('?', "").split('&')
            .firstOrNull { it.startsWith("platform=") }?.removePrefix("platform=")
          val name = platform?.let { FILES[it] }
          if (name == null) reply(out, 400, "application/json", "{\"error\":\"bad-platform\"}".toByteArray())
          else serveFile(out, dir, name, "application/octet-stream")
        }
        else -> reply(out, 404, "application/json", "{\"error\":\"not-found\"}".toByteArray())
      }
    }
  }

  /** Read through the blank line; null when the head exceeds the cap. */
  private fun readHead(input: BufferedInputStream): String? {
    val buf = java.io.ByteArrayOutputStream()
    var prev4 = 0
    while (buf.size() < MAX_HEAD_BYTES) {
      val b = input.read()
      if (b < 0) return null
      buf.write(b)
      prev4 = (prev4 shl 8) or b
      if (prev4 == 0x0D0A0D0A) return buf.toString("US-ASCII")
    }
    return null
  }

  private fun serveFile(out: OutputStream, dir: File, name: String, type: String) {
    val file = File(dir, name)
    if (!file.isFile) return reply(out, 404, "application/json", "{\"error\":\"no-kit\"}".toByteArray())
    val headers = "HTTP/1.1 200 OK\r\nContent-Type: $type\r\nContent-Length: ${file.length()}\r\n" +
      "Content-Disposition: attachment; filename=\"$name\"\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    out.write(headers.toByteArray(Charsets.US_ASCII))
    FileInputStream(file).use { it.copyTo(out) }
    out.flush()
  }

  private fun reply(out: OutputStream, status: Int, type: String, body: ByteArray) {
    val text = if (status == 200) "OK" else if (status == 400) "Bad Request" else "Not Found"
    val headers = "HTTP/1.1 $status $text\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
    out.write(headers.toByteArray(Charsets.US_ASCII))
    out.write(body)
    out.flush()
  }
}
