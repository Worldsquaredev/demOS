'use client';

import { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  checkNearbyUpdates, fetchUpdateState, installOnlineUpdate, mergedUpdateCheck,
  setAutoUpdateCheck, type OnlineCheckResult,
} from '@/lib/ui/online-update';
import { mbOf, mergedResultLine, type MergedUpdateResult } from '@/lib/ui/update-check';
import { Section } from './section';

type KitPackage = {
  platform: string;
  file: string;
  servable: boolean;
  version?: string;
  releaseId?: string;
  signer?: string;
  reason?: string;
};
type KitStatus = { version?: string; packages?: KitPackage[]; notice?: string };
type Peer = { did: string; origin: string; lastSeen: number };
type FetchResult = {
  ok: boolean;
  reason?: string;
  releaseId?: string;
  signer?: string;
  notice?: string;
  packages?: { platform: string; ok: boolean; version?: string; reason?: string }[];
};

const PLATFORM_LABEL: Record<string, string> = {
  'windows-x64': 'Windows installer',
  'android-apk': 'Android app',
  'linux-helper': 'Linux / Raspberry Pi helper node',
};

export function ShareSection() {
  const [status, setStatus] = useState<KitStatus | 'none' | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [origin, setOrigin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FetchResult | null>(null);
  const [error, setError] = useState('');
  // M7d: one "Check for updates" — online first, nearby devices as fallback.
  const [merged, setMerged] = useState<MergedUpdateResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [autoCheck, setAutoCheck] = useState(true);
  const [online, setOnline] = useState<OnlineCheckResult | null>(null);
  const [onlineInstalling, setOnlineInstalling] = useState(false);

  const refresh = () => {
    fetch('/api/kit/status')
      .then((r) => (r.ok ? r.json() : 'none'))
      .then(setStatus)
      .catch(() => setStatus('none'));
  };
  useEffect(() => {
    refresh();
    fetch('/api/kit/peers')
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setPeers(Array.isArray(list) ? list : []))
      .catch(() => {});
    void fetchUpdateState().then((s) => {
      if (s) { setAutoCheck(s.auto); setOnline(s.lastCheck); }
    });
  }, []);

  useEffect(() => {
    if (checking || installing || onlineInstalling) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const nearby = await checkNearbyUpdates();
      if (!active) return;
      setMerged((current) => {
        if (current?.kind === 'online') return current;
        if (nearby.updates.length) return { kind: 'nearby', ...nearby };
        return current?.kind === 'nearby' && nearby.current ? null : current;
      });
      timer = setTimeout(check, 30_000);
    };
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [checking, installing, onlineInstalling]);

  const pull = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/kit/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin }),
      });
      const body = (await res.json()) as FetchResult & { error?: string };
      if (!res.ok) setError(body.error ?? 'Fetch failed.');
      else setResult(body);
      refresh();
    } catch {
      setError('Fetch failed. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  };

  const runCheck = async () => {
    setChecking(true);
    setError('');
    try {
      setMerged(await mergedUpdateCheck());
      void fetchUpdateState().then((s) => { if (s) setOnline(s.lastCheck); });
    } catch {
      setError('Update check failed. Try again.');
    } finally {
      setChecking(false);
    }
  };

  const installUpdate = async (offer: { version: string; origin: string; signer?: string }) => {
    const label = offer.signer === 'development' ? ' (development signature)' : '';
    if (!window.confirm(`Install version ${offer.version} from ${offer.origin}? Your data is kept.${label}`)) return;
    setInstalling(true);
    setError('');
    try {
      const res = await fetch('/api/kit/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin: offer.origin, platform: 'windows-x64', install: true }),
      });
      const body = await res.json();
      if (!res.ok || !body.installing) {
        setError(`Update not installed: ${body.reason ?? body.error ?? 'failed'}.`);
        setInstalling(false);
      }
      // On success the app quits itself so the installer can replace files.
    } catch {
      setError('Update install failed. Try again.');
      setInstalling(false);
    }
  };

  const installOnline = async (offer: { version: string; releaseId: string; size: number; url: string; sha256: string }) => {
    setOnlineInstalling(true);
    setError('');
    const r = await installOnlineUpdate(offer);
    // On ok the app quits itself so the installer can replace files.
    if (!r.ok && r.reason !== 'cancelled') setError(`Update not installed: ${r.reason}.`);
    setOnlineInstalling(false);
  };

  return (
    <Section id="share" title="Updates & sharing" description="This device can hand the demOS app packages to other devices on your local network. Packages are served over plain HTTP but carry a signed manifest — receivers check the signature and checksums before keeping anything.">

      {status === null && <p className="text-sm text-muted-foreground">Checking kit status…</p>}
      {status === 'none' && (
        <p className="text-sm text-muted-foreground">
          No share kit on this device yet — fetch one from a device below, or install a release build.
        </p>
      )}
      {status !== null && status !== 'none' && (
        <ul className="space-y-1.5 text-sm">
          {(status.packages ?? []).map((p) => (
            <li key={p.platform}>
              <span className="font-medium">{PLATFORM_LABEL[p.platform] ?? p.platform}</span>
              {p.servable
                ? <span className="text-muted-foreground"> — sharing version {p.version} ({p.signer === 'release' ? 'release' : 'development'} signature)</span>
                : <span className="text-muted-foreground"> — present but not shared ({p.reason ?? 'unverified'})</span>}
              {p.servable && p.platform === 'linux-helper' && (
                <a className="ml-2 text-link underline" href="/api/kit/package?platform=linux-helper" download>
                  Save helper bundle for offline sharing
                </a>
              )}
            </li>
          ))}
          {status.notice && <li className="text-muted-foreground">{status.notice}</li>}
        </ul>
      )}

      <div className="space-y-2">
        <Label>Updates</Label>
        <p className="text-sm text-muted-foreground">
          This version: {merged?.current ?? online?.current ?? (status !== null && status !== 'none' ? status.version ?? '—' : '—')}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" shape="pill" disabled={checking || installing || onlineInstalling} onClick={() => void runCheck()}>
            {checking ? 'Checking…' : 'Check for updates'}
          </Button>
          {online?.checkedAt && (
            <span className="text-xs text-muted-foreground">
              Last checked {new Date(online.checkedAt).toLocaleString()}
            </span>
          )}
        </div>
        {merged && (
          <div className="space-y-1.5 text-sm">
            {merged.kind === 'online' && (
              <div className="space-y-1">
                <p>{mergedResultLine(merged)}</p>
                <Button size="sm" shape="pill" disabled={onlineInstalling} onClick={() => void installOnline(merged.offer)}>
                  {onlineInstalling ? 'Installing…' : `Install version ${merged.offer.version}`}
                </Button>
              </div>
            )}
            {merged.kind === 'nearby' && (
              <>
                {merged.updates.map((u) => (
                  <div key={u.platform} className="space-y-1">
                    <p>
                      {PLATFORM_LABEL[u.platform] ?? u.platform} {u.version} available from{' '}
                      <span className="font-mono text-xs">{u.origin}</span>
                      {u.signer === 'development' && <span className="text-muted-foreground"> — development signature{u.notice ? ` (${u.notice})` : ''}</span>}
                    </p>
                    {u.platform === 'windows-x64' && (
                      <Button size="sm" shape="pill" disabled={installing} onClick={() => void installUpdate(u)}>
                        {installing ? 'Starting installer…' : `Install version ${u.version}`}
                      </Button>
                    )}
                    {u.platform !== 'windows-x64' && (
                      <p className="text-xs text-muted-foreground">Install this one from the device it belongs to.</p>
                    )}
                  </div>
                ))}
                {merged.errorCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Skipped {merged.errorCount} device{merged.errorCount === 1 ? '' : 's'} (unreachable or unverified).
                  </p>
                )}
              </>
            )}
            {merged.kind === 'latest' && <p className="text-muted-foreground">{mergedResultLine(merged)}</p>}
            {merged.kind === 'unreachable' && <p role="alert" className="text-destructive">{mergedResultLine(merged)}</p>}
            {merged.note && <p className="text-xs text-muted-foreground">{merged.note}</p>}
          </div>
        )}
        <label className="flex gap-3 text-sm">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(e) => { setAutoCheck(e.target.checked); void setAutoUpdateCheck(e.target.checked); }}
          />
          Check for and download updates automatically
        </label>
        <p className="text-xs text-muted-foreground">
          demOS checks GitHub every day at 9:00, or as soon as it next runs, and downloads new versions in the background. You choose when to install. GitHub (github.com) sees your IP address.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="kit-origin">Fetch the kit from a device</Label>
        {peers.length > 0 && (
          <ul className="space-y-1 text-sm">
            {peers.map((p) => (
              <li key={p.did}>
                <button type="button" className="font-mono text-xs text-link underline" onClick={() => setOrigin(p.origin)}>
                  {p.origin}
                </button>
                <span className="text-muted-foreground"> · {p.did.slice(0, 24)}…</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            id="kit-origin"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="http://192.168.1.20:43180"
            className="font-mono text-xs"
          />
          <Button variant="outline" size="sm" shape="pill" disabled={busy || !origin.trim()} onClick={() => void pull()}>
            <Download aria-hidden="true" /> Fetch
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          On Windows, other devices reach this one through the local-network proxy on port 43180.
          Fetching is version-agnostic: only the signature and checksums decide what is kept.
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div role="status" className="space-y-1 text-sm">
          {result.ok
            ? <p>Fetched release {result.releaseId} ({result.signer} signature{result.notice ? ` — ${result.notice}` : ''}).</p>
            : <p>Nothing was kept: {result.reason}.</p>}
          {(result.packages ?? []).map((p) => (
            <p key={p.platform} className="text-muted-foreground">
              {PLATFORM_LABEL[p.platform] ?? p.platform}: {p.ok ? `kept version ${p.version}` : `rejected (${p.reason})`}
            </p>
          ))}
        </div>
      )}
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Kit serving is live on this device&apos;s local network while demOS runs.
      </p>
    </Section>
  );
}
