/**
 * Device-linking screens — ScanOrPaste shared widget, LinkPhone (phone
 * joins a computer's account), LinkScan (a computer joins this phone's
 * account). Extracted from App.tsx, behavior preserved.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { qrScanAvailable, scanQrCode } from '../node/qr-scan';
import {
  linkRequestAddPhone, pollApproval, finishAddPhone,
  linkRequestJoin, linkConfirmJoin,
} from '../node/link';
import { biometricAvailable, type AccountStatus } from '../node/account';
import { Card, Btn, Field, Txt } from '../ui';
import { useNav } from '../nav';

/** Shared scanner/paste field: the on-device QR scanner (opens full screen
 * and asks for the camera itself), plus a paste box for the link code. */
export function ScanOrPaste({ onCode, qrOnly, placeholder = 'demos-link:1?…' }: { onCode: (uri: string) => void; qrOnly?: boolean; placeholder?: string }) {
  const [paste, setPaste] = useState('');
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState('');
  const scan = async () => {
    setNote('');
    setScanning(true);
    try {
      const code = await scanQrCode();
      if (code) onCode(code);
      else setNote('No code was scanned. Try again, or paste the link code instead.');
    } catch (e) {
      setNote(e instanceof Error && e.message === 'scanner-unavailable'
        ? 'This build has no camera scanner. Paste the link code instead.'
        : 'The scanner could not open. Paste the link code instead.');
    } finally {
      setScanning(false);
    }
  };
  return (
    <View>
      {qrScanAvailable() && (
        <Btn label={scanning ? 'Scanning…' : 'Scan the QR code'} disabled={scanning} onPress={() => void scan()} />
      )}
      {qrOnly && !qrScanAvailable() ? <Txt variant="p">This build has no camera scanner.</Txt> : null}
      {note ? <Txt variant="p">{note}</Txt> : null}
      {!qrOnly && <>
        <View style={{ height: 10 }} />
        <Field label="Or paste the link code" value={paste} onChangeText={setPaste} placeholder={placeholder} />
        <Btn label="Use this code" variant="ghost" disabled={!paste.trim()} onPress={() => onCode(paste.trim())} />
      </>}
    </View>
  );
}

/** Mode A — phone joins a desktop's account (Welcome › "Link to my
 * account on a computer"). */
export function LinkPhone({ onDone, embedded }: { onDone: () => void; embedded?: boolean }) {
  const nav = useNav();
  const [stage, setStage] = useState<'scan' | 'waiting' | 'pin' | 'done'>('scan');
  const [ctx, setCtx] = useState<{ uri: any; device: any; nonce: string; code: string; bundle?: any } | null>(null);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [bio, setBio] = useState<boolean | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { void biometricAvailable().then(setBio); }, []);

  // Poll for the desktop's approval once the request is sent.
  useEffect(() => {
    if (stage !== 'waiting' || !ctx) return;
    let alive = true;
    const t = setInterval(async () => {
      try {
        const bundle = await pollApproval(ctx.uri, ctx.nonce);
        if (bundle && alive) {
          setCtx({ ...ctx, bundle });
          setStage('pin');
        }
      } catch { /* host unreachable — keep polling */ }
    }, 2000);
    return () => { alive = false; clearInterval(t); };
  }, [stage, ctx]);

  const onCode = async (text: string) => {
    setErr('');
    try {
      const r = await linkRequestAddPhone(text, 'Android phone');
      setCtx({ ...r, bundle: null });
      setStage('waiting');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const finish = async () => {
    setErr('');
    if (bio === false && pin !== pin2) return setErr("PINs don't match.");
    if (bio === false && pin.length < 6) return setErr('PIN needs at least 6 characters.');
    try {
      await finishAddPhone({
        uri: ctx!.uri,
        devicePrivateKey: ctx!.device.privateKey,
        bundle: ctx!.bundle,
        deviceLabel: 'Android phone',
        pin: bio === false ? pin : undefined,
      });
      setStage('done');
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card>
      <Txt variant="h">Link this phone to your account</Txt>
      {stage === 'scan' && (
        <>
          <Txt variant="p">On the computer, open Settings › Devices › Link a phone, then scan its QR code.</Txt>
          <ScanOrPaste onCode={onCode} />
        </>
      )}
      {stage === 'waiting' && ctx && (
        <>
          <Txt variant="p">Ask whoever uses the computer to check this code matches theirs:</Txt>
          <Txt variant="code">{ctx.code.slice(0, 3)} {ctx.code.slice(3)}</Txt>
          <Txt variant="note">Waiting for approval on the computer…</Txt>
        </>
      )}
      {stage === 'pin' && (
        <>
          <Txt variant="p">Approved. {bio === false ? 'Choose a PIN for this phone:' : 'Unlock with your fingerprint to finish.'}</Txt>
          {bio === false && (
            <>
              <Field label="PIN" value={pin} onChangeText={setPin} secure />
              <Field label="Confirm PIN" value={pin2} onChangeText={setPin2} secure />
            </>
          )}
          <Btn label="Finish linking" onPress={finish} />
        </>
      )}
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      {!embedded && (
        <>
          <View style={{ height: 8 }} />
          <Btn label="Back" variant="ghost" onPress={nav.goBack} />
        </>
      )}
    </Card>
  );
}

/** Mode B — this phone holds the account; a new desktop scans its code
 * and asks to join (Settings › Devices › "Link a computer"). */
export function LinkScan({ status, onDone }: { status: AccountStatus; onDone: () => void }) {
  const nav = useNav();
  const [ctx, setCtx] = useState<{ uri: any; desktop: { deviceAddress: string; label: string }; code: string } | null>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const bio = status.protection === 'device-credential';

  const onCode = async (text: string) => {
    setErr('');
    try {
      const r = await linkRequestJoin(text);
      setCtx(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const confirm = async () => {
    setBusy(true);
    setErr('');
    try {
      await linkConfirmJoin({ uri: ctx!.uri, desktop: ctx!.desktop, pin: bio ? undefined : pin });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Txt variant="h">Link a computer</Txt>
      {!ctx ? (
        <>
          <Txt variant="p">On the new computer, choose "Link to my account on my phone", then scan its QR code.</Txt>
          <ScanOrPaste onCode={onCode} />
        </>
      ) : (
        <>
          <Txt variant="p"><Txt variant="p" style={{ fontWeight: '700', marginBottom: 0 }}>{ctx.desktop.label}</Txt> wants to join your account.</Txt>
          <Txt variant="p">Check this code matches the one on the computer:</Txt>
          <Txt variant="code">{ctx.code.slice(0, 3)} {ctx.code.slice(3)}</Txt>
          {!bio && <Field label="Confirm with your PIN" value={pin} onChangeText={setPin} secure />}
          <Btn label={busy ? 'Linking…' : `Approve ${ctx.desktop.label}`} onPress={confirm} disabled={busy || (!bio && pin.length < 6)} />
        </>
      )}
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      <View style={{ height: 8 }} />
      <Btn label="Back" variant="ghost" onPress={nav.goBack} />
    </Card>
  );
}
