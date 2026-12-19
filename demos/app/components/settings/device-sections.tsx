'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { Copy, Lock, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="surface space-y-4 p-5">
      <div>
        <h2 id={id} className="font-display text-lg font-bold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

type Status = {
  hasAccount: boolean;
  unlocked: boolean;
  accountId?: string;
  displayName?: string;
  deviceLabel?: string;
  backupSavedAt?: string;
};

type DeviceRow = {
  entry: { address: string; label: string; platform: string; addedAt: string };
  addedSeq: number;
  revokedAtSeq?: number;
};

export function ThisDeviceSection() {
  const [status, setStatus] = useState<Status | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/device/status').then((r) => r.json()).then(setStatus).catch(() => {});
  }, []);

  const lockNow = async () => {
    await fetch('/api/device/lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await signOut({ callbackUrl: '/login' });
  };

  if (!status?.hasAccount) return null;
  return (
    <Section id="this-device" title="This device" description="The account key that signs on this device.">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Account ID</dt>
          <dd className="flex items-center gap-2 font-mono text-xs [overflow-wrap:anywhere]">
            <span>{status.accountId}</span>
            <button
              type="button"
              aria-label="Copy account ID"
              className="text-muted-foreground hover:text-foreground"
              onClick={async () => {
                if (!status.accountId) return;
                await navigator.clipboard.writeText(status.accountId).catch(() => {});
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </dd>
          {copied && <p role="status" className="text-xs text-muted-foreground">Copied</p>}
        </div>
        <div>
          <dt className="text-muted-foreground">Device name</dt>
          <dd className="font-medium">{status.deviceLabel ?? 'This device'}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" shape="pill" onClick={lockNow}>
          <Lock aria-hidden="true" /> Lock now
        </Button>
        <Button asChild variant="ghost" size="sm" shape="pill">
          <Link href="/node"><ShieldCheck aria-hidden="true" /> Network status</Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        While demOS is locked, this device keeps syncing and relaying, and keeps doing its share of
        voting work: handing out voting tokens, confirming which ballots arrived and helping count
        results. It uses a separate duty key for this. The duty key cannot vote for you, post, read
        private groups or change your account. Someone using your unlocked Windows account could
        make this device do that voting work, but nothing in your name.
      </p>
    </Section>
  );
}

export function DevicesSection() {
  const router = useRouter();
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/device/devices');
    if (!res.ok) return;
    const body = await res.json();
    setThisDevice(body.thisDevice);
    setDevices(body.devices);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (address: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/device/devices/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, pin }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.error === 'wrong-pin' ? 'That PIN is wrong.' : 'Couldn’t revoke the device.');
        return;
      }
      setRevoking(null);
      setPin('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!devices) return null;
  return (
    <Section id="devices" title="Devices" description="Devices that can sign for this account.">
      <ul className="space-y-2">
        {devices.map((d) => (
          <li key={d.entry.address} className="rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium">
                  {d.entry.label}
                  {d.entry.address === thisDevice && (
                    <span className="ml-2 text-xs text-muted-foreground">(this device)</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {d.entry.platform} · added {new Date(d.entry.addedAt).toLocaleDateString()}
                  {d.revokedAtSeq !== undefined && ' · revoked'}
                </p>
              </div>
              {d.entry.address !== thisDevice && d.revokedAtSeq === undefined && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRevoking(revoking === d.entry.address ? null : d.entry.address)}
                >
                  Revoke
                </Button>
              )}
            </div>
            {revoking === d.entry.address && (
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void revoke(d.entry.address);
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor={`revoke-pin-${d.entry.address}`}>Confirm with your PIN</Label>
                  <Input
                    id={`revoke-pin-${d.entry.address}`}
                    type="password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    required
                    className="h-9 w-40"
                  />
                </div>
                <Button type="submit" size="sm" disabled={busy || !pin}>
                  {busy ? 'Revoking…' : 'Confirm revoke'}
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <PairedPresence devices={devices} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="mt-3">
        <Button variant="outline" size="sm" onClick={() => router.push('/link?mode=add-phone')}>
          Link a phone
        </Button>
      </div>
    </Section>
  );
}

function PairedPresence({ devices }: { devices: DeviceRow[] }) {
  const endpoint = '/api/device/paired-presence';
  const [phone, setPhone] = useState<string | null>();
  const [selected, setSelected] = useState('');
  const [pairingRequest, setPairingRequest] = useState('');
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(endpoint).then(async r => { if (r.ok) setPhone((await r.json()).phone); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!qr) return;
    const timer = setTimeout(() => setQr(''), 5 * 60_000);
    return () => clearTimeout(timer);
  }, [qr]);
  const eligible = devices.filter(d => d.entry.platform === 'android' && d.revokedAtSeq === undefined);
  if (phone === undefined || (!phone && !eligible.length)) return null;

  const change = async (enable: boolean) => {
    setBusy(true);
    setQr('');
    setFailed(false);
    try {
      const res = await fetch(endpoint, enable ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: selected, request: pairingRequest }),
      } : { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setPhone(enable ? selected : null);
      if (enable) {
        setPairingRequest('');
        setQr(await QRCode.toDataURL((await res.json()).code, { width: 320 }));
      }
    } catch { setFailed(true); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <p className="font-medium">Paired discovery while locked: {phone ? 'On' : 'Off'}</p>
      <p>Let one linked phone check if this PC is nearby on home Wi-Fi. This does not unlock or sync it.</p>
      <Label htmlFor="presence-phone">Linked phone</Label>
      <select id="presence-phone" className="block rounded border bg-background p-2" value={selected}
        onChange={e => setSelected(e.target.value)}>
        <option value="">Choose a phone</option>
        {eligible.map(({ entry }) => <option key={entry.address} value={entry.address}>{entry.label}</option>)}
      </select>
      <Label htmlFor="presence-request">Setup code from the phone’s Paired discovery settings</Label>
      <Input id="presence-request" value={pairingRequest} maxLength={160} autoComplete="off"
        onChange={e => setPairingRequest(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={busy || !selected || !pairingRequest.trim()} onClick={() => void change(true)}>
          {phone ? 'Replace paired discovery code' : 'Allow paired discovery'}
        </Button>
        {phone && <Button variant="outline" size="sm" disabled={busy} onClick={() => void change(false)}>Turn off</Button>}
      </div>
      {qr && (
        <div>
          <p>On your linked phone, open Settings and scan this code under Paired discovery. Keep this code private.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} width={320} height={320} alt="Paired discovery code" />
          <Button variant="ghost" size="sm" onClick={() => setQr('')}>Hide code</Button>
        </div>
      )}
      {failed && <p role="alert">Could not change paired discovery. Check the selected phone, use a fresh setup code, and make sure the PC is unlocked and on your home network.</p>}
    </div>
  );
}

export function BackupSection({ onSaved }: { onSaved?: () => void } = {}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [pin, setPin] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/device/status').then((r) => r.json()).then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const res = await fetch('/api/device/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, passphrase }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          body?.error === 'wrong-pin'
            ? 'That PIN is wrong.'
            : body?.error === 'weak-passphrase'
              ? 'The passphrase needs at least 12 characters.'
              : 'Couldn’t create the backup file.',
        );
        return;
      }
      // The server already wrote the file to a visible folder — surface
      // that path so the user can find and move it off-device. A browser
      // download stays as a convenience copy.
      const blob = new Blob([body.fileText], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = body.fileName;
      a.click();
      URL.revokeObjectURL(a.href);
      setSavedTo(typeof body.savedTo === 'string' ? body.savedTo : null);
      setSaved(true);
      onSaved?.();
      setPin('');
      setPassphrase('');
      load();
    } finally {
      setBusy(false);
    }
  };

  if (!status?.hasAccount) return null;
  return (
    <Section
      id="backup"
      title="Backup"
      description="A backup file is the only way to recover your account if you lose this device."
    >
      <p className="text-sm text-muted-foreground">
        Last saved: {status.backupSavedAt ? new Date(status.backupSavedAt).toLocaleString() : 'never'}
      </p>
      <p className="text-sm text-muted-foreground">
        A new backup replaces earlier ones — older backup files stop working.
      </p>
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="backup-pin">Your PIN</Label>
            <Input
              id="backup-pin"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="backup-passphrase">Backup passphrase (12+ characters)</Label>
            <Input
              id="backup-passphrase"
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              minLength={12}
              required
              autoComplete="new-password"
            />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && (
          <div role="status" className="space-y-2 rounded-xl border p-3 text-sm">
            {savedTo ? (
              <>
                <p>Backup saved to:</p>
                <p className="break-all font-mono text-xs">{savedTo}</p>
                <p className="text-muted-foreground">
                  This file is the only way back if you lose this device — move a copy
                  somewhere off this device (a USB drive or encrypted cloud storage), and keep the passphrase somewhere safe too.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" shape="pill" onClick={() => { void fetch('/api/device/backup/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); }}>
                    Show in folder
                  </Button>
                  <Button size="sm" variant="outline" shape="pill" onClick={() => { void navigator.clipboard?.writeText(savedTo); }}>
                    Copy path
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">
                Backup file downloaded. Move a copy somewhere off this device (a USB
                drive or encrypted cloud storage).
              </p>
            )}
          </div>
        )}
        <Button type="submit" size="sm" shape="pill" disabled={busy || !pin || passphrase.length < 12}>
          {busy ? 'Saving…' : 'Save a new backup'}
        </Button>
      </form>
    </Section>
  );
}
