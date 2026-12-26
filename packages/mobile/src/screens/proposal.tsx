/**
 * Proposal screen — read + interact: edit (author/admin/editor only),
 * revision history, second/unsecond, collaborator invite/answer/revoke,
 * attachment list, and threaded comments with own reply + own delete
 * (tombstone). Semantics mirror api/proposals/[id] + its subroutes and
 * api/comments — every action is the account's own record through
 * write.ts, so the engine has the last word on permission.
 */
import { TourStart, TourTarget } from '../tour';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import {
  addComment, answerCollaboratorInvite, deleteComment, getProposal,
  inviteCollaborator, listComments, revokeCollaborator, secondProposal,
  ApiError, PROPOSAL_FROZEN_MESSAGE,
  getChallenge, submitChallenge, supportChallenge,
  getFollowThrough, nameFollowThrough, updateFollowThrough, getCommunity,
  type ChallengeState, type FollowThrough,
  type CommentItem, type ProposalDetail,
} from '../node/api';
import { describeLinksChange } from '../vendor/core/records/links';
import { getDataRevision, onStatusChange } from '../node/node';
import { Btn, Card, Callout, Field, StatusChip, Empty, Loading, Txt } from '../ui';
import { useNav } from '../nav';
import { shareLocalAttachment } from '../node/attachment-files';
import { richTextToPlain } from '../vendor/core/rich-text';
import { openProposalVote } from '../node/api/votes';
import {
  editProposal, listSuggestions, suggestChange, respondToSuggestion,
  putForwardAlternative, type SuggestionBoard,
} from '../node/api/proposals';
import { useTheme, TOUCH } from '../theme';
import { shortDid } from './community';
import { ModeratedBlock } from './moderation';
import { watchRevision } from './watch-revision';

function errText(e: unknown): string {
  if (e instanceof ApiError) {
    const r = e.reason ?? e.code;
    switch (r) {
      case 'frozen': return PROPOSAL_FROZEN_MESSAGE;
      case 'not-author': return 'You do not have permission to do that on this proposal.';
      case 'owner-second': return "You can't second your own proposal.";
      case 'owner-cannot-collaborate': return 'The author already owns this proposal.';
      case 'members-only': return 'Only community members can do that here.';
      case 'device-locked': return 'Unlock the device to write.';
      case 'bad-body': return 'Comments can be up to 5,000 characters.';
      case 'target-unreadable': return 'This discussion is not open to your account.';
      case 'missing-target': return 'That proposal is not on this device.';
      case 'already-invited': return 'That account has already been invited.';
      case 'not-found': return 'Not found on this device.';
      default: return `Couldn't complete (${r}).`;
    }
  }
  return e instanceof Error ? e.message : String(e);
}

/** 5c: the suggestion board on a governed proposal — suggest a change,
 *  author accept/decline (48 h silence counts as declined), and putting
 *  a declined suggestion forward as a ranked-choice alternative. Also
 *  shows the superseded-round notice and the round list. */
function SuggestionsCard({
  p, busy, act, nav,
}: {
  p: ProposalDetail; busy: boolean;
  act: (fn: () => Promise<unknown>) => () => Promise<void>;
  nav: ReturnType<typeof useNav>;
}) {
  const [board, setBoard] = useState<SuggestionBoard | null>(null);
  const [editing, setEditing] = useState(false);
  const [sTitle, setSTitle] = useState('');
  const [sBody, setSBody] = useState('');
  const [sNote, setSNote] = useState('');

  const load = useCallback(async () => {
    try { setBoard(await listSuggestions(p.id)); } catch { setBoard(null); }
  }, [p.id]);
  useEffect(() => { void load(); }, [load]);

  if (!board?.governed) return null;
  const isAuthor = p.myRole === 'owner';
  const roundLabel = (r: SuggestionBoard['rounds'][number]) =>
    r.stage === 'consent' ? `Consent round ${r.round ?? 1}`
      : r.stage === 'objection-vote' ? 'Objection vote'
      : r.stage === 'choice' ? 'Ranked choice'
      : r.stage === 'challenge-vote' ? 'Challenge vote' : 'Decision vote';

  return (
    <Card>
      {board.supersededRounds > 0 && (
        <Callout tone="info">The text changed, so responses started again.</Callout>
      )}
      {board.rounds.length > 1 && (
        <View style={{ marginBottom: 10 }}>
          {board.rounds.map((r) => (
            <TouchableOpacity key={r.id} accessibilityRole="button"
              onPress={() => nav.navigate('vote', { kind: 'poll', id: r.id })}
              style={{ minHeight: TOUCH, justifyContent: 'center' }}>
              <Txt variant="note" style={{ marginBottom: 0, textDecorationLine: 'underline' }}>
                {roundLabel(r)}{r.superseded ? ' — superseded' : r.endDate && Date.parse(r.endDate) < Date.now() ? ' — closed' : ' — open'}
              </Txt>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Txt variant="h2">Suggested changes</Txt>
      {!!board.cutoff && (
        <Txt variant="note">
          Suggestions and alternatives close {new Date(board.cutoff).toLocaleString()}.
        </Txt>
      )}
      {!isAuthor && board.textChangeable === true && !editing && (
        <Btn label="Suggest a change" variant="secondary" disabled={busy}
          onPress={() => { setSTitle(p.title); setSBody(p.summary); setEditing(true); }} />
      )}
      {editing && (
        <View style={{ marginBottom: 10 }}>
          <Field label="Title" value={sTitle} onChangeText={setSTitle} />
          <Field label="Replacement text" value={sBody} onChangeText={setSBody} multiline />
          <Field label="A note for the author (optional)" value={sNote} onChangeText={setSNote} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Btn label="Record suggestion" disabled={busy || !sBody.trim()}
                onPress={act(async () => {
                  await suggestChange(p.id, { title: sTitle, body: sBody, note: sNote });
                  setEditing(false); setSNote('');
                  await load();
                })} />
            </View>
            <View style={{ flex: 1 }}>
              <Btn label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
            </View>
          </View>
        </View>
      )}
      {board.suggestions.length === 0 && !editing && (
        <Txt variant="note">No suggested changes yet.</Txt>
      )}
      {board.suggestions.map((s) => (
        <View key={s.id} style={{ backgroundColor: 'rgba(0,0,0,0.04)', borderRadius: 12, padding: 10, marginBottom: 8 }}>
          {!!s.title && <Txt variant="h2" style={{ marginBottom: 2 }}>{s.title}</Txt>}
          <Txt variant="p" selectable style={{ marginBottom: 4 }}>{s.body}</Txt>
          {!!s.note && <Txt variant="note" style={{ fontStyle: 'italic' }}>{s.note}</Txt>}
          <Txt variant="note">
            {s.response
              ? s.response.accepted ? 'Accepted and applied' : `Declined${s.response.reason ? `: ${s.response.reason}` : ''}`
              : s.declined ? 'Declined (no answer within 48 hours)'
              : "Awaiting the author's answer — counts as declined after 48 hours"}
          </Txt>
          {isAuthor && !s.response && !s.declined && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Btn label="Accept" variant="secondary" disabled={busy}
                  onPress={act(async () => { await respondToSuggestion(p.id, s.id, true); await load(); })} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn label="Decline" variant="ghost" disabled={busy}
                  onPress={act(async () => { await respondToSuggestion(p.id, s.id, false); await load(); })} />
              </View>
            </View>
          )}
          {!isAuthor && s.declined && !s.alternative && (
            <Btn label="Put forward as an alternative" variant="secondary" disabled={busy}
              onPress={act(async () => { await putForwardAlternative(p.id, s.id); await load(); })} />
          )}
          {!!s.alternative && (
            <Txt variant="note">
              {s.alternative.counted ? 'On the ranked-choice ballot' : 'Recorded as an alternative (the 3 earliest count)'}
            </Txt>
          )}
        </View>
      ))}
    </Card>
  );
}

function Comment({
  c, depth = 0, onReply, onDelete, onReport, tick,
}: { c: CommentItem; depth?: number; onReply: (c: CommentItem) => void; onDelete: (c: CommentItem) => void; onReport: (c: CommentItem) => void; tick: number }) {
  const t = useTheme();
  return (
    <View style={{ marginLeft: depth * 16, marginBottom: 10 }}>
      <View style={{ backgroundColor: t.surface2, borderRadius: 12, padding: 10 }}>
        <Txt variant="note" style={{ marginBottom: 2 }}>
          {c.authorName ?? shortDid(c.authorId)}
          {c.createdAt ? ` · ${new Date(c.createdAt).toLocaleDateString()}` : ''}
          {c.edited ? ' · edited' : ''}
        </Txt>
        {/* ModeratedContent port: flagged blurs behind a tap-to-view;
            hidden/removed never render the words. */}
        <ModeratedBlock targetId={c.id} targetType="comment" refreshKey={tick}>
          <Txt variant="p" selectable style={{ marginBottom: 6 }}>{c.body}</Txt>
        </ModeratedBlock>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {depth === 0 && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Reply to ${c.authorName ?? 'comment'}`}
              onPress={() => onReply(c)}
              style={{ minHeight: TOUCH, justifyContent: 'center' }}>
              <Text style={{ color: t.link, fontSize: 14 }}>Reply</Text>
            </TouchableOpacity>
          )}
          {c.mine && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete your comment"
              onPress={() => onDelete(c)}
              style={{ minHeight: TOUCH, justifyContent: 'center' }}>
              <Text style={{ color: t.destructive, fontSize: 14 }}>Delete</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity accessibilityRole="button"
            accessibilityLabel={`Report this comment`}
            accessibilityHint="Opens the report form — flagging is public on the moderation ledger"
            onPress={() => onReport(c)}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}>
            <Text style={{ color: t.mutedForeground, fontSize: 14 }}>Report</Text>
          </TouchableOpacity>
        </View>
      </View>
      {c.replies.map((r) => (
        <Comment key={r.id} c={r} depth={depth + 1} onReply={onReply} onDelete={onDelete} onReport={onReport} tick={tick} />
      ))}
    </View>
  );
}

export function ProposalScreen({ id }: { id: string }) {
  const t = useTheme();
  const nav = useNav();
  const [p, setP] = useState<ProposalDetail | null>(null);
  const [comments, setComments] = useState<CommentItem[] | null>(null);
  const [err, setErr] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [actionErr, setActionErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [draft, setDraft] = useState('');
  const [inviteDid, setInviteDid] = useState('');
  // Bumped on every load so ModeratedBlock refreshes after a report.
  const [tick, setTick] = useState(0);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    const [proposal, thread] = await Promise.allSettled([getProposal(id), listComments(id)]);
    if (current !== request.current) return;
    if (proposal.status === 'fulfilled') {
      setP(proposal.value);
      setNotFound(false);
      setErr('');
    } else {
      const e = proposal.reason;
      if (e instanceof ApiError && (e.code === 'not-found' || e.code === 'members-only')) setNotFound(true);
      else setErr(e instanceof Error ? e.message : String(e));
    }
    setComments(thread.status === 'fulfilled' ? thread.value : []);
    setTick((x) => x + 1);
  }, [id]);

  useEffect(() => {
    const stop = watchRevision({
      read: async () => getDataRevision(),
      subscribe: onStatusChange,
      onChange: () => void load(),
    });
    void load();
    return () => { stop(); request.current++; };
  }, [load]);

  const act = (fn: () => Promise<unknown>) => async () => {
    setActionErr('');
    setBusy(true);
    try { await fn(); await load(); }
    catch (e) { setActionErr(errText(e)); }
    finally { setBusy(false); }
  };

  const postComment = act(async () => {
    await addComment(id, draft, replyTo?.id);
    setDraft('');
    setReplyTo(null);
  });

  const confirmDelete = (c: CommentItem) => {
    Alert.alert('Delete comment?', 'This hides your comment; the signed record stays in history.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void act(() => deleteComment(c.id))() },
    ]);
  };

  if (notFound) return <Empty>This proposal isn't readable from this device. It may not have synced here yet, or it's members-only.</Empty>;
  if (!p) return err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading proposal" />;

  const canManage = p.myRole === 'owner' || p.myRole === 'admin';
  const canSecond = !p.frozen && p.authorId !== null && p.myRole !== 'owner' && p.stage !== 'draft' && p.stage !== 'archived';

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 4 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="h" style={{ marginBottom: 2 }}>{p.title}</Txt>
        </View>
        <StatusChip label={p.stageLabel} />
      </View>
      {!!p.summary && <Txt variant="p" selectable>{richTextToPlain(p.summary, true)}</Txt>}
      {!!p.autoSubmitTo && <Callout tone="info" title="Delivery is part of this proposal">A passing decision authorizes a results package for the named institution. It does not send anything automatically.</Callout>}
      {!!p.submissionNotice && <Callout tone="warning" title="Delivery package pending">{p.submissionNotice}</Callout>}
      <Txt variant="note">
        Version {p.versionCount} · {p.seconds} of {p.secondsRequired} second{p.secondsRequired === 1 ? '' : 's'} · by {p.authorName ?? shortDid(p.authorId)}
      </Txt>
      {!!p.responses && (
        <Txt variant="note" accessibilityLiveRegion="polite">
          {p.responses.responded} of {p.responses.eligible} have responded
          {p.responses.closes ? ` · closes ${new Date(p.responses.closes).toLocaleString()}` : ''}
        </Txt>
      )}
      {!!p.decisionOutcome && (
        <Txt variant="p" accessibilityLiveRegion="polite" style={{ fontWeight: '600' }}>
          {p.decisionOutcome.text}
        </Txt>
      )}
      {!!p.decisionOutcome && (
        <DecisionExtras proposalId={p.id} isAuthor={p.myRole === 'owner'} communityId={p.communityId}
          busy={busy} act={act} />
      )}

      {!!actionErr && (
        <Txt variant="err" accessibilityLiveRegion="assertive" accessibilityRole="alert">{actionErr}</Txt>
      )}

      {p.stage === 'ready' && !p.decisionPollId && <Card>
        <Txt variant="note">New decision votes use anonymous tokens and relays; reachable peers are needed.</Txt>
        {!p.canOpenVote && p.discussionEndsAt && Date.parse(p.discussionEndsAt) > Date.now() && <Txt variant="note">Discussion continues until {new Date(p.discussionEndsAt).toLocaleString()}.</Txt>}
      </Card>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {p.canEdit && !p.linksChange && (
          <Btn label="Edit" variant="secondary" disabled={p.frozen || busy}
            onPress={() => nav.navigate('edit-proposal', { id: p.id })} />
        )}
        {canManage && p.stage === 'draft' && <Btn label="Publish proposal" disabled={busy} onPress={act(() => editProposal(p.id, { title: p.title, status: 'published' }))} />}
        {p.stage === 'ready' && !p.decisionPollId && <Btn label="Open decision vote" disabled={busy || !p.canOpenVote} onPress={() => Alert.alert('Open a For/Against vote?', 'This freezes the proposal text and snapshots the electorate. The current discussion and seconds requirements must be satisfied.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Open anonymous vote', onPress: () => void act(async () => { const vote = await openProposalVote(p.id); nav.navigate('vote', { kind: 'poll', id: vote.id }); })() },
        ])} />}
        {canManage && (!p.frozen || p.stage === 'closed') && p.stage !== 'archived' && <Btn label="Archive proposal" variant="ghost" disabled={busy} onPress={() => Alert.alert('Archive proposal?', 'It will no longer be active; its signed history is retained.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: () => void act(() => editProposal(p.id, { title: p.title, status: 'archived' }))() },
        ])} />}
        {p.communityId && ['closed', 'archived'].includes(p.stage) && <Btn label="Suggest sending results" variant="secondary" onPress={() => nav.navigate('community-delivery', { communityId: p.communityId, sourceType: 'proposal', sourceId: p.id })} />}
        <Btn label="History" variant="secondary"
          onPress={() => nav.navigate('proposal-versions', { id: p.id })} />
        {canSecond && (<TourTarget id="proposal-second">
          <Btn
            label={busy ? 'Working…' : p.secondedByMe ? 'Withdraw second' : 'Second this proposal'}
            variant={p.secondedByMe ? 'ghost' : 'primary'}
            disabled={busy}
            onPress={act(() => secondProposal(p.id))} />
          {!p.secondedByMe && <TourStart id="proposal-page" />}
        </TourTarget>)}
        <Btn label="Report" variant="ghost"
          onPress={() => nav.navigate('report', { targetId: p.id, targetType: 'proposal' })} />
      </View>
      {p.frozen && (
        <Callout tone="neutral">{PROPOSAL_FROZEN_MESSAGE}</Callout>
      )}

      {p.invitedByMe && (
        <Card>
          <Txt variant="h2">You've been invited to collaborate</Txt>
          <Txt variant="note">Accepting lets you edit this proposal with the author.</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Btn label="Accept" disabled={busy} onPress={act(() => answerCollaboratorInvite(p.id, true))} />
            </View>
            <View style={{ flex: 1 }}>
              <Btn label="Decline" variant="ghost" disabled={busy} onPress={act(() => answerCollaboratorInvite(p.id, false))} />
            </View>
          </View>
        </Card>
      )}

      {p.linksChange && (
        <Callout tone="info" title="Proposed change to where we talk">
          {describeLinksChange(p.linksChange).join('\n')}
        </Callout>
      )}

      {p.governed && <SuggestionsCard p={p} busy={busy} act={act} nav={nav} />}

      {p.sections.length > 0 && (
        <Card>
          <Txt variant="h2">Current text</Txt>
          <ModeratedBlock targetId={p.id} targetType="proposal" refreshKey={tick}>
            {p.sections.map((s, i) => (
              <View key={i} style={{ marginBottom: 10 }}>
                {!!s.title && <Txt variant="h2">{s.title}</Txt>}
                <Txt variant="p" selectable style={{ marginBottom: 0 }}>{richTextToPlain(s.content, true)}</Txt>
              </View>
            ))}
          </ModeratedBlock>
        </Card>
      )}

      {p.attachments.length > 0 && (
        <Card>
          <Txt variant="h2">Attachments</Txt>
          {p.attachments.map((a) => (
            <View key={a.id} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
              <Txt variant="p" style={{ marginBottom: 0 }}>{a.name}</Txt>
              <Txt variant="note" style={{ marginBottom: 0 }}>
                {[a.type, a.size !== null ? `${a.size} bytes` : null].filter(Boolean).join(' · ') || 'reference'}
              </Txt>
              {!!a.storageName && <Btn label="Open or share local file" variant="secondary" disabled={busy} onPress={() => Alert.alert('Open or share this file?',
                'This hands the file to another application. For private community information, share only with intended recipients. File bytes must already be on this device.', [
                  { text: 'Cancel', style: 'cancel' }, { text: 'Choose application', onPress: act(() => shareLocalAttachment(p.id, a.id)) },
                ])} />}
            </View>
          ))}
        </Card>
      )}

      {p.collaborators.length > 0 && (
        <Card>
          <Txt variant="h2">Collaborators</Txt>
          {p.collaborators.map((c) => (
            <View key={c.userId} style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="p" style={{ marginBottom: 0 }} selectable>{c.name ?? shortDid(c.userId)}</Txt>
                <Txt variant="note" style={{ marginBottom: 0 }}>
                  {c.role} · {c.status === 'pending' ? 'invited' : c.status}
                </Txt>
              </View>
              {canManage && (
                <TouchableOpacity accessibilityRole="button"
                  accessibilityLabel={`Revoke ${c.name ?? 'collaborator'}`}
                  disabled={busy}
                  onPress={act(() => revokeCollaborator(p.id, c.userId))}
                  style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center' }}>
                  <Text style={{ color: t.destructive, fontSize: 14 }}>Revoke</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </Card>
      )}

      {canManage && !p.frozen && (
        <Card>
          <Txt variant="h2">Invite a collaborator</Txt>
          <Txt variant="note">
            Paste the account DID of the person you want to invite. They'll see the invite when the proposal reaches their device.
          </Txt>
          <Field label="Account DID" value={inviteDid} onChangeText={setInviteDid} placeholder="did:…" />
          <Btn label="Send invite" variant="secondary" disabled={busy || !inviteDid.trim()}
            onPress={act(async () => { await inviteCollaborator(p.id, inviteDid.trim(), 'editor'); setInviteDid(''); })} />
        </Card>
      )}

      {!!p.decisionPollId && (
        <Card style={{ padding: 12 }}>
          <Txt variant="note" style={{ marginBottom: 0 }}>
            This proposal has a decision vote. Find it under the community's Decisions tab.
          </Txt>
        </Card>
      )}

      <Card>
        <Txt variant="h2">Comments</Txt>
        {comments === null ? <Loading label="Loading comments" /> :
          comments.length === 0 ? <Empty>No comments yet.</Empty> :
          comments.map((c) => (
            <Comment key={c.id} c={c} onReply={setReplyTo} onDelete={confirmDelete}
              onReport={(cc) => nav.navigate('report', { targetId: cc.id, targetType: 'comment' })}
              tick={tick} />
          ))}
        {p.stage !== 'archived' && (
          <View>
            {!!replyTo && (
              <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, gap: 8 }}>
                <Txt variant="note" style={{ flex: 1, marginBottom: 0 }}>
                  Replying to {replyTo.authorName ?? shortDid(replyTo.authorId)}
                </Txt>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel reply"
                  onPress={() => setReplyTo(null)}
                  style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center' }}>
                  <Text style={{ color: t.mutedForeground, fontSize: 16 }}>✕</Text>
                </TouchableOpacity>
              </View>
            )}
            <Field
              label={replyTo ? 'Your reply' : 'Add a comment'}
              value={draft} onChangeText={setDraft} multiline
              placeholder="Keep it constructive (5,000 characters max)" />
            <Btn label={busy ? 'Posting…' : replyTo ? 'Post reply' : 'Post comment'}
              variant="secondary" disabled={busy || !draft.trim()} onPress={postComment} />
          </View>
        )}
      </Card>
    </View>
  );
}

/** 5b/I+J: challenge and follow-through under a decided proposal —
 *  the web's DecisionExtras block. */
const FOLLOW_LABEL: Record<FollowThrough['status'], string> = {
  'proposed': 'Waiting for the named member to accept',
  'not-started': 'Not started',
  'under-way': 'Under way',
  'done': 'Done',
};

function DecisionExtras({ proposalId, isAuthor, communityId, busy, act }: {
  proposalId: string;
  isAuthor: boolean;
  communityId: string | null;
  busy: boolean;
  act: (fn: () => Promise<unknown>) => () => void;
}) {
  const [ch, setCh] = useState<ChallengeState | null>(null);
  const [ft, setFt] = useState<FollowThrough | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    const [c, f] = await Promise.allSettled([getChallenge(proposalId), getFollowThrough(proposalId)]);
    setCh(c.status === 'fulfilled' ? c.value : null);
    setFt(f.status === 'fulfilled' ? f.value : null);
  }, [proposalId]);
  useEffect(() => { void load(); }, [load]);

  const decided = ch && ['adopted', 'not-adopted', 'challenged', 'overturned', 'confirmed', 'kept-after-review'].includes(ch.outcomeState ?? '');
  if (!decided || !ch) return null;
  const windowOpen = ch.closedAt != null && Date.now() <= ch.closedAt + ch.windowDays * 86400000;
  const challengeable = windowOpen && ['adopted', 'not-adopted'].includes(ch.outcomeState ?? '');

  const pickResponsible = async () => {
    if (!communityId) return;
    const c = await getCommunity(communityId);
    const members = (c.members ?? []).filter((m) => m.role === 'owner' || m.role === 'member');
    if (!members.length) return;
    Alert.alert('Name the responsible member', 'Who carries this decision out?', [
      { text: 'Cancel', style: 'cancel' },
      ...members.slice(0, 8).map((m) => ({
        text: m.name ?? shortDid(m.accountId),
        onPress: () => void act(() => nameFollowThrough(proposalId, m.accountId))(),
      })),
    ]);
  };

  return (
    <Card>
      {ch.challenge ? (
        <View style={{ gap: 8 }}>
          <Txt variant="h2">
            {ch.met ? 'Challenged — a challenge vote is opening' : `Challenged — ${ch.supportCount} of ${Math.max(1, ch.needed)} supporting members`}
          </Txt>
          <Txt variant="note" style={{ marginBottom: 0 }}>{ch.challenge.reason}</Txt>
          {!ch.iSupport && !ch.met && (
            <Btn label="Support this challenge" variant="secondary" disabled={busy}
              onPress={act(async () => { await supportChallenge(ch.challenge!.id); await load(); })} />
          )}
        </View>
      ) : challengeable ? (
        <View style={{ gap: 8 }}>
          <Txt variant="h2">Challenge this outcome</Txt>
          <Txt variant="note" style={{ marginBottom: 0 }}>
            If enough members support a challenge within {ch.windowDays} days of the decision, the outcome is put to a challenge vote.
          </Txt>
          <Field label="Reason for the challenge" value={reason} onChangeText={setReason}
            placeholder="Why should this outcome be reconsidered?" multiline />
          <Btn label="Publish challenge" variant="secondary" disabled={busy || !reason.trim()}
            onPress={act(async () => { await submitChallenge(proposalId, reason); setReason(''); await load(); })} />
        </View>
      ) : null}

      {ch.outcomeState === 'adopted' && (
        <View style={{ gap: 8, marginTop: ch.challenge || challengeable ? 12 : 0 }}>
          <Txt variant="h2">Follow-through</Txt>
          {ft ? (
            <>
              <Txt variant="note" style={{ marginBottom: 0 }}>
                {ft.responsibleName ?? shortDid(ft.responsibleId)} is responsible · {FOLLOW_LABEL[ft.status]}
              </Txt>
              {ft.mine && (
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {ft.status === 'proposed' && (
                    <Btn label="Accept" variant="secondary" disabled={busy}
                      onPress={act(async () => { await updateFollowThrough(proposalId, 'not-started'); await load(); })} />
                  )}
                  {ft.status === 'not-started' && (
                    <Btn label="Mark under way" variant="secondary" disabled={busy}
                      onPress={act(async () => { await updateFollowThrough(proposalId, 'under-way'); await load(); })} />
                  )}
                  {ft.status === 'under-way' && (
                    <Btn label="Mark done" variant="secondary" disabled={busy}
                      onPress={act(async () => { await updateFollowThrough(proposalId, 'done'); await load(); })} />
                  )}
                </View>
              )}
            </>
          ) : isAuthor ? (
            <>
              <Txt variant="note" style={{ marginBottom: 0 }}>Name the member responsible for carrying this out.</Txt>
              <Btn label="Choose a member" variant="secondary" disabled={busy}
                onPress={() => void pickResponsible()} />
            </>
          ) : (
            <Txt variant="note" style={{ marginBottom: 0 }}>No member has been named yet.</Txt>
          )}
        </View>
      )}
    </Card>
  );
}
