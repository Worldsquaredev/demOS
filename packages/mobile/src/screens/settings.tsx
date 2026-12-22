/**
 * Settings tab — This device / Devices / Backup, extracted from
 * App.tsx Settings; the DID/network detail moved to the Network screen.
 */
import { helpFor } from '../vendor/core/help/content';
import { resetTours } from '../tour';
import React, { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Share, Text, TouchableOpacity, View } from 'react-native';
import {
  listDevices, lock, revokeDevice, type AccountStatus,
} from '../node/account';
import { addConnectionLink, connectionLinkText, getNetworkSupport, setNetworkSupport, getStatus, getRendezvousSettings, listCandidates, setPeerUrl, setRendezvousEnabled, writeTestNote, type NodeStatus } from '../node/node';
import {
  applyUpdate, checkForUpdates, currentAppVersion,
  fetchKit, isKitServeEnabled, kitServingAvailable, kitServeStatus, localKitSummary,
  setKitServeEnabled, shareAppToNearbyPhone, type FetchKitResult,
} from '../node/kit';
import { applyOnlineUpdate, runManualOnlineCheck } from '../node/online-update';
import { isOnCellular } from '../node/deadlines';
import {
  mergedResultLine, nearbyOutcomeOf, onlineOutcomeOf, runMergedUpdateCheck,
  type MergedUpdateResult,
} from '../node/update-check';
import { Card, Btn, Field, Txt, ListRow, Toggle, CollapsibleCards } from '../ui';
import { useNav, Icon } from '../nav';
import { useTheme, useThemePreference, setThemePreference, type ThemePreference } from '../theme';
import { backgroundAvailable, isBackgroundEnabled, openAppSettings, openSyncNoticeSettings, setBackgroundEnabled } from '../node/background';
import { ScanOrPaste } from './link';
import {
  checkPairedPresence, createPairedPresenceRequest, forgetPairedPresence, hasPairedPresence, pairedPresenceAvailable, savePairedPresence,
} from '../node/paired-presence';

import { NOTICE_TEXT } from '../notices.generated';
import { COPYRIGHT_LINE, LICENSE_URL, WARRANTY_NOTICE, sourceUrl } from '../vendor/core/source';
import { CHARTER_SECTIONS, CHARTER_VERSION } from '../charter';

import { getMutedCommunities, setCommunityMuted, getNotificationPreferences, setNotificationPreferences, getUseMobileData, setUseMobileData, getAutoUpdateCheck, setAutoUpdateCheck, getUpdateOnMobileData, setUpdateOnMobileData, getLastOnlineCheck, DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences, type LastOnlineCheck } from '../node/api/mutes';
import { listCommunities } from '../node/api';

const THEME_OPTIONS: { key: ThemePreference; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];

function AppearanceCard() {
  useTheme();
  const pref = useThemePreference();
  const choose = (p: ThemePreference) => { void setThemePreference(p); };
  return <Card>
    <Txt variant="h">Appearance</Txt>
    <Txt variant="note">&quot;System&quot; follows your phone&apos;s light/dark setting. This choice stays on this device.</Txt>
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {THEME_OPTIONS.map(o => (
        <Btn key={o.key} label={o.label} variant={pref === o.key ? 'primary' : 'secondary'}
          style={{ flex: 1 }} onPress={() => choose(o.key)} />
      ))}
    </View>
  </Card>;
}

/** Moved off Home: the on/off control plus the honest limits, kept compact. */
function BackgroundSyncCard({ startupError }: { startupError?: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    void isBackgroundEnabled().then(setEnabled).catch(e => setErr(String(e)));
  }, []);
  if (Platform.OS !== 'android') return null;
  const toggle = async (next: boolean) => {
    setBusy(true); setErr('');
    try { await setBackgroundEnabled(next); setEnabled(next); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const warning = err || (enabled ? startupError : '');
  return <Card>
    <Txt variant="h">Background sync</Txt>
    <Txt variant="note">
      Helps your node pull records while demOS is off screen and its process remains alive.
      Android can stop it, so this saved preference is not proof that syncing is running.
    </Txt>
    <Toggle
      label="Run in the background"
      value={enabled ?? true}
      disabled={busy || enabled === null || !backgroundAvailable}
      onChange={(v) => void toggle(v)}
      hint={enabled
        ? 'Preference on. Android’s background limits still apply.'
        : 'Off. Your node only syncs while demOS is open.'}
    />
    <Txt variant="note">
      Android requires a quiet notice while demOS syncs in the background. You can hide it:
      syncing continues. Android limits background sync to about 6 hours a day and
      can still stop it — opening demOS restores it; after a reboot you must open demOS again.
      It supports the node only, not mobile anonymous-vote duties.
    </Txt>
    {backgroundAvailable && !!enabled && <Btn label="Hide the background-sync notice" variant="secondary" disabled={busy} onPress={() => {
      void openSyncNoticeSettings().catch(e => setErr(e instanceof Error ? e.message : String(e)));
    }} />}
    {!backgroundAvailable && <Txt variant="warn">Background sync needs an Android build with the demOS background module.</Txt>}
    {!!warning && <Txt variant="err" accessibilityLiveRegion="assertive">{warning}</Txt>}
    {!!warning && enabled && backgroundAvailable && <Btn label="Open Android settings" variant="secondary" disabled={busy} onPress={() => {
      void Linking.openSettings().catch(e => setErr(e instanceof Error ? e.message : String(e)));
    }} />}
  </Card>;
}

/** "Use mobile data" device preference — the metered-network gate. */
function NetworkUseCard() {
  const [allowed, setAllowed] = useState<boolean>(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    void getUseMobileData().then(setAllowed).catch(() => {});
  }, []);
  return <Card>
    <Txt variant="h">Network use</Txt>
    <Toggle
      label="Use mobile data"
      value={allowed}
      onChange={(v) => {
        setAllowed(v);
        void setUseMobileData(v).catch(e => setErr(e instanceof Error ? e.message : String(e)));
      }}
      hint="When off, demOS only syncs, relays and sends answers over Wi-Fi. It picks up again on Wi-Fi."
    />
    <Btn label="Android data settings" variant="ghost" onPress={() => {
      void openAppSettings().catch(e => setErr(e instanceof Error ? e.message : String(e)));
    }} />
    <Txt variant="note">Android's own Background data and Data Saver settings also apply.</Txt>
    {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
  </Card>;
}

function RendezvousCard() {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getRendezvousSettings>> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void getRendezvousSettings().then(setSettings).catch(() => setError('Could not load this setting.'));
  }, []);
  const save = async (enabled: boolean) => {
    setSaving(true);
    setError('');
    try {
      await setRendezvousEnabled(enabled);
      setSettings(await getRendezvousSettings());
    } catch { setError('Could not save this setting. Please try again.'); }
    finally { setSaving(false); }
  };
  return <Card>
    <Txt variant="h">Rendezvous nodes</Txt>
    {settings && <>
      <Toggle label="Use rendezvous nodes to find peers" value={settings.enabled} disabled={saving}
        onChange={enabled => { void save(enabled); }}
        hint="On by default. Turning it off stops lookups, not sync with peers already found." />
      {!settings.available && <Txt variant="note">No rendezvous nodes are configured in this build.</Txt>}
    </>}
    {!!error && <Txt variant="err" accessibilityLiveRegion="assertive">{error}</Txt>}
  </Card>;
}

function NotificationsCard() {
  const [muted, setMuted] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  useEffect(() => {
    void getMutedCommunities().then(setMuted);
    void getNotificationPreferences().then(setPreferences);
    void listCommunities().then(cs => setNames(Object.fromEntries(cs.map(c => [c.id, c.name])))).catch(() => {});
  }, []);
  const labels: Record<keyof NotificationPreferences, string> = {
    proposalUpdates: 'Proposal updates', votesClosing: 'Votes closing', moderation: 'Moderation',
  };
  return <Card>
    <Txt variant="h">Notifications</Txt>
    <Txt variant="note">Activity preferences on this device only. No push notifications; nothing is synced.</Txt>
    {(Object.keys(labels) as Array<keyof NotificationPreferences>).map(key => <Toggle key={key} label={labels[key]} value={preferences[key]} onChange={value => {
      const next = { ...preferences, [key]: value }; setPreferences(next); void setNotificationPreferences(next);
    }} />)}
    <Txt variant="h">Muted communities</Txt>
    {muted.length === 0 && <Txt variant="note">No muted communities.</Txt>}
    {muted.map(id => <View key={id}>
      <Txt variant="p">{names[id] ?? id}</Txt>
      <Btn label={`Unmute ${names[id] ?? id}`} variant="ghost" onPress={() => { void setCommunityMuted(id, false).then(() => getMutedCommunities()).then(setMuted); }} />
    </View>)}
  </Card>;
}

export function Settings({ status, refresh, backgroundError, node }: { status: AccountStatus; refresh: () => Promise<void>; backgroundError?: string; node: NodeStatus | null }) {
  const nav = useNav();
  const t = useTheme();
  const [devices, setDevices] = useState<{ entry: { address: string; label: string; platform: string; addedAt: string }; addedSeq: number; revokedAtSeq?: number }[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => { void listDevices().then(setDevices).catch(() => {}); }, []);

  const revoke = (address: string, label: string) => {
    Alert.alert('Revoke device', `Revoke "${label}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeDevice(address);
            setDevices(await listDevices());
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  };

  return (
    // Owner, 2026-12-21: every section starts collapsed to its title bar.
    <CollapsibleCards.Provider value={true}><View>
      <Card>
        <ListRow title="Your profile" meta={status.displayName} onPress={() => nav.navigate('profile')} />
        <Txt variant="h">This device</Txt>
        <Txt variant="p" selectable>Account: {status.accountId}</Txt>
        <Txt variant="p">Device name: {status.deviceLabel}</Txt>
        <Txt variant="p">Protection: {status.protection === 'device-credential' ? 'fingerprint or screen lock' : 'app PIN'}</Txt>
        <ListRow
          icon={<Icon name="clock" color={t.accentForeground} size={20} />}
          title="Network"
          meta={`Peer: ${node?.peer ?? 'not configured'} · ${connectivityLabel(node?.connectivity)} · ${node?.recordCount ?? '…'} records`}
          onPress={() => nav.navigate('network')}
        />
        <Btn label="Lock now" onPress={() => { lock(); void refresh(); }} />
        <Txt variant="p">
          While demOS is locked, this device keeps syncing and relaying, and keeps doing its share
          of voting work: handing out voting tokens, confirming which ballots arrived and helping
          count results. It uses a separate duty key for this. The duty key cannot vote for you,
          post, read private groups or change your account. Someone using your unlocked phone could
          make this device do that voting work, but nothing in your name.
        </Txt>
      </Card>
      <Card>
        <Txt variant="h">Devices</Txt>
        {devices.map((d) => (
          <View key={d.entry.address} style={{ marginBottom: 8 }}>
            <Txt variant="p">
              {d.entry.label} · {d.entry.platform} · added {new Date(d.entry.addedAt).toLocaleDateString()}
              {d.revokedAtSeq !== undefined ? ' · revoked' : ''}
            </Txt>
            {d.revokedAtSeq === undefined && d.entry.address !== status.accountId && (
              <Btn label="Revoke" variant="danger" onPress={() => revoke(d.entry.address, d.entry.label)} />
            )}
          </View>
        ))}
        {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
        <View style={{ height: 8 }} />
        <Btn label="Link a computer" variant="ghost" onPress={() => nav.navigate('link-scan')} />
      </Card>
      {pairedPresenceAvailable && <PairedPresenceCard />}
      <Card>
        <Txt variant="h">Transparency</Txt>
        <ListRow title="Help & tips" meta="Accounts, communities, voting and recovery" onPress={() => nav.navigate('help')} />
        <ListRow title="The Charter" meta={`Read Charter ${CHARTER_VERSION}`} onPress={() => nav.navigate('charter')} />
        <ListRow
          icon={<Icon name="shield" color={t.accentForeground} size={20} />}
          title="Moderation ledger"
          meta="Every report and its outcome — in the open"
          onPress={() => nav.navigate('moderation-ledger')}
        />
        <ListRow
          icon={<Icon name="file" color={t.accentForeground} size={20} />}
          title="About, license and source"
          meta="Free software under the GNU AGPL, with third-party notices"
          onPress={() => nav.navigate('notices')}
        />
        <ListRow
          icon={<Icon name="bug" color={t.accentForeground} size={20} />}
          title="Report a problem"
          meta="Email a diagnostic report to the team"
          onPress={() => nav.navigate('bug-report')}
        />
      </Card>
      <AppearanceCard />
      <NotificationsCard />
      <ShareKitCard />
      <Card>
        <Txt variant="h">Backup</Txt>
        <Txt variant="p">Last saved: {status.backupSavedAt ? new Date(status.backupSavedAt).toLocaleString() : 'never'}</Txt>
        <Txt variant="note">A new backup replaces earlier ones — older backups stop working.</Txt>
        <Btn label="Save a new backup" variant="ghost" onPress={() => nav.navigate('backup')} />
      </Card>
      <NetworkUseCard />
      <RendezvousCard />
      <SupportNetworkCard />
      <BackgroundSyncCard startupError={backgroundError} />
    </View></CollapsibleCards.Provider>
  );
}

function PairedPresenceCard() {
  const [paired, setPaired] = useState(false);
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [request, setRequest] = useState('');
  useEffect(() => { void hasPairedPresence().then(setPaired).catch(() => {}); }, []);
  useEffect(() => {
    if (!request) return;
    const timer = setTimeout(() => setRequest(''), 5 * 60_000);
    return () => clearTimeout(timer);
  }, [request]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    try { await action(); } catch { setMessage('Could not change paired discovery.'); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <Txt variant="h">Paired discovery</Txt>
      <Txt variant="p">Check whether your locked PC is nearby on home Wi-Fi. No data is synced by this check.</Txt>
      {paired && <Txt variant="note">Status: paired with a PC.</Txt>}
      {!scan && <>
        <Btn label="Create setup code" disabled={busy} onPress={() => void run(async () => {
          setRequest(await createPairedPresenceRequest());
        })} />
        {!!request && <>
          <Txt variant="note">Copy this code into your linked PC’s Paired discovery settings. It expires in five minutes.</Txt>
          <Txt variant="note" selectable>{request}</Txt>
        </>}
        <Btn label={paired ? 'Scan a new PC code' : 'Scan code from linked PC'} disabled={busy}
          onPress={() => { setMessage(''); setScan(true); }} />
      </>}
      {scan && <>
        <ScanOrPaste qrOnly onCode={code => {
          setScan(false);
          void run(async () => {
            await savePairedPresence(code);
            setRequest('');
            setPaired(true);
            setMessage('Paired with your PC. Tap "Check for my locked PC" to try it.');
          });
        }} />
        <Btn label="Cancel" variant="ghost" onPress={() => setScan(false)} />
      </>}
      {paired && !scan && <>
        <Btn label="Check for my locked PC" disabled={busy} onPress={() => void run(async () => {
          setMessage(await checkPairedPresence() ? 'Your PC is nearby. demOS on it is still locked.'
            : 'No locked PC confirmed. Your PC only answers while demOS on it is locked, and only on the same home Wi-Fi. If it is locked and nearby, scan a new code (its address may have changed).');
        })} />
        <Btn label="Forget this PC" variant="ghost" disabled={busy} onPress={() => void run(async () => {
          await forgetPairedPresence();
          setPaired(false);
          setMessage('This phone no longer checks for that PC.');
        })} />
      </>}
      {!!message && <Txt variant="note" accessibilityLiveRegion="polite">{message}</Txt>}
    </Card>
  );
}

/** M7b: hand the app to nearby devices. Serving is LAN-only and stops when
 *  demOS is closed; receivers verify the signed manifest + checksums. */
function ShareKitCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [status, setStatus] = useState<{ running: boolean; port: number; files: string[] } | null>(null);
  const [kit, setKit] = useState<{ file: string; version?: string }[]>([]);
  const [origin, setOrigin] = useState('');
  const [result, setResult] = useState<FetchKitResult | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void kitServeStatus().then((s) => setStatus({ running: s.running, port: s.port, files: s.files })).catch(() => {});
    void localKitSummary().then(setKit).catch(() => {});
  };
  useEffect(() => {
    void isKitServeEnabled().then(setEnabled).catch(() => setEnabled(false));
    refresh();
    void getAutoUpdateCheck().then(setAutoOnline).catch(() => {});
    void getUpdateOnMobileData().then(setUpdateMobile).catch(() => {});
    void getLastOnlineCheck(currentAppVersion()).then(setLastOnline).catch(() => {});
  }, []);

  const toggle = async (next: boolean) => {
    try { await setKitServeEnabled(next); setEnabled(next); refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const pull = async () => {
    setBusy(true); setErr(''); setResult(null);
    try { setResult(await fetchKit(origin.trim())); refresh(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  // M7d: the merged check runs GitHub first, then the M7c LAN fallback —
  // all on demand (checks never run in the background from this button).
  // M7d: one "Check for updates" — online first, nearby devices as fallback.
  const [merged, setMerged] = useState<MergedUpdateResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [autoOnline, setAutoOnline] = useState(true);
  const [updateMobile, setUpdateMobile] = useState(false);
  const [lastOnline, setLastOnline] = useState<LastOnlineCheck | null>(null);
  const runCheck = async () => {
    setChecking(true); setErr('');
    try {
      setMerged(await runMergedUpdateCheck({
        checkOnline: async () => onlineOutcomeOf(await runManualOnlineCheck(), currentAppVersion()),
        checkNearby: async () => {
          try { return nearbyOutcomeOf(await checkForUpdates(listCandidates())); }
          catch { return nearbyOutcomeOf(null); }
        },
      }));
      setLastOnline(await getLastOnlineCheck(currentAppVersion()));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setChecking(false); }
  };
  const install = (offer: { version: string; origin: string; signer?: string }) => {
    Alert.alert(
      'Install update',
      `Install version ${offer.version} from ${offer.origin}? Your data is kept.` +
        (offer.signer === 'development' ? ' (development signature)' : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Install',
          onPress: async () => {
            setInstalling(true); setErr('');
            try {
              const r = await applyUpdate(offer.origin);
              if (!r.ok) setErr(`Update not installed: ${r.reason}.`);
              // On ok the Android installer takes over — its dialog is the
              // second confirmation.
            } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
            finally { setInstalling(false); }
          },
        },
      ],
    );
  };

  const installOnline = (offer: { version: string; size: number; url: string; sha256: string; releaseId: string }) => {
    const mb = (offer.size / (1024 * 1024)).toFixed(0);
    Alert.alert(
      'Install update',
      `Download and install demOS ${offer.version}? This downloads about ${mb} MB` +
        `${isOnCellular() ? ' over mobile data' : ''}. The Android installer opens to confirm — your data is kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Install',
          onPress: async () => {
            setInstalling(true); setErr('');
            try {
              const r = await applyOnlineUpdate(offer);
              if (!r.ok) setErr(`Update not installed: ${r.reason}.`);
            } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
            finally { setInstalling(false); }
          },
        },
      ],
    );
  };

  return (
    <Card>
      <Txt variant="h">Share &amp; updates</Txt>
      <Txt variant="note">
        Other devices on the same Wi-Fi can download the app packages from this phone. It works only
        while demOS is open or running in the background, and receivers always verify the signed
        manifest and checksums before keeping anything.
      </Txt>
      {kitServingAvailable ? (
        <>
          <Toggle
            label="Share the app over this Wi-Fi"
            value={enabled ?? true}
            onChange={(v) => void toggle(v)}
            hint="On by default. Other devices on the same network can fetch the signed app packages."
          />
          <Txt variant="p">
            Sharing: {status?.running ? `live on port ${status?.port}` : 'not running'} ·{' '}
            {status?.files.length ?? 0} bundled file{(status?.files.length ?? 0) === 1 ? '' : 's'}
            {kit.length ? ` · kit: ${kit.map((k) => `${k.file} ${k.version ?? ''}`).join(', ')}` : ''}
          </Txt>
          <Btn label="Send demOS to a nearby phone" variant="ghost" onPress={() => { void shareAppToNearbyPhone().catch((e) => setErr(String(e))); }} />
        </>
      ) : (
        <Txt variant="note">Sharing the app needs an Android build with the demOS background module.</Txt>
      )}
      <View style={{ height: 8 }} />
      <Txt variant="p">This version: {merged?.current ?? currentAppVersion() ?? 'unknown'}</Txt>
      <Btn label={checking ? 'Checking…' : 'Check for updates'} variant="ghost" onPress={() => void runCheck()} />
      {merged && (
        <>
          {merged.kind === 'online' && (
            <>
              <Txt variant="p">{mergedResultLine(merged)}</Txt>
              <Btn
                label={installing ? 'Starting installer…' : `Install version ${merged.offer.version}`}
                onPress={() => installOnline(merged.offer)}
              />
            </>
          )}
          {merged.kind === 'nearby' && (
            <>
              {merged.updates.map((u) => (
                <View key={u.platform}>
                  <Txt variant="p">
                    Version {u.version} available from {u.origin}
                    {u.signer === 'development' ? ' (development signature)' : ''}
                  </Txt>
                  <Btn
                    label={installing ? 'Starting installer…' : `Install version ${u.version}`}
                    onPress={() => install(u)}
                  />
                </View>
              ))}
              {merged.errorCount > 0 && (
                <Txt variant="note">
                  Skipped {merged.errorCount} device{merged.errorCount === 1 ? '' : 's'} (unreachable or unverified).
                </Txt>
              )}
            </>
          )}
          {merged.kind === 'latest' && <Txt variant="note">{mergedResultLine(merged)}</Txt>}
          {merged.kind === 'unreachable' && <Txt variant="err" accessibilityLiveRegion="assertive">{mergedResultLine(merged)}</Txt>}
          {!!merged.note && <Txt variant="note">{merged.note}</Txt>}
        </>
      )}
      <Toggle
        label="Check for and download updates automatically"
        value={autoOnline}
        onChange={(v) => { setAutoOnline(v); void setAutoUpdateCheck(v); }}
      />
      <Txt variant="note">
        demOS checks GitHub every day at 9:00, or as soon as it next runs, and downloads new versions in the
        background. You choose when to install. GitHub (github.com) sees your IP address.
      </Txt>
      {autoOnline && <>
        <Toggle
          label="Also download updates on mobile data"
          value={updateMobile}
          onChange={(v) => { setUpdateMobile(v); void setUpdateOnMobileData(v); }}
        />
        <Txt variant="note">
          Off by default: an update is the whole app, often more than 100 MB, so it waits until you are on
          Wi-Fi. You can still install right away from here; demOS tells you it will use mobile data.
        </Txt>
      </>}
      {lastOnline && (
        <Txt variant="note">
          Last checked {new Date(lastOnline.checkedAt).toLocaleString()} —{' '}
          {lastOnline.available ? `demOS ${lastOnline.available.version} is available.` : 'no update found.'}
        </Txt>
      )}
      {merged?.kind !== 'online' && lastOnline?.available && (
        <Btn
          label={installing ? 'Starting installer…' : `Install version ${lastOnline.available.version}`}
          onPress={() => installOnline(lastOnline.available!)}
        />
      )}
      <Field label="Fetch the kit from a device" value={origin} onChangeText={setOrigin} placeholder="http://192.168.1.20:43182" />
      <Btn label="Fetch kit" onPress={() => void pull()} />
      {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
      {result && (
        <>
          <Txt variant="p">
            {result.ok
              ? `Fetched release ${result.releaseId} (${result.signer} signature${result.notice ? ` — ${result.notice}` : ''}).`
              : `Nothing was kept: ${result.reason}.`}
          </Txt>
          {result.packages.map((p) => (
            <Txt key={p.platform} variant="note">
              {p.platform}: {p.ok ? `kept version ${p.version}` : `rejected (${p.reason})`}
            </Txt>
          ))}
        </>
      )}
    </Card>
  );
}

export function CharterScreen() {
  return <View>
    <Txt variant="h">The demOS Charter {CHARTER_VERSION}</Txt>
    {CHARTER_SECTIONS.map(section => <Card key={section.title}>
      <Txt variant="h2">{section.title}</Txt>
      {section.paragraphs.map((paragraph, i) => <Txt key={i} variant="p" selectable>{paragraph}</Txt>)}
    </Card>)}
  </View>;
}

/** Help & tips (owner, 2026-12-21): the shared plain-language library
 *  (vendor/core/help/content.ts), one collapsed question per row. */
export function HelpScreen() {
  const nav = useNav();
  const [open, setOpen] = useState<string | null>(null);
  const [replayed, setReplayed] = useState(false);
  return <View>
    <Txt variant="h">Help & tips</Txt>
    <Txt variant="note">Answers to the questions people ask most, in plain words. Tap a question to open it.</Txt>
    {helpFor('phone').map((topic) => <Card key={topic.id}>
      <Txt variant="h2" accessibilityRole="header">{topic.title}</Txt>
      <Txt variant="note">{topic.summary}</Txt>
      {topic.items.map((item) => {
        const key = `${topic.id}/${item.id}`;
        const expanded = open === key;
        return <View key={key}>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={item.q}
            onPress={() => setOpen(expanded ? null : key)} style={{ minHeight: 44, justifyContent: 'center', paddingVertical: 6 }}>
            <Txt variant="p" style={{ marginBottom: 0, fontWeight: '600' }}>{`${expanded ? '\u25BE' : '\u25B8'} ${item.q}`}</Txt>
          </TouchableOpacity>
          {expanded && <View style={{ paddingLeft: 16, paddingBottom: 6 }}>
            {item.a.map((para) => {
              // Glossary lines read "Term: meaning" — the term in bold, with space between lines.
              const cut = topic.id === 'words' ? para.indexOf(': ') : -1;
              return cut > 0
                ? <Txt key={para} variant="p" style={{ marginBottom: 16 }}><Text style={{ fontWeight: '700' }}>{para.slice(0, cut)}</Text>{para.slice(cut)}</Txt>
                : <Txt key={para} variant="p">{para}</Txt>;
            })}
          </View>}
        </View>;
      })}
      {topic.id === 'start' && <>
        <Btn label="Show the tours again" variant="secondary" onPress={() => { void resetTours().then(() => setReplayed(true)); }} />
        {replayed && <Txt variant="note" accessibilityLiveRegion="polite">The tours start again as you open each part of demOS.</Txt>}
      </>}
      {topic.id === 'devices' && <Btn label="Save a backup" variant="secondary" onPress={() => nav.navigate('backup')} />}
      {topic.id === 'connection' && <Btn label="Network details" variant="ghost" onPress={() => nav.navigate('network')} />}
      {topic.id === 'problem' && <Btn label="Report a problem" variant="secondary" onPress={() => nav.navigate('bug-report')} />}
    </Card>)}
    <ListRow title="Read the Charter" onPress={() => nav.navigate('charter')} />
  </View>;
}

/** About and notices screen (pushed route). The legal notice and source
 *  link meet AGPL-3.0 section 5(d); below them is the same generated
 *  NOTICE.txt (license text included) the web app serves at /NOTICE.txt and
 *  the share kits carry (M7a). */
export function Notices() {
  const version = currentAppVersion();
  const url = sourceUrl(version);
  return (
    <View>
      <Card>
        <Txt variant="h2">About demOS</Txt>
        <Txt variant="p">demOS {version ?? '(version unknown)'}</Txt>
        <Txt variant="p">{COPYRIGHT_LINE}</Txt>
        <Txt variant="p">{WARRANTY_NOTICE}</Txt>
        <Txt variant="p" selectable>Source code of this version: {url}</Txt>
        <Btn label="Open the source code" variant="secondary" onPress={() => { void Linking.openURL(url).catch(() => {}); }} />
        <Btn label="Read the license" variant="ghost" onPress={() => { void Linking.openURL(LICENSE_URL).catch(() => {}); }} />
      </Card>
      <Card>
        <Txt variant="p" selectable>{NOTICE_TEXT}</Txt>
      </Card>
    </View>
  );
}

function connectivityLabel(connectivity: NodeStatus['connectivity'] | undefined): string {
  if (connectivity === 'waiting-for-wifi') return 'Waiting for Wi-Fi';
  if (connectivity === 'mobile-data-off') return 'Mobile data off';
  if (connectivity === 'unreachable-or-rejected') return 'Not reached';
  return connectivity ?? '—';
}

/** Network screen (pushed route) — peer config, DID, record count,
 *  connectivity, last sync, developer test record. Copy preserved. */
export function Network({ node, status }: { node: NodeStatus | null; status: AccountStatus }) {
  const [peer, setPeer] = useState(node?.peer ?? '');
  const [msg, setMsg] = useState('');
  return (
    <View>
      <Card>
        <Txt variant="h">Network</Txt>
        <Txt variant="p" selectable>Device DID: {node?.did ?? '—'}</Txt>
        <Txt variant="p">Records: {node?.recordCount ?? '…'}</Txt>
        <Txt variant="p">Connectivity: {connectivityLabel(node?.connectivity)}</Txt>
        <Txt variant="p">Last sync: {node?.lastSync ?? 'never'}</Txt>
        {node?.tor ? (
          <>
            <Txt variant="p">
              Tor: {node.tor.running ? (node.tor.bootstrap >= 100 ? 'connected' : `connecting (${node.tor.bootstrap}%)`) : 'not running'}
            </Txt>
            <Txt variant="p" selectable>This device&apos;s address: {node.tor.onion ?? (node.tor.running ? 'not shared (Support the network is off)' : 'being created…')}</Txt>
            {!!node.tor.error && node.tor.bootstrap < 100 && <Txt variant="note">{node.tor.error}</Txt>}
          </>
        ) : (
          <Txt variant="note">This device can learn peer addresses, but cannot share its own sync address because it does not serve sync.</Txt>
        )}
        {!!node?.error && <Txt variant="err">{node.error}</Txt>}
        <Field label="Peer URL" value={peer} onChangeText={setPeer} placeholder="http://10.0.2.2:3150" />
        {node?.peer && (
          <Txt variant="note" style={{ marginBottom: 2 }}>
            {node.peerSource === 'auto' ? 'Set automatically' : 'Set by you'}
            {node.peerSource === 'auto' && node.connectivity === 'unreachable-or-rejected' && node.peerFailures > 0
              ? ` · Not answering (${node.peerFailures} ${node.peerFailures === 1 ? 'try' : 'tries'})`
              : ''}
          </Txt>
        )}
        {node?.lastPeerChange && (
          <Txt variant="note">
            {node.lastPeerChange.to
              ? node.lastPeerChange.from
                ? `Switched from ${node.lastPeerChange.from.replace(/^https?:\/\//, '')} to ${node.lastPeerChange.to.replace(/^https?:\/\//, '')} at ${new Date(node.lastPeerChange.at).toLocaleTimeString()}`
                : `Switched to ${node.lastPeerChange.to.replace(/^https?:\/\//, '')} at ${new Date(node.lastPeerChange.at).toLocaleTimeString()}`
              : `Stopped using ${(node.lastPeerChange.from ?? '').replace(/^https?:\/\//, '')} at ${new Date(node.lastPeerChange.at).toLocaleTimeString()}`}
          </Txt>
        )}
        <Btn label="Set peer" onPress={() => { void setPeerUrl(peer || null); }} />
        {status.unlocked && (
          <>
            <View style={{ height: 8 }} />
            <Btn
              label="Developer test record"
              variant="ghost"
              onPress={() => void writeTestNote().then(() => setMsg('Test record written and queued')).catch((e) => setMsg(String(e)))}
            />
            {!!msg && <Txt variant="note">{msg}</Txt>}
          </>
        )}
      </Card>
    </View>
  );
}

/** ADR 084: first contact between two phones anywhere. One person shares
 *  their connection link (any app); the other pastes it. After that, the
 *  group's own records carry every member's address. */
function ConnectWithSomeone({ onion }: { onion: string | null }) {
  const [link, setLink] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <View style={{ marginTop: 8 }}>
      <Txt variant="note">
        Share your connection link with someone, or paste theirs, to connect directly from any network.
        Anyone with your link can tell when this phone is online. It reveals no name, phone number or location.
      </Txt>
      {onion && (
        <Btn variant="secondary" label="Share my connection link"
          onPress={() => { void Share.share({ message: connectionLinkText(onion) }).catch(() => {}); }} />
      )}
      <Field label="Someone's connection link" value={link} onChangeText={setLink} placeholder="demos-connect:…" />
      <Btn
        variant="secondary"
        label="Connect"
        onPress={async () => {
          const added = await addConnectionLink(link);
          setMsg(added ? 'Added. demOS connects through Tor within a minute or two.' : 'That isn’t a demOS connection link from another device.');
          if (added) setLink('');
        }}
      />
      {!!msg && <Txt variant="note">{msg}</Txt>}
    </View>
  );
}

/** ADR 085: how this device helps the network, at the bottom of Settings. */
function SupportNetworkCard() {
  const [prefs, setPrefs] = useState<{ support: boolean; mobileData: boolean } | null>(null);
  const [onion, setOnion] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    void getNetworkSupport().then(setPrefs).catch(() => {});
    void getStatus().then((s) => setOnion(s.tor?.onion ?? null)).catch(() => {});
  }, []);
  const save = (next: { support?: boolean; mobileData?: boolean }) => {
    setErr('');
    void setNetworkSupport(next).then((p) => {
      setPrefs(p);
      return getStatus().then((s) => setOnion(s.tor?.onion ?? null));
    }).catch(() => setErr('Could not save this setting. Please try again.'));
  };
  if (!prefs) return null;
  return <Card>
    <Txt variant="h">Support the network</Txt>
    <Toggle
      label="Support the network"
      value={prefs.support}
      onChange={(v) => save({ support: v })}
      hint="Lets other people's devices reach this phone to sync and connect, and lets new installs start from it."
    />
    <Txt variant="note">
      demOS has no central server: devices like this one carry the network. When this is on, other people&apos;s
      devices can reach this phone through Tor to sync and to find one another, and new installs may start from it.
      Its address reveals nothing about who you are. Turning it off saves some battery and data; your own syncing
      continues either way.
    </Txt>
    <Toggle
      label="Also on mobile data"
      value={prefs.mobileData}
      disabled={!prefs.support}
      onChange={(v) => save({ mobileData: v })}
      hint="Supports the network on mobile data too, not only on Wi-Fi."
    />
    <Txt variant="note">
      Supporting the network uses a little data. Turn this off to support it only on Wi-Fi.
    </Txt>
    <Txt variant="p">Your connection link</Txt>
    {prefs.support
      ? <ConnectWithSomeone onion={onion} />
      : <Txt variant="note">Turn on Support the network so people you share your link with can reach this phone.</Txt>}
    {!!err && <Txt variant="err" accessibilityLiveRegion="assertive">{err}</Txt>}
  </Card>;
}
