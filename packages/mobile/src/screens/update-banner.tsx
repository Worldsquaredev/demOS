/**
 * Home banner for an online update (M7d). "Ready to install" once the
 * scheduler staged the verified APK; "available" while it is only an
 * offer. "Later" hides only the offered version — a newer release shows
 * the banner again. Every install is confirmed by you.
 */
import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import {
  applyOnlineUpdate, onlineInstallStatus, setOnlineUpdateListener,
} from '../node/online-update';
import { dismissUpdate, getDismissedUpdate, getLastOnlineCheck, getUpdateAutoState } from '../node/api/mutes';
import { currentAppVersion } from '../node/kit';
import { Card, Txt, Btn } from '../ui';

type Offer = { version: string; size: number; url: string; sha256: string; releaseId: string };

export function OnlineUpdateBanner() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    const refresh = async () => {
      const [last, dismissed, auto] = await Promise.all([
        getLastOnlineCheck(currentAppVersion()), getDismissedUpdate(), getUpdateAutoState(),
      ]);
      const next = last?.available ?? null;
      const staged = !!(next && auto.ready && auto.ready.version === next.version && auto.ready.sha256 === next.sha256);
      // The install outlives this screen: read its state back so the
      // button stays busy, and a failure stays visible, after Home reopens.
      const status = onlineInstallStatus();
      if (live) {
        setOffer(next && next.version !== dismissed ? next : null);
        setReady(staged);
        setBusy(!!next && status.installing === next.version);
        setErr(next && status.failed?.version === next.version ? `Update not installed: ${status.failed.reason}.` : '');
      }
    };
    void refresh();
    setOnlineUpdateListener(() => void refresh());
    return () => { live = false; setOnlineUpdateListener(null); };
  }, []);

  if (!offer) return null;

  const install = () => {
    Alert.alert(
      'Install update',
      `Install demOS ${offer.version}? The Android installer opens to confirm. Your data is kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Install',
          // Busy and error come back through the update listener; on ok
          // the system installer takes over.
          onPress: () => { void applyOnlineUpdate(offer); },
        },
      ],
    );
  };

  const later = async () => {
    await dismissUpdate(offer.version);
    setOffer(null);
  };

  return (
    <Card>
      <Txt variant="h">demOS {offer.version} is {ready ? 'ready to install' : 'available'}</Txt>
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      {busy && <Txt variant="note">{ready ? 'Checking the update.' : 'Downloading and checking the update.'} This can take a few minutes.</Txt>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label={busy ? 'Installing…' : 'Install'} disabled={busy} onPress={install} />
        <Btn label="Later" variant="secondary" disabled={busy} onPress={() => void later()} />
      </View>
    </Card>
  );
}
