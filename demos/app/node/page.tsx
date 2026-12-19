'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type Status = {
  identity: string | null;
  adapters: string[];
  persistent: boolean;
  sync: { peer: string | null; connectivity: string; lastAttempt: string | null; lastSync: string | null; error: string | null };
};

export default function NodePage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    const refresh = async () => {
      try {
        const response = await fetch('/api/desktop/node', { cache: 'no-store' });
        if (!response.ok) throw new Error(response.status === 404 ? 'Node status is available only in the desktop app.' : 'Local node unavailable');
        const data = await response.json();
        if (!disposed) { setStatus(data); setError(''); }
      } catch (e) { if (!disposed) setError(e instanceof Error ? e.message : String(e)); }
    };
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { disposed = true; clearInterval(timer); };
  }, []);
  return <main className="mx-auto max-w-3xl space-y-6 p-6">
    <h1 className="text-3xl font-semibold">Local node</h1>
    <p>This desktop app runs its own demOS server. Local data and the node signing identity persist in the operating system app-data directory.</p>
    {error && <p role="alert">{error}</p>}
    {status && <dl className="space-y-3 break-words" aria-live="polite">
      <div><dt className="font-semibold">Node DID</dt><dd>{status.identity ?? 'Initializing'}</dd></div>
      <div><dt className="font-semibold">Adapters</dt><dd>{status.adapters.join(', ')} — {status.persistent ? 'durable disk adapter responding' : 'session only'}</dd></div>
      <div><dt className="font-semibold">Peer</dt><dd>{status.sync.peer ?? 'Not configured'}</dd></div>
      <div><dt className="font-semibold">Connectivity</dt><dd>{status.sync.connectivity}</dd></div>
      <div><dt className="font-semibold">Last sync attempt</dt><dd>{status.sync.lastAttempt ?? 'Never'}</dd></div>
      <div><dt className="font-semibold">Last successful pull</dt><dd>{status.sync.lastSync ?? 'Never'}</dd></div>
      {status.sync.error && <div><dt className="font-semibold">Sync error</dt><dd>{status.sync.error}</dd></div>}
    </dl>}
    <p>Nodes discover peers automatically. Open authenticated sync requires <code>DEMOS_OPEN_PEER_SYNC=1</code>; without it, sync is restricted to allowlisted peers. To configure a specific peer, put its HTTPS origin in <code>peer-url.txt</code> in the app-data directory and restart; in restricted mode, use <code>DEMOS_TRUSTED_PEERS</code> to allow peer DIDs. A restricted peer must allowlist this node DID. Authentication failures are not successful syncs. Public records replicate openly; private-community content remains encrypted for member devices.</p>
    <p>On Windows the directory is <code>%APPDATA%\org.demos.desktop</code>. The signing key is stored locally, not encrypted; protect this directory and do not share <code>node-identity.json</code>.</p>
    <Link href="/" className="underline">Open demOS</Link>
  </main>;
}
