# Set up your Windows desktop as the first demOS rendezvous node

**Historical — do not follow these steps.** Hosted rendezvous is no longer the first-contact
design. See [the current discovery requirements](../AGENTS.md#owner-product-requirements-current-direction-not-all-built).
This record is retained to preserve the original procedure, not to authorize router, firewall or
owner-device changes.

Use your **desktop**, not the laptop. A rendezvous node introduces demOS peers; it does not relay their traffic or make them reachable. Forward **TCP 43281 only** to Caddy on the desktop's LAN address. Caddy handles HTTPS and passes rendezvous requests to demOS at **127.0.0.1:43280 (private HTTP)**. Do not forward 43280 or any port from 43179 through 43183: a router cannot reach a listener bound to 127.0.0.1.

If you followed the earlier guide, remove its TCP 43280 router forward and firewall rule before adding the replacements below.

## 1. Give the desktop a fixed address on your home network

1. On the desktop, open Command Prompt and run `ipconfig /all` (or `ipconfig` if you only need its current address). Find the active Ethernet or Wi-Fi adapter. Note its **IPv4 Address**, **Physical Address** (MAC), and **Default Gateway**. Ignore disconnected adapters and VPNs.
2. Open the default gateway address in a browser and sign in to your router. Under **LAN**, **DHCP**, or **Address Reservation**, reserve the desktop's IPv4 address for that adapter's MAC. Some routers let you select the desktop from a device list instead. Save, reconnect the desktop if required, and check with `ipconfig` that it got the reserved address.

## 2. Choose the public HTTPS address and configure demOS

1. Set up a free dynamic DNS (DDNS) hostname that points to your router's public IPv4 and updates when it changes. Use your router's DDNS setting or your provider's updater. An example is `josef.example.net`; replace it everywhere below. If your router has no public IPv4 (for example, your ISP uses carrier-grade NAT), the forward alone will not work. Stop and ask your ISP about a reachable address.
2. In the Windows demOS app with this change, unlock the app and open **Settings → Rendezvous hosting**. Turn on **Host a rendezvous node**. Enter `https://josef.example.net:43281` under **Public HTTPS origin (optional)**, replacing the example hostname, and click **Save origin**. The **Use rendezvous nodes to find peers** switch is separate and does not enable hosting. If you set environment overrides earlier, remove them so they do not override Settings.

   Alternatively, edit `%APPDATA%\org.demos.desktop\rendezvous-host.json` in Notepad. Use **Save as type: All files** so Windows does not append `.txt`:

   ```json
   {
     "enabled": true,
     "port": 43280,
     "publicOrigin": "https://josef.example.net:43281",
     "bindHost": "127.0.0.1"
   }
   ```

   Use **Quit** from the demOS tray icon, then reopen demOS to apply the change. In Settings, verify the listener says **active on 127.0.0.1:43280** before continuing.
3. Install a local HTTPS proxy such as Caddy. With only TCP 43281 forwarded, use a TLS certificate obtained and renewed using **DNS validation** (an ACME DNS-01 challenge, not an HTTP challenge on port 80 or 443). Pick a DDNS provider that lets you automate DNS validation or delegate the challenge. Follow your provider's instructions for the DNS plugin or certificate tool. Keep credentials on your desktop; do not put them into the demOS file or share them. Configure Caddy with your certificate and private key, and replace the hostname and paths in this example:

   ```caddyfile
   {
     auto_https disable_redirects
   }

   https://josef.example.net:43281 {
     bind 192.168.1.50
     tls C:/path/to/fullchain.pem C:/path/to/private-key.pem
     @rendezvous {
       method GET POST
       path /api/rendezvous
     }
     handle @rendezvous {
       reverse_proxy 127.0.0.1:43280
     }
     handle {
       respond 404
     }
   }
   ```

   Replace `192.168.1.50` with the reserved desktop IPv4. Caddy listens on that address at port 43281, terminates TLS, and forwards only GET/POST `/api/rendezvous` to demOS on 127.0.0.1:43280. Set Caddy to start automatically and reload renewed certificates. The demOS limiter uses the immediate TCP source, so behind Caddy the 60-request/minute limit is shared by its traffic.
4. In demOS **Settings → Background duties**, confirm both **Keep demOS running when you close the window** and **Start demOS when you sign in to Windows** are on. Closing the window should leave the tray icon running. This starts demOS at sign-in, not at boot before sign-in. In Windows **Settings → System → Power** (or **Power & battery**), set sleep to **Never** while plugged in. The screen can turn off; the desktop must stay awake, connected and signed in. After a reboot, sign in again.

## 3. Open just TCP 43281

1. On the desktop, open **Windows Defender Firewall with Advanced Security → Inbound Rules → New Rule**. Choose **Port → TCP → Specific local ports**, enter `43281`, select **Allow the connection**, and select the **Private** profile for your trusted home network. Name the rule **demOS rendezvous HTTPS**. In the new rule's **Scope** tab, set **Local IP address** to the reserved desktop IPv4 and leave remote addresses unrestricted. Do not turn off the firewall.
2. Alternatively, instead of the GUI rule, open PowerShell as Administrator and run this one command, replacing the example IPv4:

   ```powershell
   New-NetFirewallRule -DisplayName "demOS rendezvous HTTPS" -Direction Inbound -Action Allow -Protocol TCP -LocalAddress 192.168.1.50 -LocalPort 43281 -Profile Private
   ```

3. In your router, open **Port Forwarding**, **NAT**, or **Virtual Server**. Add one rule with **external port 43281**, **internal port 43281**, **TCP only**, and your desktop's reserved IPv4 as the destination. Save and enable the rule. This reaches Caddy; forwarding directly to the demOS listener on 127.0.0.1:43280 will not work from outside.

## 4. Test it before sharing the address

1. On the desktop, run `curl.exe -i http://127.0.0.1:43280/api/rendezvous`. Expect HTTP 200 with a JSON list (initially `[]`). Check `%APPDATA%\org.demos.desktop\desktop-server.log` for the `[rendezvous-proxy] listening` line if it fails.
2. On your phone with Wi-Fi off, open `https://josef.example.net:43281/api/rendezvous`. Expect the same list and **no** certificate warning. Check `/api/rendezvous?register=1` returns a JSON challenge and `/login` returns 404. Repeat after signing in following a restart. If the local HTTP check works but this one fails, check Caddy, its certificate, the firewall rule, and the router forward to 43281. Do not open the private HTTP port as a workaround.
3. Once those checks work, give the verified **origin only** (for example, `https://josef.example.net:43281`, with no trailing slash or path) to the maintainer. Fill `SHIPPED_RENDEZVOUS_NODES` in both `demos/lib/core/records/rendezvous.ts` and `packages/mobile/src/vendor/core/records/rendezvous.ts`, or supply that origin at build time through `NEXT_PUBLIC_DEMOS_RENDEZVOUS_NODES` (desktop) and `EXPO_PUBLIC_DEMOS_RENDEZVOUS_NODES` (Android). Until then the shipped slot is empty. Clients require HTTPS and a DNS hostname: do not use lab flags or ship a raw home IP without explicit approval for a separate client policy change.

To take the service offline, remove the router forward and firewall rule, turn off **Host a rendezvous node** (or set `enabled` to `false` in the file), and quit and reopen demOS. Turn off any environment override if you set one.
