'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  dismissUpdate, fetchUpdateState, getDismissedUpdate, installOnlineUpdate,
  onUpdatesChanged, type UpdateState,
} from '@/lib/ui/online-update';

/**
 * Home banner for an online update (M7d). "Ready to install" when the node
 * already staged the verified installer; "available" (auto-off users) still
 * confirms the download first. "Later" hides only the offered version — a
 * newer release shows the banner again.
 */
export function UpdateBanner() {
  const [state, setState] = useState<UpdateState | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const refresh = () => {
      void fetchUpdateState().then(setState);
      setDismissed(getDismissedUpdate());
    };
    refresh();
    const off = onUpdatesChanged(refresh);
    const t = setInterval(refresh, 60_000);
    return () => { off(); clearInterval(t); };
  }, []);

  const ready = state?.ready ?? null;
  // The install route re-checks the manifest itself, so the staged
  // "ready" entry only needs version + size for the confirm text.
  const offer = ready
    ? { version: ready.version, size: ready.size, releaseId: '', url: '', sha256: '' }
    : state?.lastCheck?.available ?? null;
  const version = offer?.version;
  if (!offer || !version || dismissed === version) return null;

  const install = async () => {
    setBusy(true);
    setError('');
    const r = await installOnlineUpdate(offer, { downloaded: !!ready });
    // On ok the app quits itself; only failures need a visible message.
    if (!r.ok && r.reason !== 'cancelled') setError(`Update not installed: ${r.reason}.`);
    setBusy(false);
  };

  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
      <Download className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="flex-1 text-sm font-medium">
        {ready ? `demOS ${version} is ready to install` : `demOS ${version} is available`}
      </p>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
      <Button size="sm" shape="pill" disabled={busy} onClick={() => void install()}>
        {busy ? 'Installing…' : 'Install'}
      </Button>
      <Button size="sm" shape="pill" variant="outline" disabled={busy} onClick={() => dismissUpdate(version)}>
        Later
      </Button>
    </div>
  );
}
