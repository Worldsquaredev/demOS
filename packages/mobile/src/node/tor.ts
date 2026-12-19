/**
 * ADR 084: Tor on the phone. Native half: modules/background-sync TorNode
 * (tor-android TorService). Tor is always on while the node runs; the
 * phone's sync server (RelayServer, port 43183) is published as an onion
 * service, and requests to .onion addresses go through Tor.
 */
interface TorNative {
  torStart(publish?: boolean): Promise<boolean>;
  torStop(): Promise<void>;
  torStatus(): Promise<TorStatus>;
  torFetch(url: string, method: string, headers: Record<string, string>, body: string | null, timeoutMs: number):
    Promise<{ status: number; body: string; headers: Record<string, string> }>;
}
export interface TorStatus {
  running: boolean;
  /** Tor bootstrap progress, 0 to 100. */
  bootstrap: number;
  socksPort: number;
  /** This device's onion origin (http://<id>.onion), once created and while published. */
  onion: string | null;
  /** Whether the onion service is published (Support the network). */
  publishing?: boolean;
  error: string | null;
}

// Resolved on first use, never at import: tests and builds without the
// native module (or without Tor) simply report Tor as unavailable.
let resolved: TorNative | null | undefined;
function nativeTor(): TorNative | null {
  if (resolved !== undefined) return resolved;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const m = (require('expo-modules-core') as typeof import('expo-modules-core'))
      .requireOptionalNativeModule<TorNative>('DemosBackgroundSync');
    resolved = m && typeof m.torStart === 'function' ? m : null;
  } catch { resolved = null; }
  return resolved;
}
const available = () => !!nativeTor();

export const isOnionOrigin = (url: string): boolean => {
  try { return /^[a-z2-7]{56}\.onion$/.test(new URL(url).hostname.toLowerCase()); } catch { return false; }
};

let starting: Promise<boolean> | null = null;
let wantPublish = true;
export function startTor(publish = wantPublish): Promise<boolean> {
  if (!available()) return Promise.resolve(false);
  wantPublish = publish;
  return starting ??= nativeTor()!.torStart(publish).catch(() => false).finally(() => { starting = null; });
}

/** Keep Tor running with the onion service published or not (ADR 085:
 *  Support the network, and its mobile-data choice). Called every sync
 *  pass; a running Tor with the right setting is left alone. */
export async function ensureTor(publish = wantPublish): Promise<void> {
  if (!available()) return;
  const status = await torStatus();
  if (status && (!status.running || (status.publishing ?? true) !== publish)) await startTor(publish);
}

export async function torStatus(): Promise<TorStatus | null> {
  if (!available()) return null;
  try { return await nativeTor()!.torStatus(); } catch { return null; }
}

/** A Response-like result for an HTTP request through Tor. */
export async function torRequest(url: string, init: RequestInit, timeoutMs: number) {
  if (!available()) throw new Error('Tor is not available in this build');
  const headers: Record<string, string> = {};
  new Headers(init.headers as HeadersInit | undefined).forEach((v, k) => { headers[k] = v; });
  let r: { status: number; body: string; headers: Record<string, string> };
  try {
    r = await nativeTor()!.torFetch(url, (init.method ?? 'GET').toUpperCase(), headers,
      typeof init.body === 'string' ? init.body : null, timeoutMs);
  } catch (e) {
    throw new Error(torErrorMessage(e));
  }
  return {
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    text: () => Promise.resolve(r.body),
    headers: { get: (name: string) => r.headers[name.toLowerCase()] ?? null },
    json: () => Promise.resolve().then(() => JSON.parse(r.body)),
  };
}

/** Plain words for what went wrong over Tor (shown on the Network screen). */
export function torErrorMessage(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/still connecting/i.test(text)) return 'Tor is still connecting. demOS will try again shortly.';
  if (/not running/i.test(text)) return 'Tor is not running. demOS is restarting it.';
  if (/host unreachable|TTL expired|connection refused|SOCKS/i.test(text)) return 'That device can’t be reached right now (it may be off, offline or not supporting the network).';
  if (/timeout|timed out/i.test(text)) return 'That device took too long to answer through Tor.';
  return 'Could not reach that device through Tor.';
}
