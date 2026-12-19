/**
 * Vote screen — poll/election detail with anonymous voting (M5c):
 * cast, change while open, withdraw, the device's own progression,
 * receipt + "Verify", and results after close. Most notices, state
 * lines and receipt strings are ported from the web
 * (app/polls/[id]/page.tsx, app/elections/[id]/page.tsx,
 * components/polls/receipts.tsx, lib/vote-verification.ts); the few
 * mobile-only lines (confirm/withdraw dialogs, chips) are marked
 * MOBILE-AUTHORED below and make no anonymity claim beyond the web's.
 * Every option row is styled identically; a leader is a text label,
 * never a colour or animation. Shared by the pushed vote screen and
 * the expandable Home feed tile (VoteBody is the whole screen body).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Share, Text, TouchableOpacity, View } from 'react-native';
import {
  getVote, getMyAnonVote, castAnonVote, withdrawMyVote, verifyMyReceipt, publishArgument,
  ApiError, CONTEXT_LABEL,
  type VoteDetail, type VoteKind, type VoteStatus, type AnonProgress, type MyAnonVote,
  type AnonChoice, type ReceiptResult,
} from '../node/api';
import { Card, Btn, Txt, Callout, StatusChip, Empty, Field, Loading, font } from '../ui';
import { castAccountVote, getAccountBallot } from '../node/api/votes';
import { PollControls } from './poll-controls';
import { useNav } from '../nav';
import { ElectionManagementCard } from './elections';
import { labelDecisionExplanation } from '../vendor/core/decisions';
import { useTheme, radius, TOUCH } from '../theme';
function countdown(endDate?: string | null): string | null {
  if (!endDate) return null;
  const ms = Date.parse(endDate) - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return `Closed ${new Date(endDate).toLocaleString()}`;
  const h = Math.floor(ms / 3600000);
  const d = Math.floor(h / 24);
  const m = Math.floor(ms / 60000);
  const left = d > 0 ? `${d} day${d === 1 ? '' : 's'} left` :
    h > 0 ? `${h} hour${h === 1 ? '' : 's'} left` :
    `${Math.max(1, m)} minute${m === 1 ? '' : 's'} left`;
  return `Closes ${new Date(endDate).toLocaleString()} · ${left}`;
}

/* ------------------------------ status copy ------------------------------ */

/** Web `hasVoted` for anonymous votes (both pages). A travelling
 *  withdrawal is not a vote. */
export function anonHasVoted(s: Pick<AnonProgress, 'state' | 'withdrawn'> | null | undefined): boolean {
  if (!s || s.withdrawn) return false;
  return s.state === 'submitted' || s.state === 'revealed' ||
    s.state === 'relaying' || s.state === 'waiting-for-relays';
}

/** MOBILE-AUTHORED: short chip label for the Decisions list. Null → no chip.
 *  `status` is the vote's status ('closed'/'cancelled' end it); a bare
 *  `true` is accepted as 'closed' for callers that only know ended-ness. */
export function myVoteChip(s: AnonProgress | null | undefined, status: VoteStatus | boolean = 'open'): string | null {
  if (!s || s.state === 'none' || status === 'cancelled') return null;
  if (s.withdrawn) {
    return s.state === 'submitted' || s.state === 'revealed' ? 'Withdrawn' : 'Withdrawing';
  }
  if (s.state === 'not-counted') return 'Not counted';
  if (s.state === 'key-lost') return 'Key lost';
  const ended = status === 'closed' || status === true;
  if (ended && s.state !== 'submitted' && s.state !== 'revealed') return 'Not confirmed';
  switch (s.state) {
    case 'awaiting-token': return 'Getting token';
    case 'queued': return 'Ballot ready';
    case 'waiting-for-relays': return 'Waiting for relays';
    case 'relaying': return 'Relaying';
    case 'submitted':
    case 'revealed': return 'Voted';
    default: return null;
  }
}

/** The web's state lines (poll/election variant). `status` is the vote's
 *  status — 'closed' and 'cancelled' end it — or a bare `true` meaning
 *  ended, for callers that only know ended-ness. `sealing`: the result
 *  is a sealed finality tally still being confirmed. */
export function anonStateText(kind: VoteKind, s: Pick<MyAnonVote, 'state' | 'tokens'> & { relayingSince?: number }, status: VoteStatus | boolean = 'open', sealing = false, endDate?: string | null): string | null {
  const ended = status === 'closed' || status === 'cancelled' || status === true;
  if (s.state === 'none') return null;
  if (status === 'cancelled') return 'This election was cancelled.';
  if (s.state === 'not-counted') {
    return 'Your ballot was not counted. It did not arrive before voting closed.';
  }
  if (s.state === 'key-lost') {
    return 'This device can no longer vote on this vote. Its anonymous voting key was lost, so no ballot can be sent from it.';
  }
  if (ended) {
    switch (s.state) {
      case 'awaiting-token':
        return sealing
          ? 'Your ballot was not counted. Voting closed before your voting token arrived.'
          : 'Voting has closed. This device does not have your voting token yet. It can still pick up signatures issued before close.';
      case 'queued':
      case 'relaying':
      case 'waiting-for-relays':
        return sealing
          ? 'Voting has closed and the result is being counted. Your ballot counts only if a panel device received it before the close. demOS keeps sending it while it is running.'
          : 'Voting has closed. This device has not confirmed that your ballot was received. demOS can still try to deliver it while running.';
      default:
        break;
    }
  }
  switch (s.state) {
    case 'awaiting-token':
      return `Getting your anonymous voting token — ${s.tokens.received} of ${s.tokens.needed} panel signatures. You can close this page; demOS sends your ballot automatically once the token arrives, while it is running.`;
    case 'queued':
      return 'Your ballot is ready. demOS sends it at a random time before voting closes, so the timing doesn\'t point to you.';
    case 'relaying': {
      const since = s.relayingSince;
      if (since !== undefined && Date.now() - since > 30 * 60_000) {
        const close = endDate ? ` at ${new Date(endDate).toLocaleString()}` : '';
        return `Still trying to deliver your ballot (since ${new Date(since).toLocaleString()}). It counts only if it arrives before voting closes${close}.`;
      }
      return 'Your ballot is travelling through two relay devices before it is stored, so no directly connected peer — or the node that publishes it — can tell it came from yours. This can take a little while.';
    }
    case 'waiting-for-relays':
      return kind === 'election'
        ? 'Waiting for relay devices: demOS never sends an anonymous ballot directly, so it stays on this device until two other nodes are reachable to relay it. Keep demOS running — if relays stay unavailable until the election closes, your ballot is not cast.'
        : 'Waiting for relay devices: demOS never sends an anonymous ballot directly, so it stays on this device until two other nodes are reachable to relay it. Keep demOS running — if relays stay unavailable until the vote closes, your ballot is not cast.';
    case 'submitted':
    case 'revealed':
      // Web election page, hasVoted view.
      return 'Your ballot is recorded. Thank you.';
    default:
      return null;
  }
}

export function countedVoteText(
  kind: VoteKind, total: number, { anonymous, myAttributedVote }: Pick<VoteDetail, 'anonymous' | 'myAttributedVote'>,
): string {
  const unit = kind === 'election' ? 'ballot' : 'vote';
  const mine = kind === 'poll' && total > 0 && !anonymous && myAttributedVote;
  return `${total} ${unit}${total === 1 ? '' : 's'} counted${mine ? ', including yours' : ''}`;
}

const ANON_FOOTER = 'Your vote is anonymous: a one-time ballot key, authorized by blind signatures from a panel of members, carries your choice. Nothing in the ballot identifies you or this device.';
const ATTRIBUTED_FOOTER = 'Only the latest valid vote from each account is counted. Multiple accounts can still belong to the same person. During the alpha, attributed ballots are linked to accounts: anyone holding this community\'s records can see how each account voted.';
const CHANGE_NOTE = 'Change your vote from this device — your anonymous ballot key lives only here.';
const SMALL_ELECTORATE = 'With fewer than 5 eligible voters, the result can reveal how individuals voted.';

/* ------------------------------ option rows ------------------------------ */

type Mode = 'single' | 'multi' | 'ranked';

/** ds/ballot BallotOption port — identical rows; selected/rank shown as
 *  text to TalkBack and as a filled indicator visually. */
function BallotRow({ label, description, mode, selected, rank, disabled, onPress }: {
  label: string; description?: string; mode: Mode; selected: boolean;
  rank?: number; disabled?: boolean; onPress: () => void;
}) {
  const t = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole={mode === 'single' ? 'radio' : mode === 'multi' ? 'checkbox' : 'button'}
      accessibilityLabel={`${label}${description ? `, ${description}` : ''}${mode === 'ranked' && rank ? `, Ranked ${rank}` : ''}`}
      accessibilityState={{ selected, checked: mode === 'ranked' ? undefined : selected, disabled: !!disabled }}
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
          width: 24, height: 24, borderRadius: mode === 'multi' ? 6 : 12, borderWidth: 2,
          borderColor: selected ? t.ring : t.input, backgroundColor: selected ? t.ring : 'transparent',
          alignItems: 'center', justifyContent: 'center',
        }}>
        <Text style={{ color: t.card, fontSize: 12, fontFamily: font.bold(), fontWeight: '700' }}>
          {mode === 'ranked' ? (rank ?? '') : selected ? '✓' : ''}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.foreground, fontSize: 15, fontFamily: font.semi(), fontWeight: '600' }}>{label}</Text>
        {!!description && <Text style={{ color: t.mutedForeground, fontSize: 13, marginTop: 2, fontFamily: font.body() }}>{description}</Text>}
      </View>
    </TouchableOpacity>
  );
}

/** Identically-styled result row; count, "Your vote" and "Most votes so
 *  far" are text — the fill bar is decoration, never the only signal. */
function ResultRow({ label, count, total, mine, note }: {
  label: string; count: number; total: number; mine?: boolean; note?: string;
}) {
  const t = useTheme();
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={`${label}${mine ? ', Your vote' : ''}${note ? `, ${note}` : ''}: ${pct} percent, ${count} vote${count === 1 ? '' : 's'}`}
      style={{
        backgroundColor: t.surface2, borderRadius: radius.sm, padding: 12, marginBottom: 8,
        borderWidth: 1, borderColor: t.border,
      }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Txt variant="p" style={{ marginBottom: 0, flex: 1 }}>{label}</Txt>
        <Txt variant="note" style={{ marginBottom: 0 }}>{pct}% · {count} vote{count === 1 ? '' : 's'}</Txt>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: t.muted, marginTop: 8 }} accessibilityElementsHidden importantForAccessibility="no">
        <View style={{ height: 6, borderRadius: 3, width: `${Math.max(2, pct)}%`, backgroundColor: t.secondaryForeground }} />
      </View>
      {(mine || note) && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
          {mine && <StatusChip label="Your vote" />}
          {note && <StatusChip label={note} />}
        </View>
      )}
    </View>
  );
}

/* -------------------------------- receipt -------------------------------- */

function ReceiptCard({ kind, receipt }: { kind: VoteKind; receipt: string }) {
  const t = useTheme();
  const noun = kind === 'election' ? 'ballot' : 'vote';
  const [result, setResult] = useState<ReceiptResult | null>(null);
  const [checking, setChecking] = useState(false);
  useEffect(() => { setResult(null); }, [receipt]);
  const verify = async () => {
    setChecking(true);
    try {
      const r = await verifyMyReceipt(receipt);
      setResult(r);
      AccessibilityInfo.announceForAccessibility((r.found ? r.summary : r.reason) ?? '');
    } catch (e) {
      setResult({ found: false, verified: false, reason: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };
  return (
    <View style={{ backgroundColor: t.surface2, borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: 14, marginBottom: 12 }}>
      <Txt variant="h2">Your {noun} receipt</Txt>
      <Txt variant="note">
        This is your anonymous ballot&apos;s record ID. It isn&apos;t linked to your account. Keep it
        private: together with this device it can show how you voted.
      </Txt>
      <Txt variant="p" selectable accessibilityLabel={`Receipt ${receipt}`} style={{ fontSize: 13 }}>
        {receipt}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        <Btn label={checking ? 'Verifying…' : 'Verify'} variant="secondary" onPress={verify} disabled={checking} />
        {/* MOBILE-AUTHORED: no clipboard module without a new dependency —
            the text above is selectable and Share hands it to the system. */}
        <Btn label="Share receipt" variant="ghost" onPress={() => { void Share.share({ message: receipt }); }} />
      </View>
      {result && (
        <View accessibilityLiveRegion="polite" style={{ marginTop: 10 }}>
          <Txt variant="p" style={{ marginBottom: 2 }}>{result.found ? result.summary : result.reason}</Txt>
          {result.found && result.signatureValid === false && (
            // MOBILE-AUTHORED (the web returns signatureValid as data only).
            <Txt variant="warn">The stored ballot&apos;s signature did not verify.</Txt>
          )}
        </View>
      )}
    </View>
  );
}

/* --------------------------------- screen -------------------------------- */

export function VoteBody({ kind, id, bare, onDismiss }: { kind: VoteKind; id: string; bare?: boolean; onDismiss?: () => void }) {
  const nav = useNav();
  const [v, setV] = useState<VoteDetail | null>(null);
  const [mine, setMine] = useState<MyAnonVote | null>(null);
  const [err, setErr] = useState('');
  const [actionErr, setActionErr] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  // Attributed (moderation review) polls: which option my ballot holds.
  const [myChoice, setMyChoice] = useState<string[]>([]);
  // 5b/L: consent responses may carry a reason (Object / Agree with
  // changes); 5b/H: the author's argument draft.
  const [reasonNote, setReasonNote] = useState('');
  const [argDraft, setArgDraft] = useState('');
  const lastState = useRef<string | null>(null);

  const publishArg = async () => {
    setBusy(true);
    setActionErr('');
    try {
      await publishArgument(id, argDraft.trim());
      setArgDraft('');
      AccessibilityInfo.announceForAccessibility('Argument published.');
      await load();
    } catch (e) {
      setActionErr(e instanceof ApiError ? (e.reason ?? e.message) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // 5c/F: per-option arguments on a choice poll — the engine enforces
  // that only the option's proposer writes it.
  const [argDrafts, setArgDrafts] = useState<Record<string, string>>({});
  const publishOptionArg = async (optionId: string) => {
    setBusy(true);
    setActionErr('');
    try {
      await publishArgument(id, (argDrafts[optionId] ?? '').trim(), optionId);
      setArgDrafts((d) => ({ ...d, [optionId]: '' }));
      AccessibilityInfo.announceForAccessibility('Argument published.');
      await load();
    } catch (e) {
      setActionErr(e instanceof ApiError ? (e.reason ?? e.message) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const d = await getVote(kind, id);
      const m = d.anonymous ? await getMyAnonVote(kind, id) : null;
      setV(d);
      setMine(m);
      if (!d.anonymous) {
        setMyChoice((await getAccountBallot(kind, id)) ?? []);
      }
      // Announce state transitions (TalkBack) — never by motion alone.
      const key = m ? `${d.status}|${m.state}|${m.withdrawn}|${m.tokens.received}` : null;
      if (lastState.current !== null && key !== null && key !== lastState.current && m) {
        const line = anonStateText(kind, m,
          d.status === 'closed' || d.status === 'cancelled',
          d.anon?.phase === 'sealing', d.endDate);
        if (line) AccessibilityInfo.announceForAccessibility(line);
      }
      lastState.current = key;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not-found') setNotFound(true);
      else setErr(e instanceof Error ? e.message : String(e));
    }
  }, [kind, id]);

  useEffect(() => {
    let alive = true;
    void load();
    // Web refetchInterval for anonymous own-vote state: 5 s.
    const t = setInterval(() => { if (alive) void load(); }, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [load]);

  // Pre-select my local choice (awaiting-token / queued / change / after withdraw).
  useEffect(() => {
    if (mine?.choice && picked.length === 0) {
      setPicked(mine.choice.ranking ?? mine.choice.selections ?? []);
    }
  }, [mine?.choice]); // eslint-disable-line react-hooks/exhaustive-deps

  if (notFound) return <Empty>This vote isn't on this device. It may not have synced here yet, or it isn't visible to your account.</Empty>;
  if (!v) return err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading vote" />;

  const isElection = v.kind === 'election';
  // M5d: moderation review polls are the only attributed ballots here.
  const mode: Mode = v.ranked ? 'ranked' : (!isElection && v.maxSelections > 1) ? 'multi' : 'single';
  const hasVoted = v.anonymous ? anonHasVoted(mine) : !!v.myAttributedVote;
  const withdrawn = !!mine?.withdrawn && mine.state !== 'none';
  const canAct = v.anonymous && v.votingOpen && v.eligible === true;
  const canActAttributed = !v.anonymous && v.votingOpen && v.eligible === true;
  const showBallot = v.anonymous
    ? v.status !== 'closed' && (!hasVoted || changing)
    : v.votingOpen && (!hasVoted || changing);
  const close = v.status === 'closed' || v.status === 'cancelled' ? null : countdown(v.endDate);
  const mineSet = new Set(v.anonymous
    ? (mine && !mine.withdrawn ? (mine.choice?.selections ?? mine.choice?.ranking ?? []) : [])
    : myChoice);
  const leading = v.results ? v.results.options.reduce((m, o) => Math.max(m, o.count), 0) : 0;
  const optText = (oid: string) => v.options.find((o) => o.id === oid)?.text ?? oid;

  const toggle = (oid: string) => {
    if (mode === 'ranked') {
      setPicked((p) => (p.includes(oid) ? p.filter((x) => x !== oid) : [...p, oid]));
    } else if (mode === 'multi') {
      setPicked((p) => (p.includes(oid) ? p.filter((x) => x !== oid)
        : p.length < v.maxSelections ? [...p, oid] : p));
    } else {
      setPicked([oid]);
    }
  };

  // Web button labels (election: Cast…; poll: Submit…).
  const castLabel = isElection
    ? (v.ranked ? 'Cast ranked ballot' : 'Cast vote')
    : (v.ranked ? 'Submit ranked ballot' : 'Submit vote');
  const castBusy = isElection ? 'Casting…' : 'Submitting…';

  const doCast = async () => {
    setBusy(true);
    setActionErr('');
    try {
      if (!v.anonymous) {
        // Attributed moderation ballot — recorded against this account.
        await castAccountVote(kind, id, mode === 'ranked' ? { ranking: picked } : { selections: picked });
        setMyChoice([...picked]);
        setChanging(false);
        AccessibilityInfo.announceForAccessibility('Vote saved.');
        void load();
        return;
      }
      const choice: AnonChoice = mode === 'ranked' ? { ranking: picked }
        : { selections: picked, ...(v.pollType === 'CONSENT' && reasonNote.trim() ? { note: reasonNote.trim() } : {}) };
      const m = await castAnonVote(kind, id, choice);
      setMine(m);
      setChanging(false);
      // Web toast, verbatim.
      AccessibilityInfo.announceForAccessibility('Vote saved. demOS will send your anonymous ballot automatically.');
      void load();
    } catch (e) {
      setActionErr(e instanceof ApiError ? (e.reason ?? e.message) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmCast = () => {
    // MOBILE-AUTHORED dialog, composed only of web sentences: the
    // anonymity footer, the smallElectorate notice, the "Vote saved"
    // toast description and the change-until-close line.
    const parts = [ANON_FOOTER];
    if (v.anon?.smallElectorate) parts.push(SMALL_ELECTORATE);
    parts.push('demOS will send your anonymous ballot automatically. You can change it until voting closes.');
    Alert.alert(castLabel, parts.join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      { text: castLabel, onPress: () => { void doCast(); } },
    ]);
  };

  const doWithdraw = async () => {
    setBusy(true);
    setActionErr('');
    try {
      const m = await withdrawMyVote(kind, id);
      setMine(m);
      setChanging(false);
      setPicked(m.choice?.ranking ?? m.choice?.selections ?? []);
      void load();
    } catch (e) {
      setActionErr(e instanceof ApiError ? (e.reason ?? e.message) : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmWithdraw = () => {
    // MOBILE-AUTHORED: the web has no stand-alone withdraw (its "Change
    // my vote" withdraws then reopens the ballot).
    Alert.alert(
      'Withdraw my vote?',
      'demOS sends a withdrawal for your anonymous ballot the same way it sends a ballot. Once it is stored, your ballot is not counted. You can vote again until voting closes.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Withdraw', style: 'destructive', onPress: () => { void doWithdraw(); } },
      ],
    );
  };

  // Web election stateMessage (elections only; polls use the cast gate text).
  const electionStateMessage = (() => {
    if (!isElection) return null;
    if (v.status === 'draft') return 'This election is still being drafted — nominations aren’t on the ballot yet.';
    if (v.status === 'cancelled') return 'This election was cancelled.';
    if (v.status === 'closed') return 'Voting has closed.';
    if (v.status === 'scheduled') return `Voting opens ${v.startDate ? new Date(v.startDate).toLocaleString() : '—'}.`;
    if (v.options.length < 2) return 'This election doesn’t have enough approved candidates to run.';
    if (v.eligible === false) return 'You weren’t in the electorate when this election was scheduled.';
    return null;
  })();
  const gateMessage = electionStateMessage ?? (!v.votingOpen ? v.closedReason
    : v.eligible === false ? v.ineligibleReason
    // MOBILE-AUTHORED
    : v.eligible === null ? 'Unlock this device to vote.' : null);

  const instruction = isElection
    ? (v.ranked ? 'Tap candidates in order of preference.' : 'Choose one candidate, then cast your vote.')
    : v.ranked ? 'Tap options in order of preference: 1st, 2nd, 3rd… Tap again to remove.'
    : v.maxSelections > 1 ? `Choose up to ${v.maxSelections} options.`
    // MOBILE-AUTHORED: the web poll casts on one tap; the phone confirms first.
    : 'Choose one option, then submit your vote.';

  const stateLine = mine && mine.state !== 'none'
    ? anonStateText(kind, mine,
      v.status === 'closed' || v.status === 'cancelled',
      v.anon?.phase === 'sealing', v.endDate)
    : null;

  return (
    <View>
      {!bare && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 4 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="h" style={{ marginBottom: 2 }}>{v.title}</Txt>
          </View>
          <StatusChip label={v.statusLabel} />
        </View>
      )}
      <Txt variant="note">
        {CONTEXT_LABEL[v.context]}{v.anonymous ? ' · Anonymous' : ' · Attributed'}
        {v.methodLabel ? ` · ${v.methodLabel}` : ''}
        {close ? ` · ${close}` : ''}
      </Txt>
      {v.pollType === 'CONSENT' && v.status !== 'closed' && v.respondedCount !== undefined && (
        <Txt variant="note" accessibilityLiveRegion="polite">
          {v.respondedCount} of {v.eligibleCount ?? '?'} have responded
        </Txt>
      )}
      {!!v.description && <Txt variant="p">{v.description}</Txt>}
      {!!v.argument?.reply && (
        <Card>
          <Txt variant="h2">Reply from the holder</Txt>
          <Txt variant="p" selectable>{v.argument.reply.text}</Txt>
        </Card>
      )}
      {!!v.argument && (v.argument.for || v.argument.againstNotes.length > 0 || v.argument.canPublish) && (
        <Card>
          <View style={{ gap: 12 }}>
            <View>
              <Txt variant="label">For the proposal</Txt>
              {v.argument.for
                ? <Txt variant="note" style={{ marginBottom: 0 }}>{v.argument.for.text}</Txt>
                : <Txt variant="note" style={{ marginBottom: 0 }}>The author has not published an argument.</Txt>}
              {v.argument.canPublish && (
                <View style={{ marginTop: 6 }}>
                  <Field
                    label="Your argument for the proposal"
                    value={argDraft} onChangeText={setArgDraft}
                    placeholder="Why this proposal should pass" multiline
                  />
                  <Btn label="Publish argument" variant="secondary" disabled={busy || !argDraft.trim()}
                    onPress={() => void publishArg()} />
                </View>
              )}
            </View>
            <View>
              <Txt variant="label">Against the proposal</Txt>
              {v.argument.againstNotes.length > 0
                ? v.argument.againstNotes.map((n, i) => (
                    <Txt key={i} variant="note" style={{ marginBottom: 0, marginTop: i ? 4 : 0 }}>{n}</Txt>
                  ))
                : <Txt variant="note" style={{ marginBottom: 0 }}>No objections on record.</Txt>}
            </View>
          </View>
        </Card>
      )}
      <PollControls vote={v} onChanged={load} />
      {!isElection && v.status === 'closed' && v.communityId && <Btn label="Suggest sending results" variant="secondary" onPress={() => nav.navigate('community-delivery', { communityId: v.communityId, sourceType: 'poll', sourceId: v.id })} />}

      {isElection && (
        <Callout tone="warning" title="Available for community decisions · Unverified">
          Candidate identity and results are not independently verified. Do not use for binding public-office elections.
        </Callout>
      )}

      {isElection && <ElectionManagementCard id={id} onChanged={() => void load()} />}

      {v.anonymous && v.anon && (
        <View accessibilityLiveRegion="polite">
          {v.anon.isPanelMember && (
            <Card style={{ padding: 12 }}>
              <Txt variant="note" style={{ marginBottom: 0 }}>
                You're on this vote's panel. While demOS runs it issues anonymous voting tokens for other members automatically.
              </Txt>
            </Card>
          )}
          {v.anon.smallElectorate && (
            <Card style={{ padding: 12 }}>
              <Txt variant="note" style={{ marginBottom: 0 }}>{SMALL_ELECTORATE}</Txt>
            </Card>
          )}
          {v.anon.disputed && (
            <Callout tone="warning" title="Disputed result">
              More ballots than voting tokens were issued, so this result is disputed.
            </Callout>
          )}
        </View>
      )}

      {/* ----- my vote: state, choice, change / withdraw ----- */}
      {v.anonymous && mine && mine.state !== 'none' && (
        <Card>
          <View accessibilityLiveRegion="polite">
            {withdrawn && (
              <Txt variant="p">
                {isElection
                  ? 'Your previous ballot was withdrawn. Choose again; your new ballot gets a new receipt.'
                  : 'Your previous vote was withdrawn. Choose again; your new vote gets a new receipt.'}
              </Txt>
            )}
            {!!stateLine && <Txt variant="note">{stateLine}</Txt>}
            {mine.state === 'awaiting-token' && v.status !== 'closed' && v.status !== 'cancelled' && (
              <Txt variant="label" accessibilityLabel={`Panel signatures ${mine.tokens.received} of ${mine.tokens.needed}`}>
                {mine.tokens.received} / {mine.tokens.needed}
              </Txt>
            )}
          </View>
          {!withdrawn && !!mine.choice && (
            <>
              <Txt variant="p" style={{ marginBottom: 2 }}>
                {mine.choice.ranking
                  ? mine.choice.ranking.map((o, i) => `${i + 1}. ${optText(o)}`).join('  ')
                  : (mine.choice.selections ?? []).map(optText).join(', ')}
              </Txt>
              {/* MOBILE-AUTHORED */}
              <Txt variant="note">Shown from this device only — your choice is kept in its encrypted storage.</Txt>
            </>
          )}
          {onDismiss && hasVoted && !changing && (
            <Btn label="Dismiss" onPress={onDismiss} />
          )}
          {canAct && hasVoted && !changing && (
            <>
              <Btn label="Change my vote" variant="secondary" disabled={busy}
                onPress={() => { setChanging(true); setPicked(mine.choice?.ranking ?? mine.choice?.selections ?? []); }} />
              <Txt variant="note" style={{ marginTop: 6 }}>{CHANGE_NOTE}</Txt>
            </>
          )}
          {canAct && !withdrawn && (
            <Btn label="Withdraw my vote" variant="ghost" disabled={busy} onPress={confirmWithdraw} style={{ marginTop: 4 }} />
          )}
        </Card>
      )}

      {v.anonymous && mine?.receipt && (mine.state === 'submitted' || mine.state === 'revealed') && (
        <ReceiptCard kind={kind} receipt={mine.receipt} />
      )}

      {/* ----- my attributed ballot (moderation review polls) ----- */}
      {!v.anonymous && hasVoted && !changing && (
        <Card>
          <Txt variant="p" style={{ marginBottom: 2 }}>
            Your vote: {(myChoice.length ? myChoice : []).map(optText).join(', ') || 'recorded'}
          </Txt>
          <Txt variant="note">This vote records your account — anyone holding the community’s records can see your choice.</Txt>
          {onDismiss && (
            <Btn label="Dismiss" onPress={onDismiss} />
          )}
          {canActAttributed && (
            <Btn label="Change my vote" variant="secondary" disabled={busy}
              onPress={() => { setChanging(true); setPicked(myChoice); }} />
          )}
        </Card>
      )}

      {/* ----- ballot ----- */}
      {showBallot && (
        <Card>
          {!!gateMessage && <Txt variant="note">{gateMessage}</Txt>}
          <Txt variant="note">
            {instruction}{v.votingOpen && !isElection ? ' You can change it until voting closes.' : ''}
          </Txt>
          {v.options.length === 0 ? (
            <Txt variant="note">{isElection ? 'No candidates on the ballot yet.' : 'No options yet.'}</Txt>
          ) : (
            <View accessibilityRole={mode === 'single' ? 'radiogroup' : undefined} accessibilityLabel={isElection ? 'Candidates' : 'Options'}>
              {v.options.map((o) => (
                <BallotRow
                  key={o.id}
                  label={o.text}
                  description={o.description}
                  mode={mode}
                  selected={picked.includes(o.id)}
                  rank={mode === 'ranked' ? picked.indexOf(o.id) + 1 || undefined : undefined}
                  disabled={!(v.anonymous ? canAct : canActAttributed) || busy}
                  onPress={() => toggle(o.id)}
                />
              ))}
            </View>
          )}
          {v.pollType === 'CONSENT' && picked.length === 1 &&
            ['Object', 'Agree with changes'].includes(optText(picked[0])) && (
            <Field
              label={optText(picked[0]) === 'Object'
                ? 'Your objection (optional, shown with the result without your name)'
                : 'What would make it acceptable? (optional, shown without your name)'}
              value={reasonNote} onChangeText={setReasonNote}
              placeholder={optText(picked[0]) === 'Object'
                ? 'Why this proposal cannot go ahead as it is'
                : 'The change that would let you agree'}
              multiline
            />
          )}
          {(v.anonymous ? canAct : canActAttributed) && (
            <View style={{ gap: 8 }}>
              <Btn label={busy ? castBusy : castLabel}
                onPress={v.anonymous ? confirmCast : () => { void doCast(); }}
                disabled={busy || picked.length === 0} />
              {changing && <Btn label="Cancel" variant="ghost" onPress={() => setChanging(false)} disabled={busy} />}
            </View>
          )}
        </Card>
      )}
      {!!actionErr && (
        <View accessibilityLiveRegion="assertive">
          <Callout tone="warning" title="Couldn't vote">{actionErr}</Callout>
        </View>
      )}

      {/* 5c/F: on a choice poll each option's proposer may publish one
          argument — identical styling for every option. */}
      {v.stage === 'choice' && (
        <Card>
          <Txt variant="h2">Arguments</Txt>
          {v.options.filter((o) => o.id !== `${v.id}|neither`).map((o) => {
            const arg = v.optionArguments?.[o.id];
            return (
              <View key={o.id} style={{ marginBottom: 10 }}>
                <Txt variant="h2" style={{ marginBottom: 2 }}>{o.text}</Txt>
                {arg ? (
                  <Txt variant="p" selectable style={{ marginBottom: 0 }}>{arg.text}</Txt>
                ) : o.mine ? (
                  <View>
                    <Field label="Your argument for this option" value={argDrafts[o.id] ?? ''}
                      onChangeText={(x) => setArgDrafts((d) => ({ ...d, [o.id]: x }))} multiline />
                    <Btn label="Publish argument" variant="secondary" disabled={busy || !(argDrafts[o.id] ?? '').trim()}
                      onPress={() => void publishOptionArg(o.id)} />
                  </View>
                ) : (
                  <Txt variant="note" style={{ marginBottom: 0 }}>No argument published.</Txt>
                )}
              </View>
            );
          })}
        </Card>
      )}

      {/* ----- results / closed-gated counts ----- */}
      <Card>
        {!!v.choice && (
          <Txt variant="p" accessibilityLiveRegion="polite" style={{ fontWeight: '600' }}>
            {v.choice.adopted
              ? `Adopted: ${v.choice.winnerLabel} · ${v.decisionEffect} · ranked choice, ${v.choice.ballots} ballots${v.choice.decidedRound ? `, decided in round ${v.choice.decidedRound}` : ''}`
              : `Not adopted · ranked choice, ${v.choice.ballots} ballots`}
          </Txt>
        )}
        {v.results ? (
          <View accessibilityLiveRegion="polite">
            {!!v.resultsNote && <Txt variant="note">{v.resultsNote}</Txt>}
            <Txt variant="p">
              {countedVoteText(kind, v.results.total, v)}
            </Txt>
            <Txt variant="note">{labelDecisionExplanation(v.results.tally.explanation, v.options)}</Txt>
            {!!v.results.tally.rounds?.length && <Txt variant="h2">Final round</Txt>}
            {v.results.options.map((o) => (
              <ResultRow
                key={o.id}
                label={o.text}
                count={o.count}
                total={v.results!.total}
                mine={!isElection && mineSet.has(o.id)}
                note={!isElection && !v.ranked && v.results!.total > 0 && o.count === leading ? 'Most votes so far' : undefined}
              />
            ))}
            {v.results.tally.rounds?.map(round => <View key={round.round}>
              <Txt variant="h2">Round {round.round} · {round.continuing} continuing ballots</Txt>
              {round.results.map(result => <Txt key={result.candidateId} variant="p">
                {optText(result.candidateId)}: {result.votes}{result.isEliminated ? ' · Eliminated' : result.isWinner ? ' · Winner' : ''}
              </Txt>)}
              {round.tieBroken && <Txt variant="note">Last-place tie: the option whose ID sorts last is eliminated.</Txt>}
            </View>)}
            {/* Round three: the place-group advisory notice. */}
            {!!v.placeNotice && <Txt variant="note" style={{ marginBottom: 0 }}>{v.placeNotice}</Txt>}
            {/* ADR 019 Sybil notice — web results block, verbatim. */}
            {v.publicCommunity && (
              <Txt variant="note" style={{ marginBottom: 0 }}>
                Public communities are open to join — results can include duplicate or fake accounts.
              </Txt>
            )}
          </View>
        ) : (
          <>
            {!!v.resultsNote && <Txt variant="p" accessibilityLiveRegion="polite">{v.resultsNote}</Txt>}
            {!showBallot && v.options.map((o) => (
              <View key={o.id} style={{ borderRadius: radius.sm, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: 'transparent' }}>
                <Txt variant="p" style={{ marginBottom: 0 }}>{o.text}</Txt>
                {!!o.description && <Txt variant="note" style={{ marginBottom: 0, marginTop: 2 }}>{o.description}</Txt>}
              </View>
            ))}
          </>
        )}
      </Card>

      <Txt variant="note" style={{ marginTop: 8 }}>{v.anonymous ? ANON_FOOTER : ATTRIBUTED_FOOTER}</Txt>
      {!v.votingOpen && !v.anonymous && !!gateMessage && <Txt variant="note">{gateMessage}</Txt>}
    </View>
  );
}
