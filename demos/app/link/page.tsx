'use client';

// /link — device pairing UI for both directions.
// ?mode=add-phone  (from Settings › Devices › "Link a phone")
// ?mode=join       (from /welcome › "Link to my account on my phone")

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { signIn } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Callout } from '@/components/ds/callout';

interface UiStatus {
  state: 'none' | 'waiting' | 'pending' | 'done' | 'expired';
  mode?: string;
  request?: { deviceAddress: string; label: string };
  code?: string;
}

export default function LinkPage() {
  const params = useSearchParams();
  const router = useRouter();
  const mode = params.get('mode') === 'join' ? 'join' : 'add-phone';

  const [uri, setUri] = useState<string | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [status, setStatus] = useState<UiStatus | null>(null);
  const [sid, setSid] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('Windows PC');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const start = useCallback(async () => {
    setError('');
    const res = await fetch('/api/link/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        mode === 'add-phone' ? { mode: 'add-phone' } : { mode: 'join-from-phone', deviceLabel, pin: newPin },
      ),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error === 'account-exists' ? 'This computer already has an account.' : json.error ?? 'Could not start linking.');
      return;
    }
    setUri(json.uri);
    setSvg(json.svg);
    setSid(json.id);
  }, [mode, deviceLabel, newPin]);

  // Poll the UI status while a session is live.
  useEffect(() => {
    if (!uri) return;
    const t = setInterval(async () => {
      const res = await fetch(`/api/link/ui-status?id=${encodeURIComponent(sid ?? '')}`).then((r) => r.json()).catch(() => null);
      if (res) setStatus(res as UiStatus);
    }, 1500);
    return () => clearInterval(t);
  }, [uri]);

  // Mode B: once the chain lands, sign in with the PIN typed earlier.
  useEffect(() => {
    if (mode === 'join' && status?.state === 'done') {
      void signIn('device', { pin: newPin, callbackUrl: '/dashboard', redirect: true });
    }
  }, [mode, status?.state, newPin]);

  const approve = async () => {
    setBusy(true);
    setError('');
    const res = await fetch('/api/link/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error === 'wrong-pin' ? 'Wrong PIN.' : json.error ?? 'Approval failed.');
      return;
    }
    setStatus({ state: 'done' });
  };

  if (!uri) {
    return (
      <main className="mx-auto max-w-lg p-6">
        <Card>
          <h1 className="text-xl font-semibold mb-2">
            {mode === 'add-phone' ? 'Link a phone' : 'Link this computer to your account'}
          </h1>
          {mode === 'add-phone' ? (
            <>
              <p className="text-sm text-muted-foreground mb-4">
                A QR code will appear. Scan it in demOS on your phone. Both devices
                will show the same 6-digit code — check it matches before approving.
              </p>
              <Button onClick={start}>Show QR code</Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground mb-4">
                demOS on this computer will pair with the account your phone holds.
                Choose a PIN for this computer — you'll use it to unlock demOS here.
              </p>
              <label className="block text-sm mb-1" htmlFor="dl">Device name</label>
              <Input id="dl" value={deviceLabel} onChange={(e) => setDeviceLabel(e.target.value)} />
              <label className="block text-sm mb-1 mt-3" htmlFor="np">New PIN (at least 6 characters)</label>
              <Input id="np" type="password" value={newPin} onChange={(e) => setNewPin(e.target.value)} />
              <div className="mt-4">
                <Button onClick={start} disabled={newPin.length < 6}>Show QR code</Button>
              </div>
            </>
          )}
          {error && <Callout tone="warning" className="mt-3">{error}</Callout>}
          <div className="mt-3">
            <Button variant="ghost" onClick={() => router.back()}>Back</Button>
          </div>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-lg p-6">
      <Card>
        <h1 className="text-xl font-semibold mb-2">
          {mode === 'add-phone' ? 'Scan with demOS on your phone' : 'Scan with demOS on your phone that has the account'}
        </h1>
        {svg && (
          <div
            className="mx-auto my-4 w-64 h-64 bg-white p-2 rounded"
            // The QR payload is generated locally; it contains only the
            // link secret, LAN addresses and public device address.
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
        {status?.state === 'pending' && mode === 'add-phone' && status.request ? (
          <>
            <Callout className="my-3">
              A device wants to join: <strong>{status.request.label}</strong> ({status.request.deviceAddress.slice(0, 10)}…)
            </Callout>
            <p className="text-2xl font-mono tracking-widest my-2" aria-label={`Comparison code ${status.code}`}>
              {status.code}
            </p>
            <p className="text-sm text-muted-foreground mb-3">
              Check the same code shows on the phone, then enter your PIN to approve.
            </p>
            <label className="block text-sm mb-1" htmlFor="ap">PIN</label>
            <Input id="ap" type="password" value={pin} onChange={(e) => setPin(e.target.value)} />
            <div className="mt-3 flex gap-2">
              <Button onClick={approve} disabled={busy || pin.length < 6}>Approve {status.request.label}</Button>
              <Button variant="ghost" onClick={() => { setUri(null); setStatus(null); }}>Cancel</Button>
            </div>
          </>
        ) : status?.state === 'done' ? (
          <Callout className="my-3">Linked. {mode === 'add-phone' ? 'The phone now holds this account.' : 'Finishing…'}</Callout>
        ) : status?.state === 'expired' ? (
          <Callout tone="warning" className="my-3">This code expired. Go back and start again.</Callout>
        ) : (
          <p className="text-sm text-muted-foreground">Waiting for the phone…</p>
        )}
        {mode === 'join' && status?.code && status.state !== 'done' && (
          <p className="text-2xl font-mono tracking-widest my-2" aria-label={`Comparison code ${status.code}`}>{status.code}</p>
        )}
        {error && <Callout tone="warning" className="mt-3">{error}</Callout>}
      </Card>
    </main>
  );
}
