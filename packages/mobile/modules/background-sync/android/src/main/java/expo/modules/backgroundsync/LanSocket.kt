package expo.modules.backgroundsync

import android.content.Context
import android.net.DhcpInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.util.Log
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.Inet4Address

/**
 * ADR 012/039: UDP LAN discovery socket on 43181 — the same port the
 * desktop discovery.ts binds. Inbound announcements are verified in JS
 * (`onLanDatagram {text, address}` event); outbound send() broadcasts to
 * 255.255.255.255 and the Wi-Fi subnet broadcast from DhcpInfo. Holds a
 * MulticastLock while running so broadcast traffic arrives on Android.
 */
object LanSocket {
  const val PORT = 43181
  private const val TAG = "DemosLanSocket"
  private const val MAX_DGRAM = 2048

  @Volatile private var socket: DatagramSocket? = null
  @Volatile private var multicastLock: WifiManager.MulticastLock? = null
  @Volatile var onDatagram: ((Map<String, Any?>) -> Unit)? = null

  @Synchronized
  fun start(context: Context): Boolean {
    if (socket != null) return true
    val s = try {
      DatagramSocket(null).apply {
        reuseAddress = true
        broadcast = true
        bind(java.net.InetSocketAddress(PORT))
      }
    } catch (e: Exception) {
      Log.w(TAG, "port $PORT unavailable", e)
      return false
    }
    val wifi = context.applicationContext
      .getSystemService(Context.WIFI_SERVICE) as? WifiManager
    multicastLock = wifi?.createMulticastLock("demos-lan")?.apply {
      setReferenceCounted(false)
      runCatching { acquire() }
    }
    socket = s
    Thread({
      val buf = ByteArray(MAX_DGRAM)
      val packet = DatagramPacket(buf, buf.size)
      while (!s.isClosed) {
        try {
          s.receive(packet)
          if (packet.length > MAX_DGRAM) continue
          val text = String(packet.data, packet.offset, packet.length, Charsets.UTF_8)
          val address = packet.address?.hostAddress ?: continue
          runCatching {
            onDatagram?.invoke(mapOf("text" to text, "address" to address))
          }
        } catch (_: Exception) {
          if (!s.isClosed) Log.w(TAG, "receive failed")
        }
      }
    }, "demos-lan-rx").start()
    Log.i(TAG, "LAN discovery listening on *:$PORT")
    return true
  }

  @Synchronized
  fun stop() {
    runCatching { socket?.close() }
    socket = null
    runCatching { multicastLock?.release() }
    multicastLock = null
  }

  fun running(): Boolean = socket != null

  fun checkPairedPresence(context: Context, host: String, message: String): String? = runCatching {
    val parts = host.split('.')
    if (parts.size != 4 || parts.any { (it.toIntOrNull() ?: -1) !in 0..255 }) return null
    val bytes = parts.map { it.toInt() }
    if (!(bytes[0] == 10 || (bytes[0] == 172 && bytes[1] in 16..31) ||
        (bytes[0] == 192 && bytes[1] == 168))) return null
    val target = InetAddress.getByAddress(bytes.map { it.toByte() }.toByteArray())
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
    val network = cm.activeNetwork ?: return null
    val caps = cm.getNetworkCapabilities(network) ?: return null
    if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
        caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null
    val localAddresses = cm.getLinkProperties(network)?.linkAddresses ?: return null
    val targetNumber = bytes.fold(0L) { value, octet -> (value shl 8) or octet.toLong() }
    if (localAddresses.none {
        if (it.address !is Inet4Address || it.prefixLength !in 1..30 || it.address == target) return@none false
        val hostMask = (1L shl (32 - it.prefixLength)) - 1
        val hostNumber = targetNumber and hostMask
        val localNumber = it.address.address.fold(0L) { value, octet -> (value shl 8) or (octet.toLong() and 255L) }
        hostNumber != 0L && hostNumber != hostMask && (targetNumber xor localNumber) <= hostMask
      }) return null
    val outbound = message.toByteArray(Charsets.UTF_8)
    if (outbound.size !in 1..256) return null
    DatagramSocket().use { probe ->
      network.bindSocket(probe)
      probe.connect(target, PORT)
      probe.soTimeout = 1500
      probe.send(DatagramPacket(outbound, outbound.size, target, PORT))
      val reply = DatagramPacket(ByteArray(256), 256)
      probe.receive(reply)
      String(reply.data, reply.offset, reply.length, Charsets.UTF_8)
    }
  }.getOrNull()

  /** Broadcast one announcement: global broadcast plus the Wi-Fi subnet
   *  broadcast address (some routers filter the former). Best effort —
   *  never throws: JS runs unicast announces independently of this. */
  fun send(context: Context, text: String) {
    val s = socket ?: return
    val bytes = text.toByteArray(Charsets.UTF_8)
    runCatching {
      val targets = mutableListOf(InetAddress.getByName("255.255.255.255"))
      subnetBroadcast(context)?.let { targets.add(it) }
      for (target in targets) runCatching {
        s.send(DatagramPacket(bytes, bytes.size, target, PORT))
      }
    }.onFailure { Log.w(TAG, "broadcast send failed", it) }
  }

  /** Unicast one announcement to a known host — many routers drop
   *  wireless→wired broadcast while unicast UDP crosses fine. */
  fun sendTo(host: String, text: String) {
    val s = socket ?: return
    val bytes = text.toByteArray(Charsets.UTF_8)
    runCatching {
      s.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(host), PORT))
    }
  }

  /** dhcpInfo needs ACCESS_WIFI_STATE and is deprecated — any failure
   *  means "no subnet broadcast", never an error back to JS. */
  private fun subnetBroadcast(context: Context): InetAddress? = runCatching {
    val wifi = context.applicationContext
      .getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return@runCatching null
    val dhcp: DhcpInfo = wifi.dhcpInfo ?: return@runCatching null
    val ip = dhcp.ipAddress
    val mask = if (dhcp.netmask != 0) dhcp.netmask else 0xFFFFFF.toInt()
    val broadcast = ip or mask.inv()
    InetAddress.getByAddress(byteArrayOf(
      (broadcast and 0xFF).toByte(),
      ((broadcast shr 8) and 0xFF).toByte(),
      ((broadcast shr 16) and 0xFF).toByte(),
      ((broadcast shr 24) and 0xFF).toByte()))
  }.getOrNull()
}
