/**
 * Global catalogue poll screen (ADR 046) — presented like any other
 * poll in demOS global (vote.tsx layout). Single questions use
 * selectable rows; ranked questions reorder by dragging the row's
 * left handle (TalkBack moves use accessibility actions — no control
 * is drag-only).
 * Results show only after answering: counts + percent for single,
 * points + first-choice share for ranked, plus the respondent count.
 * Always open — "Change answer" at any time, no end date anywhere.
 * Shared by the pushed screen and the expandable Home feed tile.
 */
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Text, TouchableOpacity, View } from 'react-native';
import {
  getGlobalPoll, answerGlobalPoll, ApiError,
  type GpollPollView, type GpollState,
} from '../node/api';
import { useGpollCatchingUp } from './use-catching-up';
import { Card, Btn, Txt, Callout, StatusChip, Loading, ScrollLockContext, useReduceMotion, font } from '../ui';
import { Icon } from '../nav';
import { moveItem, targetIndex } from './reorder';
import { useTheme, radius, TOUCH } from '../theme';

/** Exact copy from docs/global-polls.md — {k} is the ring size. */
const ANON_COPY = (k: number) =>
  `Anonymous: your answer is signed as one of ${k} members, without showing which. Answers are public, so anyone can count them.`;

const SYBIL_NOTICE =
  'Public communities are open to join — results can include duplicate or fake accounts.';

const CHANGE_LIMIT_COPY =
  'You\u2019ve reached the limit of 200 answers to this poll.';

/** Selectable option row — identical styling to the vote screen's
 *  BallotRow; radio semantics for TalkBack. */
function OptionRow({ label, selected, disabled, onPress }: {
  label: string; selected: boolean; disabled?: boolean; onPress: () => void;
}) {
  const t = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: TOUCH + 8, flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: t.card, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 12,
        marginBottom: 10, borderWidth: selected ? 2 : 1, borderColor: selected ? t.ring : t.border,
        opacity: disabled ? 0.6 : 1,
      }}>
      <View
        accessibilityElementsHidden importantForAccessibility="no"
        style={{
          width: 24, height: 24, borderRadius: 12, borderWidth: 2,
          borderColor: selected ? t.ring : t.input, backgroundColor: selected ? t.ring : 'transparent',
          alignItems: 'center', justifyContent: 'center',
        }}>
        <Text style={{ color: t.card, fontSize: 12, fontFamily: font.bold(), fontWeight: '700' }}>
          {selected ? '✓' : ''}
        </Text>
      </View>
      <Text style={{ flex: 1, color: t.foreground, fontSize: 15, fontFamily: font.semi(), fontWeight: '600' }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const ROW_MARGIN = 8;

/** One ranked option: drag the left grip to reorder (the page scroll is
 *  locked while the handle owns the gesture); TalkBack gets the same
 *  move as moveUp/moveDown accessibility actions, so no control is
 *  drag-only. */
function RankedRow({ label, index, count, disabled, dragging, dragY, heights, onGrant, onDrag, onDrop, onStep }: {
  label: string; index: number; count: number; disabled: boolean; dragging: boolean;
  dragY: Animated.Value; heights: React.MutableRefObject<number[]>;
  onGrant: (i: number) => void; onDrag: (dy: number) => void; onDrop: (dy: number) => void;
  onStep: (i: number, dir: -1 | 1) => void;
}) {
  const t = useTheme();
  const indexRef = useRef(index); indexRef.current = index;
  const refs = useRef({ disabled, onGrant, onDrag, onDrop, onStep });
  refs.current = { disabled, onGrant, onDrag, onDrop, onStep };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !refs.current.disabled,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => refs.current.onGrant(indexRef.current),
    onPanResponderMove: (_e, g) => refs.current.onDrag(g.dy),
    onPanResponderRelease: (_e, g) => refs.current.onDrop(g.dy),
    onPanResponderTerminate: (_e, g) => refs.current.onDrop(g.dy),
  })).current;
  const actions = [
    ...(index > 0 ? [{ name: 'moveUp', label: 'Move up' }] : []),
    ...(index < count - 1 ? [{ name: 'moveDown', label: 'Move down' }] : []),
  ];
  return (
    <Animated.View
      accessible
      accessibilityLabel={`${label}, ranked ${index + 1} of ${count}`}
      accessibilityActions={actions}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'moveUp') onStep(index, -1);
        if (e.nativeEvent.actionName === 'moveDown') onStep(index, 1);
      }}
      onLayout={(e) => { heights.current[index] = e.nativeEvent.layout.height + ROW_MARGIN; }}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 10,
        backgroundColor: t.card, borderRadius: radius.lg, borderWidth: 1,
        borderColor: dragging ? t.primary : t.border,
        paddingHorizontal: 14, paddingVertical: 10, marginBottom: ROW_MARGIN,
        opacity: disabled ? 0.6 : 1,
        elevation: dragging ? 6 : 0,
        transform: [{ translateY: dragging ? dragY : 0 }],
      }}>
      <View
        {...responder.panHandlers}
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -14 }}>
        <Icon name="grip" color={t.mutedForeground} size={20} />
      </View>
      <Text
        accessibilityElementsHidden importantForAccessibility="no"
        style={{ width: 22, color: t.mutedForeground, fontFamily: font.semi(), fontWeight: '600' }}>
        {index + 1}
      </Text>
      <Text style={{ flex: 1, color: t.foreground, fontSize: 15, fontFamily: font.semi(), fontWeight: '600' }}>
        {label}
      </Text>
    </Animated.View>
  );
}

/** Ranked ballot: drag the left handle to reorder. A ranked answer
 *  must rank every option — all start listed. */
function RankedBallot({ options, order, onChange, disabled }: {
  options: string[]; order: number[]; onChange: (o: number[]) => void; disabled?: boolean;
}) {
  const setScrollLocked = useContext(ScrollLockContext);
  const reduce = useReduceMotion();
  const heights = useRef<number[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const dragFrom = useRef(0);
  const dragY = useRef(new Animated.Value(0)).current;
  const refs = useRef({ order, onChange, setScrollLocked, reduce });
  refs.current = { order, onChange, setScrollLocked, reduce };

  const release = (dy: number) => {
    const to = targetIndex(heights.current, dragFrom.current, dy);
    setDragIndex(null);
    refs.current.setScrollLocked(false);
    if (to !== dragFrom.current) {
      dragY.setValue(0);
      refs.current.onChange(moveItem(refs.current.order, dragFrom.current, to));
    } else if (refs.current.reduce) {
      dragY.setValue(0);
    } else {
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
    }
  };
  const step = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    onChange(moveItem(order, i, j));
  };
  return (
    <View>
      {order.map((opt, i) => (
        <RankedRow
          key={opt}
          label={options[opt]}
          index={i}
          count={order.length}
          disabled={!!disabled}
          dragging={dragIndex === i}
          dragY={dragY}
          heights={heights}
          onGrant={(from) => {
            dragFrom.current = from;
            dragY.setValue(0);
            setDragIndex(from);
            refs.current.setScrollLocked(true);
          }}
          onDrag={(dy) => dragY.setValue(dy)}
          onDrop={release}
          onStep={step}
        />
      ))}
    </View>
  );
}

/** Identically-styled result row; "Your answer" is text, the fill bar
 *  is decoration — same convention as the vote screen. */
function ResultRow({ label, count, total, mine, note, unit }: {
  label: string; count: number; total: number; mine?: boolean; note?: string; unit: string;
}) {
  const t = useTheme();
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`${label}${mine ? ', Your answer' : ''}${note ? `, ${note}` : ''}: ${pct} percent, ${count} ${unit}`}
      style={{
        backgroundColor: t.surface2, borderRadius: radius.sm, padding: 12, marginBottom: 8,
        borderWidth: 1, borderColor: t.border,
      }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Txt variant="p" style={{ marginBottom: 0, flex: 1 }}>{label}</Txt>
        <Txt variant="note" style={{ marginBottom: 0 }}>
          {unit === 'points' ? `${count} pts` : `${pct}% · ${count}`}{note ? ` · ${note}` : ''}
        </Txt>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.muted, marginTop: 8 }} accessibilityElementsHidden importantForAccessibility="no">
        <View style={{ height: 6, borderRadius: 3, width: `${Math.max(2, pct)}%`, backgroundColor: t.secondaryForeground }} />
      </View>
      {mine && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
          <StatusChip label="Your answer" />
        </View>
      )}
    </View>
  );
}

export function GpollBody({ id, bare, onDismiss }: { id: string; bare?: boolean; onDismiss?: () => void }) {
  const t = useTheme();
  const [data, setData] = useState<{ state: GpollState; poll: GpollPollView } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [err, setErr] = useState('');
  const [actionErr, setActionErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [order, setOrder] = useState<number[] | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getGlobalPoll(id));
      setErr('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not-found') setNotFound(true);
      else setErr(e instanceof Error ? e.message : String(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const catchingUp = useGpollCatchingUp(true, () => void load());

  if (notFound) {
    return <Callout tone="info" title="Poll not found">This poll isn&apos;t on this device.</Callout>;
  }
  if (!data) {
    return err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading poll" />;
  }

  const { state, poll } = data;
  const answered = poll.answered;
  const showForm = (!answered || changing) && !poll.changeLimited;
  const k = poll.ringSize;
  const canAnswer = state === 'ready';

  const startChange = () => {
    setSelected(typeof poll.myChoice === 'number' ? poll.myChoice : null);
    setOrder(Array.isArray(poll.myChoice) ? [...poll.myChoice] : poll.options.map((_, i) => i));
    setChanging(true);
    setActionErr('');
  };

  const submit = async () => {
    const choice = poll.kind === 'ranked'
      ? (order ?? poll.options.map((_, i) => i))
      : selected;
    if (choice === null) return;
    setBusy(true);
    setActionErr('');
    try {
      await answerGlobalPoll(id, choice);
      setChanging(false);
      await load();
    } catch (e) {
      setActionErr(
        e instanceof ApiError && e.reason === 'waiting-for-members'
          ? 'You can answer once another member\u2019s poll key has arrived.'
          : e instanceof ApiError && e.reason === 'change-limit'
            ? CHANGE_LIMIT_COPY
            : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      {!bare && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 4 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="h" style={{ marginBottom: 2 }}>{poll.question}</Txt>
          </View>
          <StatusChip label="Open" />
        </View>
      )}
      <Txt variant="note">
        Poll · Anonymous{poll.kind === 'ranked' ? ' · Ranked choice' : ''}
      </Txt>
      {catchingUp > 0 && (
        <Txt variant="note">
          Catching up on {catchingUp} answers from while demOS was in the background — results may be incomplete.
        </Txt>
      )}

      {state === 'no-key-yet' && (
        <Callout tone="info" title="Setting up your poll key">
          demOS is still preparing your anonymous poll key. This happens once, automatically — check back shortly.
        </Callout>
      )}
      {state === 'waiting-for-members' && (
        <Callout tone="info" title="Waiting for more members">
          Anonymous answers need at least one other registered poll key to hide yours among. You can answer once another member’s poll key has arrived — no fake data is shown.
        </Callout>
      )}
      {state === 'key-conflict' && (
        <Callout tone="warning" title="Poll key conflict">
          Two of your devices created different poll keys and this device couldn’t adopt the one the network kept. Answering is paused here; another device holding the shared key can still answer.
        </Callout>
      )}
      {state === 'no-account' && (
        <Callout tone="info" title="Sign-in needed">
          Unlock your account to answer polls.
        </Callout>
      )}

      <Card>
        {showForm && (state === 'ready' || state === 'waiting-for-members') && (
          <View>
            {answered && (
              <Txt variant="note">
                Changing your answer replaces the earlier one — only your latest counts.
              </Txt>
            )}
            {poll.kind === 'ranked' ? (
              <>
                <Txt variant="note">
                  Rank every option. First is your favourite. Drag the handle to reorder.
                </Txt>
                <RankedBallot
                  options={poll.options}
                  order={order ?? poll.options.map((_, i) => i)}
                  onChange={setOrder}
                  disabled={busy || !canAnswer}
                />
              </>
            ) : (
              <View accessibilityRole="radiogroup" accessibilityLabel="Options">
                <Txt variant="note">Choose one answer.</Txt>
                {poll.options.map((text, i) => (
                  <OptionRow
                    key={i}
                    label={text}
                    selected={selected === i}
                    disabled={busy || !canAnswer}
                    onPress={() => setSelected(i)}
                  />
                ))}
              </View>
            )}
            {k !== undefined && (
              <View style={{ backgroundColor: t.surface2, borderRadius: radius.sm, padding: 10, marginBottom: 10 }}>
                <Txt variant="note" style={{ marginBottom: 0 }}>{ANON_COPY(k)}</Txt>
              </View>
            )}
            <View style={{ gap: 8 }}>
              <Btn
                label={busy ? 'Signing…' : answered ? 'Change answer' : 'Answer anonymously'}
                disabled={busy || !canAnswer || (poll.kind === 'ranked' ? false : selected === null)}
                onPress={() => void submit()}
              />
              {answered && (
                <Btn label="Keep my answer" variant="ghost" onPress={() => setChanging(false)} disabled={busy} />
              )}
            </View>
          </View>
        )}

        {!showForm && poll.results && (
          <View accessibilityLiveRegion="polite">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <Txt variant="note" style={{ marginBottom: 0 }}>
                {poll.results.respondents} {poll.results.respondents === 1 ? 'person has' : 'people have'} answered
              </Txt>
              {poll.pending && <StatusChip label="Sending…" />}
            </View>
            {poll.kind === 'ranked' ? (
              <>
                {poll.options.map((text, i) => {
                  const pts = poll.results!.points?.[i] ?? 0;
                  const totalPts = (poll.results!.points ?? []).reduce((a, b) => a + b, 0);
                  const first = poll.results!.firstChoice?.[i] ?? 0;
                  const firstPct = poll.results!.respondents > 0
                    ? Math.round((first / poll.results!.respondents) * 100) : 0;
                  return (
                    <ResultRow
                      key={i}
                      label={text}
                      count={pts}
                      total={totalPts}
                      mine={Array.isArray(poll.myChoice) && poll.myChoice[0] === i}
                      note={`ranked first by ${firstPct}%`}
                      unit="points"
                    />
                  );
                })}
              </>
            ) : (
              <>
                {poll.options.map((text, i) => (
                  <ResultRow
                    key={i}
                    label={text}
                    count={poll.results!.counts?.[i] ?? 0}
                    total={poll.results!.respondents}
                    mine={poll.myChoice === i}
                    unit="answers"
                  />
                ))}
              </>
            )}
            <View style={{ backgroundColor: t.surface2, borderRadius: radius.sm, padding: 10, marginBottom: 8 }}>
              <Txt variant="note" style={{ marginBottom: 0 }}>{SYBIL_NOTICE}</Txt>
            </View>
            {k !== undefined && (
              <View style={{ backgroundColor: t.surface2, borderRadius: radius.sm, padding: 10, marginBottom: 8 }}>
                <Txt variant="note" style={{ marginBottom: 0 }}>{ANON_COPY(k)}</Txt>
              </View>
            )}
            {onDismiss && (
              <Btn label="Dismiss" onPress={onDismiss} />
            )}
            {poll.changeLimited ? (
              <Txt variant="note">{CHANGE_LIMIT_COPY}</Txt>
            ) : (
              <>
                <Btn label="Change answer" variant="secondary" onPress={startChange} />
                <Txt variant="note" style={{ marginTop: 6 }}>
                  Always open — you can change your answer at any time.
                </Txt>
              </>
            )}
          </View>
        )}
        {!showForm && !poll.results && answered && (
          <View>
            {onDismiss && (
              <Btn label="Dismiss" onPress={onDismiss} />
            )}
            <Txt variant="note">Your answer is recorded on this device.</Txt>
          </View>
        )}
      </Card>
      {!!actionErr && (
        <View accessibilityLiveRegion="assertive">
          <Callout tone="warning" title="Couldn't send answer">{actionErr}</Callout>
        </View>
      )}
    </View>
  );
}
