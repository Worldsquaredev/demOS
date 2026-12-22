/**
 * The shared Activity feed — Home's one list (cap 20) and the community
 * page's filtered section (cap 8). Three item kinds: vote tiles that
 * expand in place, updates about your content, and new proposals by
 * other accounts. A tap opens/expands the row; a right-swipe (or the
 * 'skip' accessibility action) skips it for the day. Skips are
 * device-local (`demos.feed-skips`) and apply immediately.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, PanResponder, Text, TouchableOpacity, View,
} from 'react-native';
import {
  communityFeed, homeContent, COMMUNITY_FEED_CAP, HOME_FEED_CAP,
  type FeedItem, type FeedSuggestionItem,
} from '../node/api/home';
import { proposeRuleChange } from '../node/api/workspace';
import { ACTIVITY_KIND_LABEL, CONTEXT_LABEL } from '../node/api';
import { getHiddenFeedKeys, skipFeedItem } from '../node/api/mutes';
import { mergeFeed } from './merge-feed';
import { isSkipSwipe, maybeHorizontalSwipe } from './swipe';
import { VoteBody } from './vote-body';
import { GpollBody } from './gpoll-body';
import { Btn, Callout, Card, Loading, StatusChip, Empty, Txt, font } from '../ui';
import { Icon, useNav, type IconName } from '../nav';
import { useTheme, radius, elevation, TOUCH } from '../theme';
import { watchRevision } from './watch-revision';
import { getStatus, onStatusChange } from '../node/node';

const KIND_ICON: Record<string, IconName> = {
  seconded: 'check',
  'vote-opened': 'vote',
  'vote-closing': 'clock',
  comment: 'users',
  flagged: 'flag',
  revised: 'file',
};

const feedDate = (value: FeedItem['sortAt']) => {
  if (value === null) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
};

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduce(v); });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduce);
    return () => { alive = false; sub?.remove?.(); };
  }, []);
  return reduce;
}

/**
 * One feed row: the whole row is a single touchable — for vote tiles it
 * expands/collapses the tile (the chevron points down/up), for proposals
 * and updates it opens their page (the chevron keeps pointing right).
 * A right-swipe slides the row out and skips it — the slide is dropped
 * entirely when the OS asks for reduced motion — and TalkBack gets the
 * same skip as the 'skip' accessibility action. The capture guard only
 * claims clearly-horizontal pans, so vertical scrolling and taps pass
 * through untouched.
 */
function FeedRow({ title, icon, meta, chip, onPress, expanded, onSkip, children }: {
  title: string; icon?: React.ReactNode; meta?: string; chip?: React.ReactNode;
  onPress?: () => void; expanded?: boolean; onSkip: () => void;
  children?: React.ReactNode;
}) {
  const t = useTheme();
  const reduce = useReduceMotion();
  const slide = useRef(new Animated.Value(0)).current;
  // The responder is created once; read the latest props through refs
  // so a later reduce-motion answer or a new onSkip is honoured.
  const reduceRef = useRef(reduce); reduceRef.current = reduce;
  const skipRef = useRef(onSkip); skipRef.current = onSkip;
  const responder = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_e, g) => maybeHorizontalSwipe(g),
    onPanResponderMove: (_e, g) => { if (g.dx > 0) slide.setValue(g.dx); },
    onPanResponderRelease: (_e, g) => {
      if (isSkipSwipe(g)) {
        if (reduceRef.current) { skipRef.current(); return; }
        Animated.timing(slide, { toValue: 600, duration: 150, useNativeDriver: true })
          .start(() => skipRef.current());
      } else if (!reduceRef.current) {
        Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start();
      } else {
        slide.setValue(0);
      }
    },
    onPanResponderTerminate: () => {
      if (reduceRef.current) slide.setValue(0);
      else Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start();
    },
    onPanResponderTerminationRequest: () => true,
  })).current;
  const skipActionRef = useRef(onSkip); skipActionRef.current = onSkip;
  return (
    <Animated.View {...responder.panHandlers}
      style={{ marginBottom: 10, transform: [{ translateX: slide }] }}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${title}${meta ? `, ${meta}` : ''}`}
        accessibilityState={expanded === undefined ? undefined : { expanded }}
        accessibilityActions={[{ name: 'skip', label: 'Skip for today' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'skip') skipActionRef.current();
        }}
        onPress={onPress}
        disabled={!onPress}
        style={{
          backgroundColor: t.card, borderColor: t.border, borderWidth: 1,
          borderTopColor: t.scheme === 'dark' ? t.highlight : t.border,
          borderRadius: radius.lg, elevation: elevation.card,
          flexDirection: 'row', alignItems: 'center', gap: 12,
          padding: 14, minHeight: TOUCH,
        }}>
        {icon ? <View style={{
          width: 36, height: 36, borderRadius: radius.sm,
          backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center',
        }}>{icon}</View> : null}
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.foreground, fontSize: 15, fontFamily: font.semi() }}>{title}</Text>
          {!!meta && (
            <Text style={{ color: t.mutedForeground, fontSize: 13, marginTop: 2, fontFamily: font.body() }}>
              {meta}
            </Text>
          )}
          {chip}
        </View>
        <View style={expanded === undefined ? undefined : { transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}>
          <Icon name="chevron" color={t.mutedForeground} size={20} />
        </View>
      </TouchableOpacity>
      {children}
    </Animated.View>
  );
}

/**
 * The feed list itself — data loading, append-only merging within a
 * visit (revision-gated reloads may only append), the expanded tile
 * state, and the skip bookkeeping. `communityId` filters the same
 * rules to one community (the catalogue polls only for demOS global).
 */
export function ActivityFeed({ communityId, communityName, title }: {
  communityId?: string;
  /** Fallback name for tile meta when the feed is community-scoped. */
  communityName?: string;
  /** Section title — hidden with the section when a scoped feed is empty. */
  title?: string;
}) {
  const t = useTheme();
  const nav = useNav();
  const cap = communityId ? COMMUNITY_FEED_CAP : HOME_FEED_CAP;
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      let result: FeedItem[];
      let communityNames: Record<string, string> = {};
      if (communityId) {
        result = await communityFeed(communityId);
      } else {
        const content = await homeContent();
        result = content.feed;
        communityNames = Object.fromEntries(content.communities.map((c) => [c.id, c.name]));
      }
      const stored = await getHiddenFeedKeys();
      if (current !== request.current) return;
      setNames(communityNames);
      // Append-only within a visit — skips apply immediately.
      setItems((prev) => prev
        ? mergeFeed(prev, result, { dismissed: new Set([...stored, ...hiddenRef.current]), cap })
        : result);
      setError('');
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [communityId, cap]);

  useEffect(() => {
    void load();
    const stop = watchRevision({
      read: async () => (await getStatus()).dataRevision,
      subscribe: onStatusChange,
      onChange: () => void load(),
    });
    return () => { stop(); request.current++; };
  }, [load]);

  const skip = useCallback((item: FeedItem) => {
    setHidden((prev) => new Set(prev).add(item.key));
    setExpanded((cur) => (cur === item.key ? null : cur));
    void skipFeedItem(item.key);
  }, []);

  // Dismiss hides the tile for this visit only — answered items stay
  // out of the next load by the feed rules, so nothing is written.
  const dismiss = useCallback((item: FeedItem) => {
    setHidden((prev) => new Set(prev).add(item.key));
    setExpanded((cur) => (cur === item.key ? null : cur));
  }, []);

  // Growth suggestion (ADR 066): "Propose this" opens a rule-change
  // proposal carrying `fromSuggestion`, so other members see the
  // proposal instead of their own copy of the tile.
  const proposeSuggestion = async (item: FeedSuggestionItem) => {
    setSuggesting(true);
    try {
      const proposal = await proposeRuleChange(item.communityId, item.ruleChange, {
        title: `Suggested: ${item.title}`,
        description: `A growth suggestion as the community grew. ${item.summary} ${item.reason}`,
        fromSuggestion: item.suggestionId,
      });
      dismiss(item);
      nav.navigate('proposal', { id: proposal.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSuggesting(false);
    }
  };

  const nameOf = (id: string | null) =>
    (id !== null && names[id]) ||
    (communityName && id === communityId ? communityName : '') ||
    (id === 'global' ? 'Global' : '');

  if (items === null && !error) return <Loading label="Loading activity" />;
  const visible = (items ?? []).filter((i) => !hidden.has(i.key));
  if (communityId && visible.length === 0 && !error) return null;

  return (
    <View>
      {title ? <Txt variant="h2">{title}</Txt> : null}
      {!!error && <Callout tone="warning" title="Could not refresh">{error}</Callout>}
      {!communityId && visible.length === 0 && !error && (
        <Empty>Nothing new right now.</Empty>
      )}
      {visible.map((item) => {
        if (item.type === 'vote') {
          const isOpen = expanded === item.key;
          return (
            <FeedRow key={item.key} title={item.title}
              icon={<Icon name={item.kind === 'election' ? 'vote' : 'chart'} color={t.accentForeground} size={20} />}
              meta={`${CONTEXT_LABEL[item.context]} · ${nameOf(item.communityId)}`}
              chip={item.closing
                ? <View style={{ marginTop: 6 }}><StatusChip label="Closing soon" tone="warning" /></View>
                : undefined}
              expanded={isOpen}
              onPress={() => setExpanded((cur) => (cur === item.key ? null : item.key))}
              onSkip={() => skip(item)}>
              {isOpen && (
                <View accessibilityLiveRegion="polite" accessibilityLabel={`${item.title} — vote`}>
                  <Card>
                    {item.kind === 'gpoll'
                      ? <GpollBody id={item.id} bare onDismiss={() => dismiss(item)} />
                      : <VoteBody kind={item.kind as 'poll' | 'election'} id={item.id} bare onDismiss={() => dismiss(item)} />}
                  </Card>
                  <Btn label="Open full page" variant="ghost" onPress={() => item.nav === 'gpoll'
                    ? nav.navigate('gpoll', { id: item.id })
                    : nav.navigate('vote', { kind: item.kind as 'poll' | 'election', id: item.id })} />
                </View>
              )}
            </FeedRow>
          );
        }
        if (item.type === 'suggestion') {
          const isOpen = expanded === item.key;
          return (
            <FeedRow key={item.key} title={item.title}
              icon={<Icon name="users" color={t.accentForeground} size={20} />}
              meta={`Suggested as ${nameOf(item.communityId) || 'the community'} grew`}
              expanded={isOpen}
              onPress={() => setExpanded((cur) => (cur === item.key ? null : item.key))}
              onSkip={() => skip(item)}>
              {isOpen && (
                <View accessibilityLiveRegion="polite" accessibilityLabel={`${item.title}, growth suggestion`}>
                  <Card>
                    <Txt variant="p">{item.summary}</Txt>
                    <Txt variant="note">{item.reason}</Txt>
                    {item.takenBy ? (
                      <Btn label="Second this proposal" variant="secondary"
                        onPress={() => nav.navigate('proposal', { id: item.takenBy })} />
                    ) : (
                      <Btn label="Propose this" variant="secondary" disabled={suggesting}
                        onPress={() => void proposeSuggestion(item)} />
                    )}
                  </Card>
                </View>
              )}
            </FeedRow>
          );
        }
        if (item.type === 'review') {
          return (
            <FeedRow key={item.key} title={`Review: keep, change or end? ${item.title}`}
              icon={<Icon name="file" color={t.accentForeground} size={20} />}
              meta={`The review date arrived in ${nameOf(item.communityId) || 'the community'}`}
              onPress={() => nav.navigate('compose-proposal', { communityId: item.communityId, reviewOf: item.proposalId })}
              onSkip={() => skip(item)} />
          );
        }
        if (item.type === 'meeting') {
          const start = Date.parse(item.startsAt);
          const now = Date.now();
          const live = start <= now;
          return (
            <FeedRow key={item.key} title={item.title}
              icon={<Icon name="clock" color={t.accentForeground} size={20} />}
              meta={`${live ? 'Happening now' : `Meeting \u00b7 ${new Date(start).toLocaleString()}`} \u00b7 ${nameOf(item.communityId)}`}
              chip={live ? <View style={{ marginTop: 6 }}><StatusChip label="Now" tone="warning" /></View> : undefined}
              onPress={() => nav.navigate('community-resources', { communityId: item.communityId, kind: 'event' })}
              onSkip={() => skip(item)} />
          );
        }
        if (item.type === 'proposal') {
          return (
            <FeedRow key={item.key} title={item.title}
              icon={<Icon name="file" color={t.accentForeground} size={20} />}
              meta={`New proposal · ${feedDate(item.sortAt)}`}
              onPress={() => nav.navigate('proposal', { id: item.id })}
              onSkip={() => skip(item)} />
          );
        }
        const label = ACTIVITY_KIND_LABEL[item.kind] ?? 'Update';
        return (
          <FeedRow key={item.key} title={item.message}
            icon={<Icon name={KIND_ICON[item.kind] ?? 'activity'} color={t.accentForeground} size={20} />}
            meta={[label, feedDate(item.sortAt)].filter(Boolean).join(' · ')}
            onPress={() => nav.navigate(item.screen, item.params)}
            onSkip={() => skip(item)} />
        );
      })}
    </View>
  );
}

