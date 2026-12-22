/**
 * History on the phone (owner, 2026-12-21): your own counts at the top of
 * Home, and a History screen to find what you took part in. Private to
 * you, worked out on this phone.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { getHistory } from '../node/api/history';
import { onStatusChange as subscribe } from '../node/node';
import {
  ACTION_LABEL, HISTORY_CATEGORIES, filterHistory,
  type HistoryCategory, type HistoryItem, type HistorySort,
} from '../vendor/core/history/history';
import { Btn, Empty, Field, Loading, Toggle, Txt } from '../ui';
import { Icon, useNav, type IconName } from '../nav';
import { useTheme, radius, type Theme } from '../theme';

/** Same icons as the desktop menu, in the app's bright secondary colours. */
export const HISTORY_LOOK: Record<HistoryCategory, { icon: IconName; label: string; color: (t: Theme) => string }> = {
  proposals: { icon: 'file', label: 'Proposals', color: (t) => t.brand.amber },
  polls: { icon: 'chart', label: 'Polls', color: (t) => t.brand.teal },
  elections: { icon: 'vote', label: 'Elections', color: (t) => t.brand.violet },
  moderation: { icon: 'shield', label: 'Moderation', color: (t) => t.brand.coral },
};

function useHistory() {
  const [data, setData] = useState<{ items: HistoryItem[]; counts: Record<HistoryCategory, number> } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => { void getHistory().then((d) => { if (alive) setData(d); }).catch(() => {}); };
    load();
    const off = subscribe(load);
    return () => { alive = false; off(); };
  }, []);
  return data;
}

/** The four counts beside the demOS name on Home; each opens History filtered to it. */
export function HistoryStats() {
  const t = useTheme();
  const nav = useNav();
  const data = useHistory();
  if (!data) return null;
  return (
    <View accessibilityLabel="Your history" style={{ flexDirection: 'row', gap: 10, marginLeft: 'auto' }}>
      {HISTORY_CATEGORIES.map((c) => {
        const look = HISTORY_LOOK[c];
        return (
          <TouchableOpacity key={c} accessibilityRole="button" accessibilityLabel={`${look.label}: ${data.counts[c]}`}
            onPress={() => nav.navigate('history', { category: c })}
            style={{ alignItems: 'center', minWidth: 32, minHeight: 44, justifyContent: 'center' }}>
            <Icon name={look.icon} color={look.color(t)} size={20} />
            <Text style={{ color: look.color(t), fontSize: 12, fontWeight: '700' }}>{data.counts[c]}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function HistoryScreen({ category: initial }: { category?: string }) {
  const t = useTheme();
  const nav = useNav();
  const data = useHistory();
  const [category, setCategory] = useState<HistoryCategory | 'all'>(
    HISTORY_CATEGORIES.includes(initial as HistoryCategory) ? (initial as HistoryCategory) : 'all');
  const [text, setText] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [sort, setSort] = useState<HistorySort>('recent');
  const items = useMemo(() => filterHistory(data?.items ?? [], { category, text, openOnly, sort }), [data, category, text, openOnly, sort]);
  const open = (i: HistoryItem) => {
    if (i.kind === 'proposal') nav.navigate('proposal', { id: i.id });
    else if (i.kind === 'gpoll') nav.navigate('gpoll', { id: i.id });
    else if (i.kind === 'poll') nav.navigate('vote', { kind: 'poll', id: i.id });
    else if (i.kind === 'election') nav.navigate('vote', { kind: 'election', id: i.id });
    else nav.navigate('moderation-ledger');
  };
  return <View>
    <Txt variant="h">History</Txt>
    <Txt variant="note">Everything you took part in. Only you can see this; it is worked out on this phone.</Txt>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
      {(['all', ...HISTORY_CATEGORIES] as const).map((c) => (
        <Btn key={c} variant={category === c ? 'primary' : 'secondary'}
          label={`${c === 'all' ? 'All' : HISTORY_LOOK[c].label} ${c === 'all' ? data?.items.length ?? '' : data?.counts[c] ?? ''}`.trim()}
          onPress={() => setCategory(c)} />
      ))}
    </View>
    <Field label="Search by title" value={text} onChangeText={setText} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
      {([['recent', 'Most recent'], ['oldest', 'Oldest'], ['title', 'By title']] as const).map(([k, label]) => (
        <Btn key={k} label={label} variant={sort === k ? 'primary' : 'ghost'} onPress={() => setSort(k)} />
      ))}
    </View>
    <Toggle label="Only what is still open" value={openOnly} onChange={setOpenOnly} />
    {!data ? <Loading label="Loading your history" />
      : items.length === 0 ? <Empty>{data.items.length ? 'Nothing matches this search.' : 'Nothing yet. Proposals, polls, elections and moderation you take part in show up here.'}</Empty>
      : items.map((i) => {
        const look = HISTORY_LOOK[i.category];
        return (
          <TouchableOpacity key={i.key} accessibilityRole="button" onPress={() => open(i)}
            accessibilityLabel={`${i.title}. ${i.actions.map((a) => ACTION_LABEL[a]).join(', ')}${i.open ? '. Open' : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: t.border, borderRadius: radius.lg, backgroundColor: t.card }}>
            <Icon name={look.icon} color={look.color(t)} size={22} />
            <View style={{ flex: 1 }}>
              <Txt variant="p" style={{ marginBottom: 2, fontWeight: '600' }} numberOfLines={2}>{i.title}</Txt>
              <Txt variant="note" style={{ marginBottom: 0 }}>{[i.actions.map((a) => ACTION_LABEL[a]).join(', '), i.lastAt ? new Date(i.lastAt).toLocaleDateString() : ''].filter(Boolean).join(' · ')}</Txt>
            </View>
            {i.open && <Txt variant="label" style={{ marginBottom: 0 }}>Open</Txt>}
          </TouchableOpacity>
        );
      })}
  </View>;
}
