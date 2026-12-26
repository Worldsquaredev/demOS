/**
 * demOS mobile — M5a app shell.
 * Gate flow (Welcome → Charter → Save a backup; Unlock on reopen) sits outside the tab
 * navigator; once unlocked, the shell shows Home / Communities /
 * Settings tabs plus pushed routes (community, proposal, vote,
 * network, link-*, backup). Design system: src/theme.ts + src/ui.tsx;
 * navigation: src/nav.tsx; product data: src/node/api.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { noteLaunch } from './node/whats-new';
import { ActivityIndicator, AppState, Linking, Modal, ScrollView, StatusBar, View } from 'react-native';
import { useFonts } from 'expo-font';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { restoreBackgroundSync } from './node/background';
import { createRelockGate } from './relock';
import { syncKitServing } from './node/kit';
import { maybeAutoUpdate } from './node/online-update';
import { receiveInviteLink } from './node/invites';
import { TourProvider, TourStart } from './tour';
import {
  getAccountStatus, lock, type AccountStatus,
} from './node/account';
import { getStatus, onServiceTick, onStatusChange, type NodeStatus } from './node/node';
import { useTheme, dark } from './theme';
import { setFontsReady, Screen, Txt, Card, Btn } from './ui';
import { accountGate, type Gate, hasCharterAck, hasBackupSkipAck, acknowledgeBackupRisk, needsBackupPrompt,
  backupBannerSnoozedUntil, snoozeBackupBanner, showBackupBanner } from './onboarding';
import { NavigatorProvider, useNav, TabBar, FadeIn, ScreenHeader } from './nav';
import { Welcome, CharterGate, BackupFlow, Unlock, BrandHeader } from './screens/account';
import { Home, BrowseScreen } from './screens/home';
import { Settings, Network, Notices, HelpScreen, CharterScreen } from './screens/settings';
import { HistoryScreen } from './screens/history';
import { LinkPhone, LinkScan } from './screens/link';
import { Communities } from './screens/communities';
import { CommunityScreen } from './screens/community';
import { ProposalScreen } from './screens/proposal';
import { ProposalComposeScreen } from './screens/proposal-compose';
import { ProposalVersionsScreen } from './screens/proposal-versions';
import { VoteScreen, PollComposeScreen } from './screens/vote';
import { GpollScreen } from './screens/gpoll';
import { ElectionComposeScreen } from './screens/elections';
import { ProfileScreen, CommunitySettingsScreen, ResourcesScreen } from './screens/workspace';
import { GovernanceScreen } from './screens/governance';
import { DeliveryScreen } from './screens/delivery';
import { ReportScreen, ModerationLedgerScreen } from './screens/moderation';
import { BugReportScreen } from './screens/bug-report';
import { installReportLogCapture } from './node/report-log';

installReportLogCapture();

const PUSHED_TITLES: Record<string, string> = {
  community: 'Community',
  profile: 'Your profile',
  'community-settings': 'Community settings',
  'community-governance': 'Ways to decide',
  'community-resources': 'Community records',
  'community-delivery': 'Institutions & submissions',
  proposal: 'Proposal',
  'compose-proposal': 'New proposal',
  'edit-proposal': 'Edit proposal',
  'proposal-versions': 'Revision history',
  vote: 'Vote',
  gpoll: 'Poll',
  'compose-poll': 'New poll',
  'compose-election': 'New election',
  network: 'Network',
  'link-scan': 'Link a computer',
  backup: 'Back up',
  report: 'Report',
  'moderation-ledger': 'Moderation ledger',
  notices: 'About',
  help: 'Help & tips',
  charter: 'The Charter',
  'bug-report': 'Report a problem',
  browse: 'Your communities’ content',
};

function Pushed({ name, params, status, node, refresh }: {
  name: string; params?: Record<string, unknown>;
  status: AccountStatus; node: NodeStatus | null; refresh: () => Promise<void>;
}) {
  const nav = useNav();
  const body = (() => {
    switch (name) {
      case 'browse': return <BrowseScreen kind={params?.kind === 'elections' ? 'elections' : params?.kind === 'polls' ? 'polls' : 'proposals'} />;
      case 'community': return <CommunityScreen id={String(params?.id)} />;
      case 'profile': return <ProfileScreen refresh={refresh} />;
      case 'community-delivery': return <DeliveryScreen communityId={String(params?.communityId)} sourceType={params?.sourceType ? String(params.sourceType) : undefined} sourceId={params?.sourceId ? String(params.sourceId) : undefined} />;
      case 'community-settings': return <CommunitySettingsScreen communityId={String(params?.communityId)} />;
      case 'community-governance': return <GovernanceScreen communityId={String(params?.communityId)} />;
      case 'community-resources': return <ResourcesScreen communityId={String(params?.communityId)} kind={params?.kind === 'event' ? 'event' : 'document'} />;
      case 'proposal': return <ProposalScreen id={String(params?.id)} />;
      case 'compose-proposal': return <ProposalComposeScreen communityId={String(params?.communityId)} reviewOf={params?.reviewOf ? String(params.reviewOf) : undefined} />;
      case 'edit-proposal': return <ProposalComposeScreen id={String(params?.id)} />;
      case 'proposal-versions': return <ProposalVersionsScreen id={String(params?.id)} />;
      case 'compose-poll': return <PollComposeScreen communityId={String(params?.communityId)} />;
      case 'compose-election': return <ElectionComposeScreen communityId={String(params?.communityId)} />;
      case 'vote': return <VoteScreen kind={params?.kind === 'election' ? 'election' : 'poll'} id={String(params?.id)} />;
      case 'gpoll': return <GpollScreen id={String(params?.id)} />;
      case 'network': return <Network node={node} status={status} />;
      case 'link-scan': return <LinkScan status={status} onDone={async () => { await refresh(); nav.goBack(); }} />;
      case 'backup': return <BackupFlow onDone={() => { void refresh(); nav.goBack(); }} />;
      case 'report': return <ReportScreen targetId={String(params?.targetId)} targetType={params?.targetType ? String(params.targetType) : undefined} />;
      case 'moderation-ledger': return <ModerationLedgerScreen />;
      case 'notices': return <Notices />;
      case 'help': return <HelpScreen />;
      case 'history': return <HistoryScreen category={params?.category ? String(params.category) : undefined} />;
      case 'charter': return <CharterScreen />;
      case 'bug-report': return <BugReportScreen node={node} status={status} />;
      default: return null;
    }
  })();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title={PUSHED_TITLES[name] ?? 'demOS'} />
      <Screen>{body}</Screen>
    </View>
  );
}

function Shell({ status, node, refresh, onBackup, backgroundError }: {
  status: AccountStatus; node: NodeStatus | null;
  refresh: () => Promise<void>; onBackup: () => void; backgroundError: string;
}) {
  const t = useTheme();
  const nav = useNav();
  const [skipAck, setSkipAck] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void hasBackupSkipAck().then(setSkipAck).catch(() => setError('Could not load backup choice.')); }, []);
  // Re-read on every route change: a skip inside the backup route snoozes
  // the banner, and the shell sees it on the way back.
  const [snoozedUntil, setSnoozedUntil] = useState<number | null>(null);
  useEffect(() => { void backupBannerSnoozedUntil().then(setSnoozedUntil).catch(() => {}); }, [nav.route]);
  const blocking = skipAck !== null && needsBackupPrompt(status.backupSavedAt, skipAck);
  const content = nav.route ? (
    <Pushed name={nav.route.name} params={nav.route.params} status={status} node={node} refresh={refresh} />
  ) : (
    <Screen>
      {nav.tab === 'home' && <Home status={status} onBackup={onBackup} />}
      {nav.tab === 'communities' && <Communities />}
      {nav.tab === 'settings' && <Settings status={status} refresh={refresh} backgroundError={backgroundError} node={node} />}
    </Screen>
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <Modal visible={skipAck === null || blocking} onRequestClose={() => {}} animationType="none">
        <Screen>
          <Card>
            <Txt variant="h">Save your backup</Txt>
            <Txt variant="p">Without a backup, losing this device may mean losing your account permanently.</Txt>
            {saving ? <BackupFlow onDone={async () => { await refresh(); setSaving(false); }} /> :
              <Btn label="Save your backup" onPress={() => setSaving(true)} disabled={skipAck === null} />}
            <Btn label="I understand the risk — skip" variant="ghost" disabled={skipAck === null} onPress={async () => {
              try {
                await acknowledgeBackupRisk(); setSkipAck(true);
                await snoozeBackupBanner(); setSnoozedUntil(await backupBannerSnoozedUntil());
              }
              catch { setError('Could not save this choice. Please try again.'); }
            }} />
            {!!error && <Txt variant="err" accessibilityLiveRegion="assertive">{error}</Txt>}
          </Card>
        </Screen>
      </Modal>
      {snoozedUntil !== null && showBackupBanner(status.backupSavedAt, snoozedUntil) && <Card>
        <Txt variant="note">Save a backup so you can recover your account if you lose this phone.</Txt>
        <Btn label="Save your backup" variant="ghost" onPress={onBackup} />
      </Card>}
      <FadeIn k={nav.route ? `route:${nav.route.name}:${JSON.stringify(nav.route.params ?? {})}` : `tab:${nav.tab}`}>
        {content}
      </FadeIn>
      <TabBar />
      {/* The first tour waits until the backup prompt is answered. */}
      <TourStart id="home" enabled={skipAck !== null && !blocking && nav.tab === 'home' && !nav.route} />
    </View>
  );
}

function Root() {
  const t = useTheme();
  const nav = useNav();
  const [gate, setGate] = useState<Gate>('loading');
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [nodeStatus, setNodeStatus] = useState<NodeStatus | null>(null);
  const [backgroundError, setBackgroundError] = useState('');
  const [setup, setSetup] = useState(false);
  const gateScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const restoreBackground = () => {
    void restoreBackgroundSync().then(() => setBackgroundError('')).catch(e => setBackgroundError(e instanceof Error ? e.message : String(e)));
    // Reapply the default-on kit-share preference while the app is alive.
    void syncKitServing();
    // M7d: online update check + background download — the daily 09:00
    // slot and retry cadences live inside maybeAutoUpdate.
    void maybeAutoUpdate();
  };

  const refresh = useCallback(async () => {
    try {
      const s = await getAccountStatus();
      setStatus(s);
      // Node status can fail while locked — never block account routing on it.
      try { setNodeStatus(await getStatus()); } catch (e) { console.warn('node status:', e); }
      const acknowledged = await hasCharterAck();
      setGate(g => accountGate(s, acknowledged, g));
    } catch (e) {
      console.error('account status:', e);
    }
  }, []);

  useEffect(() => {
    // Before any setup screen: an account already here means this version
    // arrived as an update (the "See what's new" pill on Home).
    void noteLaunch();
    void refresh();
    restoreBackground();
    const off = onStatusChange(() => void getStatus().then(setNodeStatus));
    // Re-lock after 5 minutes away; 'inactive' (screen lock) counts too.
    // The native timestamp (stamped at the OS lifecycle callback) wins
    // when present — JS AppState events may only flush on resume.
    const relockNative = requireOptionalNativeModule<{
      lastBackgroundedAt(): Promise<number | null>;
    }>('DemosBackgroundSync');
    const relock = createRelockGate(() => { lock(); void refresh(); }, 5 * 60_000, relockNative);
    const sub = AppState.addEventListener('change', (stt) => {
      if (stt === 'active') restoreBackground();
      relock(stt);
    });
    // Every minute while in the foreground — the schedule inside skips
    // sooner; the service tick keeps it alive in the background.
    const updateTimer = setInterval(() => void maybeAutoUpdate(), 60 * 1000);
    const offServiceTick = onServiceTick(() => maybeAutoUpdate());
    return () => { off(); sub.remove(); clearInterval(updateTimer); offServiceTick(); };
  }, [refresh]);

  // Invite links that open the app (ADR: web invite links, 2026-12-21): keep
  // the link, and once demOS is unlocked show it on the Communities tab.
  const [hasInvite, setHasInvite] = useState(false);
  useEffect(() => {
    void Linking.getInitialURL().then((u) => { if (receiveInviteLink(u)) setHasInvite(true); }).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => { if (receiveInviteLink(e.url)) setHasInvite(true); });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (gate === 'app' && hasInvite) { nav.setTab('communities'); setHasInvite(false); }
  }, [gate, hasInvite, nav]);

  if (gate === 'loading' || !status) {
    return (
      // a11y: the gate spinner is a live status, not a bare animation.
      <View style={{ flex: 1, backgroundColor: t.background, justifyContent: 'center' }}>
        <ActivityIndicator color={t.primary} accessibilityRole="progressbar" accessibilityLabel="Loading demOS" />
      </View>
    );
  }

  if (gate !== 'app') {
    return (
      <Screen scrollRef={gateScroll}>
        <BrandHeader />
        {gate === 'welcome' && <Welcome onDone={() => { setSetup(true); void refresh(); }} onRestored={async () => { setSetup(true); await refresh(); }} />}
        {gate === 'charter' && <CharterGate onDone={() => setGate(setup || !status.backupSavedAt ? 'backup' : 'app')} scrollRef={gateScroll} />}
        {gate === 'backup' && <BackupFlow onDone={() => { void refresh(); setGate('app'); }} />}
        {gate === 'unlock' && <Unlock status={status} onDone={async () => { await refresh(); }} />}
      </Screen>
    );
  }

  return <Shell status={status} node={nodeStatus} refresh={refresh} onBackup={() => setGate('backup')} backgroundError={backgroundError} />;
}

export default function App() {
  // Fonts never block render: ready OR a 3s timeout, whichever first.
  const [fontsLoaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
    PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
  });
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 3000);
    return () => clearTimeout(t);
  }, []);
  const ready = fontsLoaded || timedOut;
  useEffect(() => { setFontsReady(fontsLoaded); }, [fontsLoaded]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: dark.background }} />;
  return (
    <SafeAreaProvider>
      <NavigatorProvider><TourProvider>
        <Themed>
          <Root />
        </Themed>
      </TourProvider></NavigatorProvider>
    </SafeAreaProvider>
  );
}

/** Android 15 draws edge-to-edge: keep content clear of the status and gesture bars. */
function Themed({ children }: { children: React.ComponentProps<typeof SafeAreaView>['children'] }) {
  const t = useTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: t.background }}>
    <StatusBar barStyle={t.scheme === 'dark' ? 'light-content' : 'dark-content'} />
    {children}
  </SafeAreaView>;
}
