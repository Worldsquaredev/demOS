/**
 * "Updated to <version> · See what's new" (stage 5f): on Home for 7 days
 * after an actual update, until it is opened or closed.
 */
import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { closeWhatsNewPill, whatsNewToShow } from '../node/whats-new';
import { peerSyncNetwork } from '../node/deadlines';
import { Card, Txt, Btn } from '../ui';

export function WhatsNewPill() {
  const [info, setInfo] = useState<{ version: string; url: string } | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    void whatsNewToShow().then((v) => { if (live) setInfo(v); }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (!info) return null;

  const open = async () => {
    if (peerSyncNetwork() === 'offline') {
      setErr('This page needs an internet connection.');
      return;
    }
    try {
      await Linking.openURL(info.url);
    } catch {
      setErr('Could not open the browser.');
      return;
    }
    await closeWhatsNewPill();
    setInfo(null);
  };
  const close = async () => {
    await closeWhatsNewPill();
    setInfo(null);
  };

  return (
    <Card>
      <Txt variant="h">{`Updated to ${info.version}`}</Txt>
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label="See what's new" onPress={() => void open()} />
        <Btn label="Close" variant="secondary" onPress={() => void close()} />
      </View>
    </Card>
  );
}
