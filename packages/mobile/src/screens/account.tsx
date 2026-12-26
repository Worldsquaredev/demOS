/**
 * Account gate screens — Welcome → Charter → Backup, with Unlock on reopen.
 * G2 acknowledgments are install-local and never part of the account backup.
 */
import React, { useEffect, useState } from 'react';
import { Alert, Image, ScrollView, Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import {
  biometricAvailable, createAccount, exportBackup, markBackupSaved, restoreFromBackup,
  unlock, UnlockError, isUnrecoverableUnlockError, type AccountStatus,
} from '../node/account';
import { Card, Btn, Field, Txt, Callout, font } from '../ui';
import { useTheme, radius } from '../theme';
import { LinkPhone } from './link';
import { CHARTER_SECTIONS, CHARTER_VERSION } from '../charter';
import { acknowledgeCharter, snoozeBackupBanner } from '../onboarding';

export function CharterGate({ onDone, scrollRef }: { onDone: () => void; scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null> }) {
  const [error, setError] = useState('');
  // One Charter section per page; the acknowledgment lives on the last page.
  const [page, setPage] = useState(0);
  const last = page === CHARTER_SECTIONS.length - 1;
  const section = CHARTER_SECTIONS[page];
  const go = (p: number) => {
    setPage(p);
    scrollRef?.current?.scrollTo({ y: 0, animated: false });
  };
  return <Card>
    <Txt variant="h">The demOS Charter · {CHARTER_VERSION}</Txt>
    {page === 0 && <Txt variant="p">Read the Charter before continuing. It has {CHARTER_SECTIONS.length} sections, one per page, and the acknowledgment is on the last page. Your acknowledgment is saved only on this installation, not synced to your account. A new installation or Charter version asks again.</Txt>}
    <Txt variant="note" accessibilityLiveRegion="polite">Section {page + 1} of {CHARTER_SECTIONS.length}</Txt>
    <Txt variant="h">{section.title}</Txt>
    {section.paragraphs.map((p, i) => <Txt key={i} variant="p">{p}</Txt>)}
    {!!error && <Txt variant="err" accessibilityLiveRegion="assertive">{error}</Txt>}
    {page > 0 && <Btn label="Back" variant="secondary" onPress={() => go(page - 1)} />}
    {!last && <Btn label="Next" onPress={() => go(page + 1)} />}
    {last && <Btn label="I have read and acknowledge the demOS Charter" onPress={async () => {
      try { await acknowledgeCharter(); onDone(); }
      catch { setError('Could not save acknowledgment on this installation. Please try again.'); }
    }} />}
  </Card>;
}

export function BrandHeader({ tagline, right }: { tagline?: string; right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
      <Image
        source={require('../../assets/logo-color.png')}
        style={{ width: 34, height: 34 }}
        accessibilityLabel="demOS logo"
      />
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt variant="brand" style={{ marginBottom: 0 }}>demOS</Txt>
          <View
            accessibilityRole="text"
            accessibilityLabel="beta"
            style={{
              borderRadius: radius.full, borderWidth: 1, borderColor: t.warning,
              backgroundColor: t.brand.amber + '24', paddingHorizontal: 7, paddingVertical: 1,
            }}>
            <Text style={{ color: t.warning, fontSize: 10, fontWeight: '700', letterSpacing: 0.8, fontFamily: font.semi() }}>BETA</Text>
          </View>
        </View>
        {!!tagline && <Txt variant="note" style={{ marginBottom: 0 }}>{tagline}</Txt>}
      </View>
      {right}
    </View>
  );
}

/* ------------------------------- Welcome ------------------------------- */

export function Welcome({ onDone, onRestored }: { onDone: () => void; onRestored: () => void }) {
  const [mode, setMode] = useState<'pick' | 'create' | 'restore' | 'link'>('pick');
  const [name, setName] = useState('');
  const [device, setDevice] = useState('Android phone');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [fileText, setFileText] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState<boolean | null>(null);
  useEffect(() => { void biometricAvailable().then(setBio); }, []);

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      if (mode === 'create') {
        if (bio === false) {
          if (pin !== pin2) throw new Error("PINs don't match.");
          if (pin.length < 6) throw new Error('PIN needs at least 6 characters.');
        }
        await createAccount({ displayName: name.trim(), deviceLabel: device.trim() || 'Android phone', pin: bio === false ? pin : undefined });
        onDone();
      } else {
        if (!fileText) throw new Error('Choose a backup file first.');
        await restoreFromBackup({ fileText, passphrase: pass, deviceLabel: device.trim() || 'Android phone', pin: bio === false ? pin : undefined });
        await onRestored();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/json' });
    if (!r.canceled && r.assets[0]?.uri) {
      setFileText(await FileSystem.readAsStringAsync(r.assets[0].uri));
    }
  };

  if (mode === 'pick') {
    return (
      <Card>
        <Txt variant="h">Welcome</Txt>
        <Txt variant="p">demOS keeps your account on your devices, not on a server. No email, no password — your devices are your identity.</Txt>
        <Txt variant="p">
          {bio === null ? '' : bio
            ? 'This phone will keep your key behind your fingerprint or screen lock.'
            : 'This phone will protect your key with an app PIN.'}
        </Txt>
        <Btn label="Create account" onPress={() => setMode('create')} />
        <View style={{ height: 10 }} />
        <Btn label="Restore account" variant="ghost" onPress={() => setMode('restore')} />
        <Txt variant="link" accessibilityRole="link" onPress={() => setMode('link')}>Link to my account on a computer</Txt>
      </Card>
    );
  }
  if (mode === 'link') {
    return <LinkPhone embedded onDone={onRestored} />;
  }

  return (
    <Card>
      <Txt variant="h">{mode === 'create' ? 'Create a new account' : 'Restore from a backup'}</Txt>
      {mode === 'restore' && (
        <>
          <Btn label={fileText ? 'Backup file chosen' : 'Choose backup file'} onPress={pickFile} />
          <View style={{ height: 12 }} />
          <Field label="Backup passphrase" value={pass} onChangeText={setPass} secure />
        </>
      )}
      {mode === 'create' && (
        <>
          <Field label="Nickname" value={name} onChangeText={setName} />
          <Txt variant="note">
            Everyone in your communities sees this. Don't use your real name unless you want people
            to know it. Leave it blank for a generated name.
          </Txt>
        </>
      )}
      <Field label="Device name" value={device} onChangeText={setDevice} />
      {bio === false && (
        <>
          <Field label="PIN" value={pin} onChangeText={setPin} secure />
          {mode === 'create' && <Field label="Confirm PIN" value={pin2} onChangeText={setPin2} secure />}
          <Txt variant="note">If you lose your PIN, only a backup can recover this account.</Txt>
        </>
      )}
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      <Btn label={busy ? 'Working…' : mode === 'create' ? 'Create account' : 'Restore'} onPress={submit} disabled={busy} />
      <View style={{ height: 8 }} />
      <Btn label="Back" variant="ghost" onPress={() => setMode('pick')} />
    </Card>
  );
}

/* ------------------------------ Backup flow ------------------------------ */

export function BackupFlow({ onDone }: { onDone: () => void }) {
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileUri, setFileUri] = useState<string | null>(null);
  const skip = () => { void snoozeBackupBanner().catch(() => {}).finally(onDone); };

  const share = async (uri: string) => {
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/json' });
    else setErr(`Backup written to ${uri}`);
  };

  /** Save the backup inside the user's own files (Downloads etc.) via
   *  the Storage Access Framework — no off-device share required. */
  const saveToPhone = async (uri: string) => {
    setErr('');
    try {
      const name = uri.slice(uri.lastIndexOf('/') + 1);
      const text = await FileSystem.readAsStringAsync(uri);
      const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!perm.granted) return setErr('No folder chosen — the backup was not saved.');
      const fileUri = await FileSystem.StorageAccessFramework
        .createFileAsync(perm.directoryUri, name.replace(/\.json$/, ''), 'application/json');
      await FileSystem.writeAsStringAsync(fileUri, text);
      setErr('Backup saved to this phone.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const confirmSaved = async () => {
    setErr('');
    try {
      await markBackupSaved();
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const save = async () => {
    setErr('');
    if (pass !== pass2) return setErr("Passphrases don't match.");
    if (pass.length < 12) return setErr('Passphrase needs at least 12 characters.');
    setBusy(true);
    try {
      const text = await exportBackup(pass);
      const fileName = `demos-backup-${JSON.parse(text).accountId.slice(10, 18)}.json`;
      const uri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(uri, text);
      setFileUri(uri);
      await share(uri);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (fileUri) {
    return (
      <Card>
        <Txt variant="h">Did you save the backup file?</Txt>
        <Txt variant="p">Android can't tell demOS whether the file was saved. Confirm only once it is stored somewhere you can reach if this phone is lost.</Txt>
        {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
        <Btn label="I saved it" onPress={confirmSaved} />
        <View style={{ height: 8 }} />
        <Btn label="Save to this phone" variant="secondary" onPress={() => { void saveToPhone(fileUri); }} />
        <View style={{ height: 8 }} />
        <Btn label="Share again" variant="secondary" onPress={() => { void share(fileUri).catch(e => setErr(String(e))); }} />
        <View style={{ height: 8 }} />
        <Btn label="Skip for now" variant="ghost" onPress={skip} />
      </Card>
    );
  }

  return (
    <Card>
      <Txt variant="h">Save a backup</Txt>
      <Txt variant="p">This is the only way to get your account back if this phone is lost.</Txt>
      <Callout tone="warning">If you lose this file or its passphrase, the account can't be recovered.</Callout>
      <Field label="Backup passphrase (at least 12 characters)" value={pass} onChangeText={setPass} secure />
      <Field label="Confirm passphrase" value={pass2} onChangeText={setPass2} secure />
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      <Btn label={busy ? 'Working…' : 'Save backup'} onPress={save} disabled={busy} />
      <View style={{ height: 8 }} />
      <Btn label="Skip for now" variant="ghost" onPress={skip} />
    </Card>
  );
}

/* -------------------------------- Unlock -------------------------------- */

export function Unlock({ status, onDone }: { status: AccountStatus; onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [keyInvalid, setKeyInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const lockedUntil = status.lockedUntil && status.lockedUntil > now ? status.lockedUntil : undefined;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const bio = status.protection === 'device-credential';

  const go = async () => {
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      await unlock(bio ? undefined : pin);
      onDone();
    } catch (e) {
      setBusy(false);
      if (e instanceof UnlockError && e.code === 'locked') {
        setErr(`Locked. Try again in ${Math.ceil(((e.lockedUntil ?? 0) - Date.now()) / 1000)}s.`);
      } else if (e instanceof UnlockError && e.code === 'cancelled') {
        setErr('Authentication cancelled.');
      } else if (isUnrecoverableUnlockError(e)) {
        setKeyInvalid(true);
      } else {
        setErr('Wrong PIN.');
      }
    }
  };

  if (keyInvalid) {
    // The key is gone for good — nothing is deleted automatically.
    return (
      <Card>
        <Txt variant="h">Can't open this phone's key</Txt>
        <Txt variant="p">Your phone's security settings changed, so demOS can no longer open this phone's key.</Txt>
        <Txt variant="p">Restore from your backup, or link this phone from another of your devices.</Txt>
        <Btn label="Restore from backup" onPress={() => Alert.alert('Restore', 'Restart the app and choose Restore from a backup file on the welcome screen.')} />
        <View style={{ height: 8 }} />
        <Btn label="Link from another device" variant="ghost" onPress={() => Alert.alert('Link', 'On your other device, open Settings › Devices › Link a device and scan its code here.')} />
      </Card>
    );
  }
  return (
    <Card>
      <Txt variant="h">Unlock demOS</Txt>
      {lockedUntil ? (
        <Txt variant="warn">Too many wrong PINs. Try again in {Math.ceil((lockedUntil - now) / 1000)}s.</Txt>
      ) : bio ? (
        <>
          <Txt variant="p">This phone keeps your key behind its screen lock.</Txt>
          <Btn label={busy ? 'Unlocking…' : 'Unlock with fingerprint'} onPress={go} disabled={busy} />
        </>
      ) : (
        <>
          <Field label="PIN" value={pin} onChangeText={setPin} secure />
          <Btn label={busy ? 'Unlocking…' : 'Unlock'} onPress={go} disabled={busy} />
        </>
      )}
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
    </Card>
  );
}
