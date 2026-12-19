package expo.modules.backgroundsync

import android.util.Log
import java.io.BufferedInputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * ADR 039: phones act as relay hops. Tiny HTTP server on 0.0.0.0:43183
 * exposing ONLY GET /api/relay/key and POST /api/relay/onion, and (ADR 084)
 * the sync endpoints GET/POST /api/storage/sync and GET /api/storage/peers,
 * also published as this device's Tor onion service; everything else is 404. Request handling is delegated to JS: each request is
 * emitted as `onRelayRequest {id, method, path, host, did/ts/sig
 * headers, body, remoteAddress}` and the reply arrives through
 * respond() (called by the module's respondRelay function). Native
 * waits at most 10 s, then answers 503 itself.
 *
 * Limits (never let the JS hop be an unbounded funnel):
 *  - request line + headers <= 8 KB, body <= MAX_WIRE_BYTES (64 KB,
 *    rejected on Content-Length before reading → 413)
 *  - 10 s socket timeout
 *  - <= 4 concurrent connections per remote IP, <= 16 total → 503
 */
object RelayServer {
  const val PORT = 43183
  private const val TAG = "DemosRelayServer"
  private const val MAX_HEAD_BYTES = 8 * 1024
  private const val MAX_BODY_BYTES = 64 * 1024 // MAX_WIRE_BYTES (onion.ts)
  private const val SOCKET_TIMEOUT_MS = 10_000
  private const val REPLY_TIMEOUT_MS = 10_000L
  /** ADR 084: sync replies may validate a pushed batch first. */
  private const val SYNC_SOCKET_TIMEOUT_MS = 40_000
  private const val SYNC_REPLY_TIMEOUT_MS = 35_000L
  private const val MAX_PER_IP = 4
  private const val MAX_TOTAL = 16

  private val pool = Executors.newCachedThreadPool()
  @Volatile private var socket: ServerSocket? = null
  private val perIp = ConcurrentHashMap<String, AtomicInteger>()
  private val total = AtomicInteger(0)
  private val pending = ConcurrentHashMap<String, Pending>()
  private val ids = AtomicInteger(0)

  /** Set by the module while running: emits the request to JS. */
  @Volatile var onRequest: ((Map<String, Any?>) -> Unit)? = null

  private class Pending {
    val latch = CountDownLatch(1)
    @Volatile var headers: Map<String, String> = emptyMap()
    @Volatile var status = 503
    @Volatile var body: ByteArray = "{\"error\":\"Relay handler timeout\"}".toByteArray()
  }

  @Synchronized
  fun start(context: android.content.Context): Boolean {
    if (socket != null) return true
    val s = try { ServerSocket(PORT) } catch (e: Exception) {
      Log.w(TAG, "port $PORT unavailable", e)
      return false
    }
    socket = s
    pool.execute {
      while (!s.isClosed) {
        try {
          val conn = s.accept()
          pool.execute { runCatching { handle(conn) } }
        } catch (_: Exception) {
          if (!s.isClosed) Log.w(TAG, "accept failed")
        }
      }
    }
    Log.i(TAG, "relay listening on 0.0.0.0:$PORT")
    return true
  }

  @Synchronized
  fun stop() {
    runCatching { socket?.close() }
    socket = null
    for (p in pending.values) p.latch.countDown()
    pending.clear()
  }

  fun running(): Boolean = socket != null

  /** JS side answered a forwarded request. */
  fun respond(id: String, status: Int, bodyJson: String, headersJson: String? = null) {
    pending.remove(id)?.let {
      // ADR 084: sync answers may carry a response proof (x-demos-response-*).
      it.headers = runCatching {
        val o = org.json.JSONObject(headersJson ?: "{}")
        o.keys().asSequence().filter { k -> k.startsWith("x-demos-response-") }
          .associateWith { k -> o.getString(k).filter { ch -> ch != '\r' && ch != '\n' } }
      }.getOrDefault(emptyMap())
      it.status = status
      it.body = bodyJson.toByteArray(Charsets.UTF_8)
      it.latch.countDown()
    }
  }

  private fun track(ip: String): Boolean {
    if (total.incrementAndGet() > MAX_TOTAL) { total.decrementAndGet(); return false }
    val n = perIp.getOrPut(ip) { AtomicInteger(0) }
    // ADR 084: every Tor client arrives through the local Tor process, so
    // loopback shares the total limit rather than the per-device one.
    val perIpLimit = if (ip == "127.0.0.1" || ip == "::1") MAX_TOTAL else MAX_PER_IP
    if (n.incrementAndGet() > perIpLimit) { n.decrementAndGet(); total.decrementAndGet(); return false }
    return true
  }

  private fun untrack(ip: String) {
    total.decrementAndGet()
    perIp[ip]?.let { if (it.decrementAndGet() <= 0) perIp.remove(ip, it) }
  }

  private fun handle(conn: Socket) {
    val remote = conn.inetAddress?.hostAddress ?: "unknown"
    if (!track(remote)) { replyAndClose(conn, 503); return }
    conn.soTimeout = SOCKET_TIMEOUT_MS
    try {
      conn.use { c ->
        val input = BufferedInputStream(c.getInputStream())
        // Read request line + headers manually with a byte cap (they
        // are ASCII; a reader would not bound our memory).
        val head = readHead(input) ?: return reply(c.getOutputStream(), 400)
        val lines = head.split("\r\n")
        val parts = lines[0].split(' ')
        if (parts.size < 3) return reply(c.getOutputStream(), 400)
        val method = parts[0]
        val target = parts[1]
        val headers = HashMap<String, String>()
        for (i in 1 until lines.size) {
          val idx = lines[i].indexOf(':')
          if (idx > 0) headers[lines[i].substring(0, idx).trim().lowercase()] =
            lines[i].substring(idx + 1).trim()
        }
        val isKeyGet = method == "GET" && target == "/api/relay/key"
        val isOnionPost = method == "POST" && target == "/api/relay/onion"
        // ADR 084: the phone also serves sync (peer-authenticated in JS).
        val pathOnly = target.substringBefore('?')
        val isSync = (method == "GET" && (pathOnly == "/api/storage/sync" || pathOnly == "/api/storage/peers")) ||
          (method == "POST" && target == "/api/storage/sync")
        // Group invites: a join request for a link this phone made.
        val isInvite = method == "POST" && target == "/api/invite/request"
        if (!isKeyGet && !isOnionPost && !isSync && !isInvite) return reply(c.getOutputStream(), 404)
        if (isSync) c.soTimeout = SYNC_SOCKET_TIMEOUT_MS
        var body = ByteArray(0)
        if (method == "POST") {
          val len = headers["content-length"]?.toIntOrNull()
            ?: return reply(c.getOutputStream(), 400)
          if (len < 0) return reply(c.getOutputStream(), 400)
          if (len > MAX_BODY_BYTES) return reply(c.getOutputStream(), 413)
          body = ByteArray(len)
          var off = 0
          while (off < len) {
            val n = input.read(body, off, len - off)
            if (n < 0) return reply(c.getOutputStream(), 400)
            off += n
          }
        }
        val id = "r${ids.incrementAndGet()}"
        val p = Pending()
        pending[id] = p
        val event = mapOf(
          "id" to id, "method" to method, "path" to target,
          "host" to headers["host"],
          "did" to headers["x-demos-node-did"],
          "ts" to headers["x-demos-node-timestamp"],
          "sig" to headers["x-demos-node-signature"],
          "contacts" to headers["x-demos-peer-contacts"],
          "challenge" to headers["x-demos-response-challenge"],
          "body" to String(body, Charsets.UTF_8),
          "remoteAddress" to remote,
        )
        runCatching { onRequest?.invoke(event) }
          .onFailure { pending.remove(id); return reply(c.getOutputStream(), 503) }
        // JS must call respondRelay within the window; else 503.
        p.latch.await(if (isSync) SYNC_REPLY_TIMEOUT_MS else REPLY_TIMEOUT_MS, TimeUnit.MILLISECONDS)
        pending.remove(id)
        reply(c.getOutputStream(), p.status, p.body, p.headers)
      }
    } catch (_: Exception) {
      runCatching { replyAndClose(conn, 503) }
    } finally {
      untrack(remote)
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
      prev4 = ((prev4 shl 8) or b) and -0x1
      if (prev4 == 0x0D0A0D0A) break
    }
    if (prev4 != 0x0D0A0D0A) return null
    return buf.toString("US-ASCII").removeSuffix("\r\n\r\n")
  }

  private fun replyAndClose(conn: Socket, status: Int) {
    runCatching { reply(conn.getOutputStream(), status); conn.close() }
  }

  private fun reply(out: OutputStream, status: Int) =
    reply(out, status, "{\"error\":\"relay\"}".toByteArray())

  private fun reply(out: OutputStream, status: Int, body: ByteArray, extra: Map<String, String> = emptyMap()) {
    val text = when (status) {
      200 -> "OK"; 400 -> "Bad Request"; 404 -> "Not Found"
      409 -> "Conflict"; 413 -> "Payload Too Large"; 429 -> "Too Many Requests"
      else -> "Service Unavailable"
    }
    val headers = "HTTP/1.1 $status $text\r\nContent-Type: application/json\r\n" +
      "Content-Length: ${body.size}\r\nCache-Control: no-store\r\n" +
      extra.entries.joinToString("") { "${it.key}: ${it.value}\r\n" } + "Connection: close\r\n\r\n"
    out.write(headers.toByteArray(Charsets.US_ASCII))
    out.write(body)
    out.flush()
  }
}
