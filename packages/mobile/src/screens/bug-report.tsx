/**
 * Settings → Transparency → "Report a problem". Builds a diagnostic bundle
 * the user previews and then hands off to their email app as a draft —
 * there is no central demOS server to receive reports. The preview shows
 * exactly what goes into the email; nothing leaves the device on its own.
 */
import React, { useMemo, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import type { NodeStatus } from '../node/node';
import type { AccountStatus } from '../node/account';
import { currentAppVersion } from '../node/kit';
import { getLogTail } from '../node/report-log';
import { fitReportForEmail, REPORT_EMAIL } from '../node/report-email';
import { Btn, Card, Field, Txt, Toggle } from '../ui';

export function BugReportScreen({ node, status }: { node: NodeStatus | null; status: AccountStatus }) {
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [incSys, setIncSys] = useState(true);
  const [incLog, setIncLog] = useState(true);
  const [err, setErr] = useState('');

  const { json, mailto } = useMemo(() => {
    const bundle: Record<string, unknown> = {
      kind: 'demos-bug-report', version: 1, surface: 'android-app',
      description: description.trim() || '(empty)',
      contact: contact.trim() || null,
    };
    if (incSys) {
      bundle.system = {
        collectedAt: new Date().toISOString(),
        appVersion: currentAppVersion() ?? 'unknown',
        os: `${Platform.OS} ${Platform.Version}`,
        deviceDid: node?.did ?? 'unavailable',
        records: node?.recordCount ?? 'unavailable',
        connectivity: node?.connectivity ?? 'unavailable',
        lastSync: node?.lastSync ?? 'never',
        accountLocked: !status.unlocked,
      };
    }
    if (incLog) bundle.logTail = getLogTail() || '(no messages captured this session)';
    return fitReportForEmail(bundle);
  }, [description, contact, incSys, incLog, node, status.unlocked]);

  return (
    <View>
      <Card>
        <Txt variant="h">Report a problem</Txt>
        <Txt variant="note">
          Describe what went wrong and choose what to attach. The preview shows exactly what goes
          into the email. Nothing is sent until you send it from your email app.
        </Txt>
        <Field
          label="What happened?"
          value={description}
          onChangeText={setDescription}
          placeholder="What you did, what you expected, what happened instead."
          multiline
        />
        <Field
          label="Contact (optional)"
          value={contact}
          onChangeText={setContact}
          keyboardType="email-address"
          placeholder="Email if you want a follow-up"
        />
        <Toggle
          label="Version, platform & node status"
          value={incSys}
          onChange={setIncSys}
          hint="App version, Android version, device DID, record count, connectivity, last sync."
        />
        <Toggle
          label="Recent errors & warnings from this session"
          value={incLog}
          onChange={setIncLog}
          hint="In-memory only — nothing is stored or sent automatically."
        />
      </Card>
      <Card>
        <Txt variant="h">Preview: exactly what goes into the email</Txt>
        <Txt variant="note" selectable>{json}</Txt>
        <View style={{ height: 8 }} />
        <Btn
          label="Open email draft"
          onPress={() => {
            setErr('');
            void Linking.openURL(mailto).catch(() =>
              setErr(`No email app opened. Long-press the preview to copy it, then send it to ${REPORT_EMAIL}.`));
          }}
        />
        {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      </Card>
    </View>
  );
}
