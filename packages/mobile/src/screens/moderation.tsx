/**
 * M5d moderation screens — ports of the web's report flow
 * (components/report-button.tsx), ModeratedContent
 * (components/moderated-content.tsx) and the public ledger
 * (app/moderation/page.tsx). Copy is ported verbatim; the only wording
 * swap is "click" → "tap" on the reveal affordance.
 *
 * M6b: the review poll now carries a real deadline and removal is
 * decided only after it closes — For > Against AND the community's
 * quorum. While open the flagged/hidden notices carry "Removal review
 * closes {date}"; a closed review that failed shows "The community did
 * not vote to remove this." — the same wording as the web.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Text, TouchableOpacity, View } from 'react-native';
import {
  ApiError, REPORT_CATEGORIES, REPORT_LABELS, REPORT_LABELS_INLINE,
  reportContent, reportSummary, moderationLedger, purgeFromNode,
  type LedgerEntry, type ReportSummary,
} from '../node/api';
import { Btn, Callout, Card, Field, Loading, StatusChip, Txt, font } from '../ui';
import { Icon, useNav } from '../nav';
import { radius, TOUCH, useTheme } from '../theme';

import { accountReviewState, accountReviewAction, createAccountReview } from '../node/api/moderation';

function AccountReview({ initialTarget = '' }: { initialTarget?: string }) {
  const [target, setTarget] = useState(initialTarget); const [body, setBody] = useState('');
  const [state, setState] = useState<any>(null); const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  async function act(action: string, id = '', choice?: string) {
    setError('');
    try {
      if (action === 'flag') await reportContent(target, 'account', 'spam', body);
      else if (action === 'review2') await createAccountReview(target, 2);
      else if (action !== 'load') await accountReviewAction(target, id, action as 'ballot' | 'response' | 'appeal' | 'remove', choice ?? body);
      setState(await accountReviewState(target));
    } catch (e) { setError(errText(e)); }
  }
  return <Card>
    <Txt variant="h">Account review</Txt>
    <Txt>Human accounts must never be removed. Flag only suspected non-human accounts, with behavior evidence. A response is evidence for the panel, not a veto. Panel ballots are attributed.</Txt>
    <Field label="Account ID" value={target} onChangeText={v => { setTarget(v); setState(null); }} />
    <Field label="Behavior evidence or response" value={body} onChangeText={v => setBody(v.slice(0, 5000))} multiline />
    <Btn label="View review" onPress={() => act('load')} /><Btn label="Flag account" onPress={() => act('flag')} />
    {!!error && <Txt>{error}</Txt>}
    {state && <>
      {state.removed && <StatusChip label="Removed account" />}
      <Txt>{state.removed ? 'Removed account — new writes blocked; history retained.' : 'Account not removed.'}</Txt>
      {state.reviews.map((r: any) => <View key={r.id}>
        <Txt variant="h">{r.appealOf ? 'Appeal review' : 'Initial review'}</Txt>
        <Txt>Challenge closes {new Date(r.challengeEndsAt).toLocaleString()}. Voting closes {new Date(r.voteEndsAt).toLocaleString()}.</Txt>
        <Txt>Voting time remaining: {Math.max(0, Math.ceil((Date.parse(r.voteEndsAt) - now) / 1000))} seconds</Txt>
        <Txt>Outcome: {r.outcome.pending ? 'Pending' : r.outcome.passed ? 'Passed' : 'Not passed'}. {r.outcome.forCount} For / {r.outcome.againstCount} Against. Turnout required: {r.outcome.quorumRequired}; For required: {r.outcome.approvalRequired}.</Txt>
        <Txt>Behavior evidence</Txt>{r.evidence.map((e: any, i: number) => <Txt key={i}>{e?.reason || e?.category}</Txt>)}
        <Txt>Accused response</Txt>{r.responses.map((e: any) => <Txt key={e.id}>{e.body}</Txt>)}
        <Txt>Attributed panel ballots</Txt>{r.outcome.panel.map((id: string) => <Txt key={id}>{id}: {r.ballots.find((b: any) => b.authorId === id)?.choice ?? 'Not cast'}</Txt>)}
        <Btn label="Submit response" onPress={() => act('response', r.id)} />
        <Btn label="For" onPress={() => act('ballot', r.id, 'for')} /><Btn label="Against" onPress={() => act('ballot', r.id, 'against')} />
        {!r.appealOf && <><Btn label="Appeal" onPress={() => act('appeal', r.id)} /><Btn label="Start appeal review" onPress={() => act('review2', r.id)} /></>}
        <Txt>Appeal closes {new Date(r.appealEndsAt).toLocaleString()}. A fresh draw can include previous panel members.</Txt>
        {state.removalAllowed && !state.removed && <Btn label="Record passed removal" onPress={() => act('remove', r.id)} />}
      </View>)}
    </>}
  </Card>;
}

const inlineLabels = (categories: string[]) =>
  categories.map((c) => REPORT_LABELS_INLINE[c] ?? c).join(', ');

const errText = (e: unknown): string =>
  e instanceof ApiError ? (e.reason ?? e.message)
    : e instanceof Error ? e.message : String(e);

/* ------------------------------- ModeratedBlock ------------------------------ */

/**
 * ModeratedContent port: wraps user content with its moderation state.
 *   clean            → children, untouched
 *   flagged          → warning line + reveal toggle (each member chooses)
 *   hidden / removed → replaced by the web's notice; content never rendered
 */
export function ModeratedBlock({
  targetId, targetType = 'proposal', children, refreshKey,
}: {
  targetId: string; targetType?: string;
  children: React.ReactNode; refreshKey?: unknown;
}) {
  const t = useTheme();
  const nav = useNav();
  const [sum, setSum] = useState<ReportSummary | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [purged, setPurged] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeErr, setPurgeErr] = useState('');

  useEffect(() => {
    let alive = true;
    reportSummary(targetId, targetType)
      .then((s) => { if (alive) setSum(s); })
      // Web parity: a failed lookup renders as clean rather than hiding content.
      .catch(() => { if (alive) setSum({ status: 'clean', categories: [], count: 0, reviewPollId: null, reviewEndsAt: null, reviewOpen: false, reviewFailed: false }); });
    return () => { alive = false; };
  }, [targetId, targetType, refreshKey]);

  const status = purged ? 'purged' : (sum?.status ?? 'clean');
  if (status === 'clean') return <>{children}</>;

  // M6d: after a sovereign purge the content is gone from this node —
  // the fingerprint row on the ledger is the only trace.
  if (status === 'purged') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <Icon name="eye-off" color={t.mutedForeground} size={16} />
        <Text style={{ color: t.mutedForeground, fontSize: 14, fontStyle: 'italic', fontFamily: font.body(), flex: 1 }}>
          Purged from this node — content withheld by fingerprint.
        </Text>
      </View>
    );
  }

  if (status === 'hidden' || status === 'removed') {
    const illegal = sum!.categories.includes('illegal');
    return (
      <View style={{ marginBottom: 10 }}>
        <View accessibilityRole="text" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="eye-off" color={t.mutedForeground} size={16} />
          <Text style={{ color: t.mutedForeground, fontSize: 14, fontStyle: 'italic', fontFamily: font.body(), flex: 1 }}>
            {status === 'removed'
              ? 'Removed by community vote.'
              : `Hidden pending review — reported for ${inlineLabels(sum!.categories)}.`
                + (sum!.reviewOpen && sum!.reviewEndsAt
                  ? ` Removal review closes ${new Date(sum!.reviewEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`
                  : '')
                + (sum!.reviewFailed ? ' The community did not vote to remove this.' : '')}
          </Text>
        </View>
        {illegal && (
          <View style={{ marginTop: 4 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Purge from this node"
              disabled={purging}
              onPress={async () => {
                setPurging(true); setPurgeErr('');
                try {
                  await purgeFromNode(targetId, targetType);
                  setPurged(true);
                } catch (e) { setPurgeErr(errText(e)); }
                finally { setPurging(false); }
              }}
              style={{ minHeight: TOUCH, justifyContent: 'center' }}>
              <Text style={{ color: t.link, fontSize: 13, textDecorationLine: 'underline', fontFamily: font.body() }}>
                {purging ? 'Purging…' : 'Purge from this node'}
              </Text>
            </TouchableOpacity>
            {!!purgeErr && <Text style={{ color: t.destructive, fontSize: 12, fontFamily: font.body() }}>{purgeErr}</Text>}
          </View>
        )}
      </View>
    );
  }

  // flagged → soft-hide
  return (
    <View style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
        <Icon name="flag" color={t.warning} size={14} />
        <Text style={{ color: t.warning, fontSize: 13, fontFamily: font.body(), flexShrink: 1 }}>
          {`Flagged for ${inlineLabels(sum!.categories)} — under community review.`
            + (sum!.reviewOpen && sum!.reviewEndsAt
              ? ` Removal review closes ${new Date(sum!.reviewEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`
              : '')
            + (sum!.reviewFailed ? ' The community did not vote to remove this.' : '')}
        </Text>
        {!!sum?.reviewOpen && !!sum?.reviewPollId && (
          <TouchableOpacity
            accessibilityRole="link"
            accessibilityLabel="Vote on removal"
            onPress={() => nav.navigate('vote', { kind: 'poll', id: sum.reviewPollId })}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}>
            <Text style={{ color: t.link, fontSize: 13, textDecorationLine: 'underline', fontFamily: font.body() }}>
              Vote on removal
            </Text>
          </TouchableOpacity>
        )}
      </View>
      {revealed ? (
        <View>{children}</View>
      ) : (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Content flagged by members — tap to view"
          onPress={() => setRevealed(true)}
          style={{ minHeight: TOUCH, justifyContent: 'center' }}>
          {/* Web: "…click to view" — the phone's only wording change. */}
          <Text style={{ color: t.mutedForeground, fontSize: 14, fontStyle: 'italic', textDecorationLine: 'underline', textDecorationStyle: 'dotted', fontFamily: font.body() }}>
            Content flagged by members — tap to view
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/* -------------------------------- ReportScreen ------------------------------- */

/** ReportButton port as a pushed screen: the six web categories, an
 *  optional reason (≤500 chars — the POST slices it), then confirm. */
export function ReportScreen({ targetId, targetType = 'proposal' }: { targetId: string; targetType?: string }) {
  const t = useTheme();
  const nav = useNav();
  // Round three: a group can only be reported for claiming a place, and
  // 'place-claim' applies only to groups.
  const placeReport = targetType === 'community';
  const categories = placeReport
    ? ['place-claim']
    : REPORT_CATEGORIES.filter((c) => c !== 'place-claim');
  const [category, setCategory] = useState<string | null>(placeReport ? 'place-claim' : null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ status: string; categories: string[]; reviewPollId: string | null } | null>(null);

  const submit = async () => {
    if (!category) return;
    setBusy(true);
    setErr('');
    try {
      const r = await reportContent(targetId, targetType, category, reason || undefined);
      setDone(r);
      // ReportButton toast, verbatim.
      AccessibilityInfo.announceForAccessibility(placeReport
        ? 'Reported. Your report is shown on the group page.'
        : 'Reported. The community will review this.');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <View>
        <Txt variant="h">Reported</Txt>
        <Txt variant="p">{placeReport
          ? (done.reviewPollId
            ? 'Members will vote on whether this group speaks for a place. If they agree, it becomes a place group for good: advisory, with fixed rules.'
            : 'Your report is shown on the group page and in the moderation ledger. Only members can open a review.')
          : 'The community will review this.'}</Txt>
        {!placeReport && done.status !== 'clean' && (
          <Callout tone="warning">
            {done.status === 'removed'
              ? 'Removed by community vote.'
              : `Flagged for ${inlineLabels(done.categories)} — under community review.`}
          </Callout>
        )}
        {!!done.reviewPollId && (
          <Btn label={placeReport ? 'See the review vote' : 'See the removal vote'} variant="secondary"
            onPress={() => nav.navigate('vote', { kind: 'poll', id: done.reviewPollId })} />
        )}
        <View style={{ height: 8 }} />
        <Btn label="Back" variant="ghost" onPress={nav.goBack} />
      </View>
    );
  }

  return (
    <View>
      {/* ReportButton heading, verbatim. */}
      <Txt variant="h">{placeReport ? 'This group claims to speak for a place' : 'What rule does this break?'}</Txt>
      <Txt variant="note">
        {placeReport
          ? 'Report this group if it claims to speak for everyone in a place with its own government (a city, county, state or province, country, tribal nation or region) without being a place group. Your report is shown publicly; if you are a member, members then vote on whether it becomes a place group.'
          : 'The member decides what rule was broken; the community decides what happens next.'}
      </Txt>
      <View accessibilityRole="radiogroup" accessibilityLabel="Report category">
        {categories.map((c) => {
          const active = category === c;
          return (
            <TouchableOpacity
              key={c}
              accessibilityRole="radio"
              accessibilityLabel={REPORT_LABELS[c] ?? c}
              accessibilityState={{ selected: active, checked: active }}
              onPress={() => setCategory(c)}
              style={{
                minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 12,
                backgroundColor: t.card, borderRadius: radius.lg, paddingHorizontal: 14,
                marginBottom: 8, borderWidth: active ? 2 : 1, borderColor: active ? t.ring : t.border,
              }}>
              <View
                accessibilityElementsHidden importantForAccessibility="no"
                style={{
                  width: 22, height: 22, borderRadius: 11, borderWidth: 2,
                  borderColor: active ? t.ring : t.input,
                  backgroundColor: active ? t.ring : 'transparent',
                  alignItems: 'center', justifyContent: 'center',
                }}>
                <Text style={{ color: t.card, fontSize: 11, fontFamily: font.bold(), fontWeight: '700' }}>{active ? '✓' : ''}</Text>
              </View>
              <Text style={{ color: t.foreground, fontSize: 15, fontFamily: font.semi(), fontWeight: '600' }}>
                {REPORT_LABELS[c] ?? c}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Field
        label="Anything to add? (optional, 500 characters max)"
        value={reason}
        onChangeText={(v) => setReason(v.slice(0, 500))}
        multiline
        placeholder="Context for the reviewers" />
      {!!err && (
        <View accessibilityLiveRegion="assertive">
          <Callout tone="warning" title="Could not report">{err}</Callout>
        </View>
      )}
      <Btn label={busy ? 'Reporting…' : 'Send report'} disabled={!category || busy} onPress={submit} />
      <View style={{ height: 8 }} />
      <Btn label="Cancel" variant="ghost" onPress={nav.goBack} disabled={busy} />
    </View>
  );
}

/* ----------------------------- ModerationLedger ----------------------------- */

/** app/moderation/page.tsx — the public moderation ledger: every flag,
 *  every outcome, in the open. Reporter ids never leave the node view
 *  (moderationLedger strips them before anything renders). */
export function ModerationLedgerScreen() {
  const t = useTheme();
  const nav = useNav();
  const [selectedAccount, setSelectedAccount] = useState('');
  const [reports, setReports] = useState<LedgerEntry[] | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { setReports(await moderationLedger()); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setReports([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <Icon name="shield" color={t.primary} size={24} />
        <Txt variant="h" style={{ marginBottom: 0, flex: 1 }}>Moderation ledger</Txt>
      </View>
      <Txt variant="note">
        Every report and its outcome — in the open. What gets flagged, hidden,
        or removed is decided by members, and visible to everyone.
      </Txt>

      <AccountReview key={selectedAccount} initialTarget={selectedAccount} />
      {reports === null ? (
        err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading reports" />
      ) : reports.length === 0 ? (
        <Card>
          <Txt variant="note" style={{ marginBottom: 0 }}>
            Nothing has been flagged yet. That can mean healthy conversation —
            or that nobody knows they can. The flag button lives on every
            proposal, poll, and comment.
          </Txt>
        </Card>
      ) : (
        reports.map((r) => (
          <Card key={String(r.id)} style={{ paddingVertical: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Icon name={r.kind === 'purge' ? 'eye-off' : 'flag'} color={r.kind === 'purge' ? t.destructive : t.brand.amber} size={14} />
                <Txt variant="p" style={{ marginBottom: 0, flexShrink: 1, fontFamily: font.medium() }}>
                  {r.kind === 'purge' ? 'Content purge' : `${REPORT_LABELS[r.category] ?? r.category} report`}
                </Txt>
              </View>
              <Txt variant="note" style={{ marginBottom: 0, fontSize: 12 }}>
                {r.createdAt ? new Date(String(r.createdAt)).toLocaleString() : ''}
              </Txt>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
              <StatusChip label={String(r.targetType ?? 'content')} />
              {r.kind === 'purge' ? (
                // ADR 043: attributed to the purging node account; the
                // fingerprint is all that is ever published.
                <Txt variant="note" style={{ marginBottom: 0, flexShrink: 1 }}>
                  purged by {String(r.authorId)} — content withheld by fingerprint{r.sealed ? ' (sealed)' : ''}
                </Txt>
              ) : (
                <>
                  {r.targetType === 'account' && <Txt>{String(r.status)}: {(r.outcomes as any[])?.map(o => o.pending ? 'Pending' : o.passed ? 'Passed' : 'Not passed').join(' / ')}</Txt>}
                  <TouchableOpacity
                    accessibilityRole="link"
                    accessibilityLabel={`View flagged content, ${r.targetType}`}
                    onPress={() => r.targetType === 'account' ? setSelectedAccount(String(r.targetId)) : r.targetType === 'poll'
                      ? nav.navigate('vote', { kind: 'poll', id: String(r.targetId) })
                      : nav.navigate('proposal', { id: String(r.targetId) })}
                    style={{ minHeight: TOUCH, justifyContent: 'center' }}>
                    <Text style={{ color: t.link, fontSize: 13, textDecorationLine: 'underline', fontFamily: font.body() }}>
                      View flagged content
                    </Text>
                  </TouchableOpacity>
                  {!!r.reason && (
                    <Txt variant="note" style={{ marginBottom: 0, flexShrink: 1 }}>— “{String(r.reason)}”</Txt>
                  )}
                </>
              )}
            </View>
          </Card>
        ))
      )}
    </View>
  );
}
