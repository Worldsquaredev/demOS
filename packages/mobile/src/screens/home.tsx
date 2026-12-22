/**
 * Home tab — greeting, backup reminder, and one Activity list read from
 * the on-device store: open votes that expand in place, updates about
 * your content, and new proposals by other accounts. Content refreshes
 * itself when new records land (gated on the record-store revision, so
 * empty pulls don't churn it). Account and network details live in
 * Settings → This device; the background-sync control lives there too.
 */
import { TourTarget } from '../tour';
import { HistoryStats } from './history';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { homeContent, browseCataloguePolls, type HomeContent } from '../node/api/home';
import { CONTEXT_LABEL, GLOBAL_COMMUNITY_NAME } from '../node/api';
import type { AccountStatus } from '../node/account';
import { getStatus, onStatusChange } from '../node/node';
import { watchRevision } from './watch-revision';
import { Card, Txt, ListRow, Btn, Callout, Loading, Empty, Field, StatusChip } from '../ui';
import { useNav } from '../nav';
import { ActivityFeed } from './activity-feed';
import { BrandHeader } from './account';
import { OnlineUpdateBanner } from './update-banner';
import { WhatsNewPill } from './whats-new-pill';
import AsyncStorage from '@react-native-async-storage/async-storage';

function nextElectionBoundary(content: HomeContent): number {
  let next = Infinity;
  for (const vote of content.votes) {
    if (vote.kind !== 'election') continue;
    const date = vote.status === 'scheduled' ? vote.startDate
      : vote.status === 'open' || vote.status === 'pending-approval' ? vote.endDate : null;
    const deadline = date ? Date.parse(date) : NaN;
    if (Number.isFinite(deadline)) next = Math.min(next, deadline);
  }
  return next;
}

// Native timers use a signed 32-bit delay.
const MAX_REFRESH_DELAY = 2_147_483_647;

function useHomeContent(refreshElectionStatus: boolean) {
  const [content, setContent] = useState<HomeContent | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [foreground, setForeground] = useState(() => AppState.currentState == null || AppState.currentState === 'active');
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      const result = await homeContent();
      if (current === request.current) { setContent(result); setError(''); }
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally { if (current === request.current) setLoading(false); }
  }, []);
  // Reload on writes only: pulls notify on every pass, so gate on the
  // record-store revision (debounced — ingest bursts notify back-to-back).
  // Notify-driven reloads never touch `loading`; the spinner is for the
  // mount load only.
  useEffect(() => {
    void load();
    const stop = watchRevision({
      read: async () => (await getStatus()).dataRevision,
      subscribe: onStatusChange,
      onChange: () => void load(),
    });
    return () => { stop(); request.current++; };
  }, [load]);
  useEffect(() => {
    if (!refreshElectionStatus) return;
    setForeground(AppState.currentState == null || AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', state => {
      setForeground(state === 'active');
      if (state === 'active') void load();
    });
    return () => sub.remove();
  }, [refreshElectionStatus, load]);
  useEffect(() => {
    if (!refreshElectionStatus || !foreground || !content) return;
    const boundary = nextElectionBoundary(content);
    if (!Number.isFinite(boundary)) return;
    const delay = Math.min(MAX_REFRESH_DELAY, Math.max(0, boundary - Date.now()));
    const timer = setTimeout(() => void load(), delay);
    return () => clearTimeout(timer);
  }, [refreshElectionStatus, foreground, content, load]);
  return { content, error, loading };
}

export function Home({ status, onBackup }: { status: AccountStatus; onBackup: () => void }) {
  const nav = useNav();
  return (
    <View>
      <BrandHeader right={<TourTarget id="history-stats"><HistoryStats /></TourTarget>} />
      <OnlineUpdateBanner />
      <WhatsNewPill />
      <NameNotice name={status.displayName ?? ''} />
      <Card>
        <Txt variant="h">Hello, {status.displayName}</Txt>
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
        {(['proposals', 'polls', 'elections'] as const).map(kind => (
          <Btn key={kind} label={kind[0].toUpperCase() + kind.slice(1)} variant="secondary"
            onPress={() => nav.navigate('browse', { kind })} />
        ))}
      </View>

      <ActivityFeed title="Activity" />
    </View>
  );
}

export function BrowseScreen({ kind }: { kind: 'proposals' | 'polls' | 'elections' }) {
  const nav = useNav();
  const { content, error, loading } = useHomeContent(kind === 'elections');
  const [query, setQuery] = useState('');
  const [state, setState] = useState<'all' | 'open' | 'ended'>('all');
  const matches = (title: string) => title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const proposals = content?.proposals.filter(p => matches(p.title) && (state === 'all' ||
    (state === 'ended' ? p.stage === 'closed' || p.stage === 'archived' : p.stage !== 'closed' && p.stage !== 'archived'))) ?? [];
  const votes = content?.votes.filter(v => v.kind === (kind === 'elections' ? 'election' : 'poll') && matches(v.title) &&
    (state === 'all' || (state === 'open' ? v.status === 'open' : v.status === 'closed' || v.status === 'cancelled'))) ?? [];
  // Rows read "Poll · Community", like the Home feed tiles.
  const communityName = (id: string | null) =>
    content?.communities.find(c => c.id === id)?.name ?? (id === 'global' ? GLOBAL_COMMUNITY_NAME : '');
  const rowMeta = (label: string, id: string | null) => { const n = communityName(id); return n ? `${label} · ${n}` : label; };
  // The global catalogue follows the account's own polls (ADR 049).
  const gpolls = kind === 'polls' ? browseCataloguePolls(content?.gpolls ?? [], state, query) : [];
  return <View>
    <Txt variant="note">From your unmuted communities. Content appears after it reaches this device.</Txt>
    <Field label="Search by title" value={query} onChangeText={setQuery} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
      {(['all', 'open', 'ended'] as const).map(s => <Btn key={s} label={s === 'all' ? 'All' : s === 'open' ? 'Open' : 'Ended'}
        variant={state === s ? 'primary' : 'secondary'} onPress={() => setState(s)} />)}
    </View>
    {!!error && <Callout tone="warning" title="Could not load — it will retry when new records arrive">{error}</Callout>}
    {!content && loading && <Loading label="Loading content" />}
    {content && (kind === 'proposals' ? proposals.length === 0 : votes.length === 0 && gpolls.length === 0) && <Empty>No matching items.</Empty>}
    {kind === 'proposals' ? proposals.map(p => <ListRow key={p.id} title={p.title} meta={p.stageLabel}
      onPress={() => nav.navigate('proposal', { id: p.id })} />) : <>
      {votes.map(v => <ListRow key={v.id}
        title={v.title} meta={rowMeta(CONTEXT_LABEL[v.context], v.communityId)} trailing={<StatusChip label={v.statusLabel} />}
        onPress={() => nav.navigate('vote', { kind: v.kind, id: v.id })} />)}
      {gpolls.map(p => <ListRow key={`gpoll:${p.id}`} title={p.question}
        meta={rowMeta(CONTEXT_LABEL.poll, 'global')} trailing={<StatusChip label="Open" />}
        onPress={() => nav.navigate('gpoll', { id: p.id })} />)}
    </>}
  </View>;
}

const NAME_NOTICE_KEY = 'demos.nameNoticeAck';

/** 0.1.6 one-time notice (5h): the name chosen before nicknames existed
 *  is visible to everyone in the member's communities. */
function NameNotice({ name }: { name: string }) {
  const nav = useNav();
  const [show, setShow] = useState(false);
  useEffect(() => {
    void AsyncStorage.getItem(NAME_NOTICE_KEY).then((v) => setShow(v === null)).catch(() => {});
  }, []);
  if (!name || !show) return null;
  const keep = () => {
    void AsyncStorage.setItem(NAME_NOTICE_KEY, 'true').catch(() => {});
    setShow(false);
  };
  return (
    <Card style={{ padding: 12 }}>
      <Txt variant="h2">{`Your name "${name}" is visible to everyone in your communities`}</Txt>
      <Txt variant="note">Keep it as your nickname, or change it.</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn label="Keep" variant="secondary" onPress={keep} />
        <Btn label="Change" variant="ghost" onPress={() => { keep(); nav.navigate('profile'); }} />
      </View>
    </Card>
  );
}
