/**
 * Community detail (pushed route) — Proposals / Decisions / Members
 * tabs as a chip-styled switcher; join button for non-members.
 */
import { TourStart, TourTarget } from '../tour';
import { richTextToPlain } from '../vendor/core/rich-text';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  getCommunity, joinCommunity, listProposals, listVotes, describeRules, me,
  isCommunityMuted, setCommunityMuted, GLOBAL_COMMUNITY_ID,
  ApiError, CONTEXT_LABEL,
  listGlobalPolls, getRegister, getRoles, postRoleAction,
  type CommunityDetail, type ProposalSummary, type VoteSummary,
  type GpollPollView, type GpollState, type RegisterEntry, type RolesView,
} from '../node/api';
import { getDataRevision, onStatusChange } from '../node/node';
import { Card, Btn, Txt, ListRow, Callout, StatusChip, Toggle, Empty, Loading, Field, font } from '../ui';
import { useGpollCatchingUp } from './use-catching-up';
import { ActivityFeed } from './activity-feed';
import { watchRevision } from './watch-revision';
import { useNav, Icon } from '../nav';
import { useTheme, radius } from '../theme';
import { myVoteChip } from './vote';
import { PlaceStatus } from './place-status';
import { CommunityLinksRow } from './community-links';

export function shortDid(did: string | null | undefined): string {
  if (!did) return '—';
  return did.length > 24 ? `${did.slice(0, 18)}…${did.slice(-4)}` : did;
}

type DetailTab = 'proposals' | 'decisions' | 'members' | 'roles';
const DETAIL_TABS: { key: DetailTab; label: string }[] = [
  { key: 'proposals', label: 'Proposals' },
  { key: 'decisions', label: 'Decisions' },
  { key: 'members', label: 'Members' },
  { key: 'roles', label: 'Roles' },
];

const ROLE_PHASE_LABEL: Record<string, string> = {
  nominations: 'Nominations open',
  'nominations-reopen': 'Nominations reopened',
  'election-pending': 'Election being set up',
  'election-open': 'Election running',
  asking: 'Asking drawn members',
  filled: 'Filled',
  vacant: 'No one accepted',
};

function RolesTab({ communityId, revision }: { communityId: string; revision: number }) {
  const nav = useNav();
  const [data, setData] = useState<RolesView | null>(null);
  const [err, setErr] = useState('');
  const [nomineeFor, setNomineeFor] = useState('');
  const [statementFor, setStatementFor] = useState('');
  const [text, setText] = useState('');
  const [questionFor, setQuestionFor] = useState('');
  const [reportFor, setReportFor] = useState('');
  const [myId, setMyId] = useState<string | null>(null);
  const reload = () => getRoles(communityId).then(setData).catch(() => setData(null));
  useEffect(() => {
    void reload();
    setMyId(me());
  }, [communityId, revision]);
  const act = async (input: Parameters<typeof postRoleAction>[0]) => {
    setErr('');
    try {
      await postRoleAction(input);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  if (!data) return <Loading label="Loading roles" />;
  const roles = data.roles;
  const nameOf = (id: string) => data.names[id] ?? shortDid(id);
  return (
    <View style={{ gap: 10 }}>
      {!!err && <Callout tone="warning" title="Not accepted">{err}</Callout>}
      {data.asked.length > 0 && (
        <Card style={{ padding: 12 }}>
          <Txt variant="h2">You were drawn for a role</Txt>
          {data.asked.map((a) => {
            const role = roles.find((x) => x.roleId === a.roleId);
            const askedCand = role?.terms.find((t) => t.term === a.term)
              ?.selections[a.seat]?.candidates.find((c) => c.state === 'asked');
            return (
              <View key={`${a.roleId}|${a.term}|${a.seat}`} style={{ marginTop: 6, gap: 6 }}>
                <Txt variant="p" style={{ marginBottom: 0 }}>
                  {role?.name ?? a.roleId}, term {a.term}
                  {askedCand?.refuseBy ? ` — answer by ${new Date(askedCand.refuseBy).toLocaleString()}` : ''}
                </Txt>
                <Txt variant="note">Say yes to take the seat, or say no. Staying silent counts as no.</Txt>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn label="Accept" onPress={() => void act({ action: 'accept-draw', roleId: a.roleId, term: a.term, seat: a.seat })} />
                  <Btn label="Say no" variant="ghost" onPress={() => void act({ action: 'refuse-draw', roleId: a.roleId, term: a.term, seat: a.seat })} />
                </View>
              </View>
            );
          })}
        </Card>
      )}
      {data.nominationsForViewer.length > 0 && (
        <Card style={{ padding: 12 }}>
          <Txt variant="h2">You were nominated</Txt>
          {data.nominationsForViewer.map((n) => {
            const role = roles.find((x) => x.roleId === n.roleId);
            return (
              <View key={`${n.roleId}|${n.term}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <Txt variant="p" style={{ flex: 1, marginBottom: 0 }}>{role?.name ?? n.roleId}, term {n.term}</Txt>
                <Btn label="Accept" onPress={() => void act({ action: 'accept-nomination', roleId: n.roleId, term: n.term })} />
                <Btn label="Decline" variant="ghost" onPress={() => void act({ action: 'decline-nomination', roleId: n.roleId, term: n.term })} />
              </View>
            );
          })}
        </Card>
      )}
      {roles.length === 0 && <Empty>No roles yet — a community creates roles by changing its rules.</Empty>}
      {roles.map((r) => (
        <Card key={r.roleId} style={{ padding: 12 }}>
          <Txt variant="h2">{r.name}</Txt>
          <Txt variant="note">{r.purpose}</Txt>
          <Txt variant="note">
            {r.seats} seat{r.seats === 1 ? '' : 's'} · {r.method}{r.pool === 'volunteers' ? ' · volunteers' : ''} · {Math.round(r.termDays / 30)}-month terms
            {r.powers.length > 0 ? ` · powers: ${r.powers.join(', ')}` : ''}
          </Txt>
          {r.terms.map((t) => (
            <View key={t.term} style={{ marginTop: 8, gap: 4 }}>
              <Txt variant="note">
                Term {t.term} · {new Date(t.start).toLocaleDateString()} to {new Date(t.end).toLocaleDateString()} · {t.state}
              </Txt>
              {t.chair && t.holders.length > 1 && (
                <Txt variant="note">Chair this term: {nameOf(t.chair)} (rotates each term)</Txt>
              )}
              {t.holders.map((h) => (
                <Txt key={h} variant="note">
                  Holder: {nameOf(h)}{t.needsReport.includes(h) ? ' · report overdue' : ''}
                </Txt>
              ))}
              {t.selections.map((s, i) => (
                <View key={i} style={{ gap: 4 }}>
                  <Txt variant="note">
                    {s.kind === 'vacancy' ? 'Vacancy' : 'Selection'}: {ROLE_PHASE_LABEL[s.phase] ?? s.phase}
                    {s.phase.startsWith('nominations')
                      ? ` · nominees: ${s.acceptedNominees.length === 0 ? 'none yet' : s.acceptedNominees.map(nameOf).join(', ')}`
                      : ''}
                  </Txt>
                  {!!s.nominationsCloseAt && (
                    <Txt variant="note">Nominations close {new Date(s.nominationsCloseAt).toLocaleString()}.</Txt>
                  )}
                  {s.phase === 'asking' && s.candidates.some((c) => c.state === 'asked') && (
                    <Txt variant="note">
                      Waiting on {s.candidates.filter((c) => c.state === 'asked').map((c) => nameOf(c.accountId)).join(', ')}
                    </Txt>
                  )}
                  {s.phase === 'election-open' && !!s.electionPollId && (
                    <Btn label="Vote in the election" variant="secondary"
                      onPress={() => nav.navigate('vote', { kind: 'poll', id: s.electionPollId })} />
                  )}
                  {s.phase.startsWith('nominations') && (
                    <View style={{ gap: 6 }}>
                      {!!myId && (
                        <Btn label="Nominate myself" variant="secondary"
                          onPress={() => void act({ action: 'nominate', roleId: r.roleId, term: t.term, nomineeId: myId })} />
                      )}
                      {nomineeFor === `${r.roleId}|${t.term}` ? (
                        <View style={{ gap: 4 }}>
                          {data.members.filter((m) => m !== myId).map((m) => (
                            <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <Txt variant="p" style={{ flex: 1, marginBottom: 0 }}>{nameOf(m)}</Txt>
                              <Btn label="Nominate" variant="ghost"
                                onPress={() => { void act({ action: 'nominate', roleId: r.roleId, term: t.term, nomineeId: m }); setNomineeFor(''); }} />
                            </View>
                          ))}
                          <Btn label="Close" variant="ghost" onPress={() => setNomineeFor('')} />
                        </View>
                      ) : (
                        <Btn label="Nominate another member" variant="ghost"
                          onPress={() => setNomineeFor(`${r.roleId}|${t.term}`)} />
                      )}
                    </View>
                  )}
                  {(s.phase === 'election-open' || s.phase.startsWith('nominations')) &&
                    s.acceptedNominees.map((n) => {
                      const key = `${r.roleId}|${t.term}|${n}`;
                      const st = data.statements[key];
                      return (
                        <View key={n} style={{ borderWidth: 1, borderColor: '#8884', borderRadius: 8, padding: 8, gap: 2 }}>
                          <Txt variant="label">{nameOf(n)}</Txt>
                          <Txt variant="note">{st ? st.text : 'No statement yet.'}</Txt>
                        </View>
                      );
                    })}
                  {s.phase === 'election-open' && (
                    <View style={{ gap: 6 }}>
                      {data.questions.filter((q) => q.roleId === r.roleId && q.term === t.term).map((q) => (
                        <View key={q.id} style={{ borderWidth: 1, borderColor: '#8884', borderRadius: 8, padding: 8, gap: 2 }}>
                          <Txt variant="p" style={{ marginBottom: 0 }}>{q.text}</Txt>
                          <Txt variant="note">asked by {nameOf(q.by)}</Txt>
                          {q.answers.map((a) => (
                            <Txt key={a.by} variant="note">{nameOf(a.by)}: {a.text}</Txt>
                          ))}
                          {!!myId && s.acceptedNominees.includes(myId) && !q.answers.some((a) => a.by === myId) && (
                            <View style={{ gap: 4 }}>
                              <Field label="Your answer" value={text} onChangeText={setText} placeholder="Answer as a candidate" />
                              <Btn label="Answer" variant="secondary"
                                onPress={() => { void act({ action: 'answer', roleId: r.roleId, term: t.term, questionId: q.id, text: text.trim() }); setText(''); }} />
                            </View>
                          )}
                        </View>
                      ))}
                      {questionFor === `${r.roleId}|${t.term}` ? (
                        <View style={{ gap: 4 }}>
                          <Field label="Question for the candidates" value={text} onChangeText={setText} />
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <Btn label="Ask" onPress={() => { void act({ action: 'ask', roleId: r.roleId, term: t.term, text: text.trim() }); setText(''); setQuestionFor(''); }} />
                            <Btn label="Cancel" variant="ghost" onPress={() => setQuestionFor('')} />
                          </View>
                        </View>
                      ) : (
                        <Btn label="Ask a question" variant="ghost" onPress={() => setQuestionFor(`${r.roleId}|${t.term}`)} />
                      )}
                    </View>
                  )}
                </View>
              ))}
            </View>
          ))}
          {r.terms.some((t) => t.selections.some((s) =>
            s.acceptedNominees.includes(myId ?? '') &&
            !data.statements[`${r.roleId}|${t.term}|${myId}`])) && (
            statementFor === r.roleId ? (
              <View style={{ gap: 4, marginTop: 8 }}>
                <Field label="Your candidate statement" value={text} onChangeText={setText} multiline />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn label="Publish" onPress={() => {
                    const t = r.terms.find((x) => x.selections.some((s) => s.acceptedNominees.includes(myId ?? '')));
                    if (t) void act({ action: 'statement', roleId: r.roleId, term: t.term, text: text.trim() });
                    setText(''); setStatementFor('');
                  }} />
                  <Btn label="Cancel" variant="ghost" onPress={() => setStatementFor('')} />
                </View>
              </View>
            ) : (
              <Btn label="Write your candidate statement" variant="secondary" onPress={() => setStatementFor(r.roleId)} />
            )
          )}
          {data.mandateProposals.filter((p) => p.mandateRoleId === r.roleId).length > 0 && (
            <View style={{ marginTop: 8, gap: 2 }}>
              <Txt variant="label">Proposals reported to this role</Txt>
              {data.mandateProposals.filter((p) => p.mandateRoleId === r.roleId).map((p) => (
                <Txt key={p.id} variant="note">{p.title}{p.status ? ` · ${p.status}` : ''}</Txt>
              ))}
            </View>
          )}
          {data.reports.filter((x) => x.roleId === r.roleId).length > 0 && (
            <View style={{ marginTop: 8, gap: 2 }}>
              <Txt variant="label">Reports</Txt>
              {data.reports.filter((x) => x.roleId === r.roleId).map((x) => (
                <Txt key={`${x.by}|${x.at}`} variant="note">
                  {nameOf(x.by)}, term {x.term}: {x.text}
                </Txt>
              ))}
            </View>
          )}
          {reportFor === r.roleId && (
            <View style={{ marginTop: 8, gap: 4 }}>
              <Field label="Your report on the role's work" value={text} onChangeText={setText} multiline />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn label="Publish report" onPress={() => {
                  const t = r.terms[0]?.term ?? 1;
                  void act({ action: 'report', roleId: r.roleId, term: t, text: text.trim() } as any);
                  setText(''); setReportFor('');
                }} />
                <Btn label="Cancel" variant="ghost" onPress={() => setReportFor('')} />
              </View>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {r.viewerIsHolder && r.mandate && (
              <Btn label="Write a role report" variant="secondary"
                onPress={() => setReportFor(r.roleId)} />
            )}
            {data.canVolunteerFor.includes(r.roleId) && (
              <Btn label="Volunteer" variant="secondary" onPress={() => void act({ action: 'volunteer', roleId: r.roleId })} />
            )}
            {data.canOpenSelection.includes(r.roleId) && (
              <Btn label="Open a selection" variant="secondary" onPress={() => void act({ action: 'open-selection', roleId: r.roleId })} />
            )}
            {r.viewerIsHolder && (
              <Btn label="Resign" variant="ghost" onPress={() => void act({ action: 'resign', roleId: r.roleId })} />
            )}
          </View>
        </Card>
      ))}
    </View>
  );
}

function TabSwitcher({ tab, setTab }: { tab: DetailTab; setTab: (t: DetailTab) => void }) {
  const t = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
      {DETAIL_TABS.map((tb) => {
        const active = tab === tb.key;
        return (
          <TouchableOpacity
            key={tb.key}
            accessibilityRole="tab"
            accessibilityLabel={`${tb.label} tab`}
            accessibilityState={{ selected: active }}
            onPress={() => setTab(tb.key)}
            style={{
              minHeight: 48, paddingHorizontal: 18, justifyContent: 'center',
              borderRadius: radius.full,
              backgroundColor: active ? t.secondary : 'transparent',
              borderWidth: 1, borderColor: active ? t.border : t.input,
            }}>
            <Text style={{
              color: active ? t.secondaryForeground : t.mutedForeground,
              fontFamily: active ? font.semi() : font.body(), fontSize: 14,
            }}>
              {tb.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function CommunityScreen({ id }: { id: string }) {
  const t = useTheme();
  const nav = useNav();
  const [c, setC] = useState<CommunityDetail | null>(null);
  const [tab, setTab] = useState<DetailTab>('proposals');
  const [proposals, setProposals] = useState<ProposalSummary[] | null>(null);
  const [votes, setVotes] = useState<VoteSummary[] | null>(null);
  const [register, setRegister] = useState<RegisterEntry[] | null>(null);
  const [gpolls, setGpolls] = useState<{ state: GpollState; polls: GpollPollView[] } | null>(null);
  const [err, setErr] = useState('');
  const [joinErr, setJoinErr] = useState('');
  const [joining, setJoining] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pinRows, setPinRows] = useState<RolesView['pins']>([]);
  const [rolesNames, setRolesNames] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      setC(await getCommunity(id));
      setErr('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not-found') setNotFound(true);
      else setErr(e instanceof Error ? e.message : String(e));
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void isCommunityMuted(id).then(setMuted).catch(() => {}); }, [id]);
  useEffect(() => {
    const refresh = () => void getRoles(id).then((r) => { setPinRows(r.pins); setRolesNames(r.names); }).catch(() => {});
    const stop = watchRevision({
      read: async () => getDataRevision(),
      subscribe: onStatusChange,
      onChange: refresh,
    });
    refresh();
    return stop;
  }, [id]);
  const myRole = c?.myRole;
  useEffect(() => {
    if (tab !== 'proposals') return;
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      const rows = await listProposals(id).catch(() => []);
      if (current === request) setProposals(rows);
    };
    const stop = watchRevision({
      read: async () => getDataRevision(),
      subscribe: onStatusChange,
      onChange: () => void refresh(),
    });
    void refresh();
    return () => { stop(); request++; };
  }, [tab, id, myRole]);
  useEffect(() => {
    if (tab === 'decisions' && votes === null) {
      void listVotes(id).then(setVotes).catch(() => setVotes([]));
      // 5b/G: the derived decision register rides under the votes list.
      void getRegister(id).then(setRegister).catch(() => setRegister([]));
    }
    if (tab === 'decisions' && id === GLOBAL_COMMUNITY_ID && gpolls === null) {
      void listGlobalPolls().then(setGpolls).catch(() =>
        setGpolls({ state: 'no-account', polls: [] }));
    }
  }, [tab, id, votes, gpolls]);

  const catchingUp = useGpollCatchingUp(id === GLOBAL_COMMUNITY_ID && tab === 'decisions',
    () => void listGlobalPolls().then(setGpolls).catch(() => {}));

  const join = async () => {
    setJoinErr('');
    setJoining(true);
    try {
      setC(await joinCommunity(id));
    } catch (e) {
      setJoinErr(e instanceof ApiError && e.reason === 'invite-required'
        ? 'This community is private — you need an invite from a member before you can join.'
        : e instanceof Error ? e.message : String(e));
    } finally {
      setJoining(false);
    }
  };

  if (notFound) return <Empty>This community isn't on this device. It may not have synced here yet.</Empty>;
  if (!c) return err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading community" />;

  // The virtual global community has nothing to join or leave (ADR 040).
  const isGlobal = id === GLOBAL_COMMUNITY_ID;
  const canJoin = !isGlobal &&
    (c.myRole === null || c.myRole === 'invited') && (c.public || c.myRole === 'invited');

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="h" style={{ marginBottom: 2 }}>{c.name}</Txt>
        </View>
        <StatusChip label={c.public ? 'Public' : 'Private'} tone={c.public ? 'neutral' : 'info'} />
      </View>
      {!!c.description && <Txt variant="p">{c.description}</Txt>}
      {c.closed === 'archived' && <Callout tone="info" title="Archived">{'Members voted to archive this group. Everything stays readable; nothing new can be added.'}</Callout>}
      {!isGlobal && <PlaceStatus communityId={id} place={c.place} />}
      {!isGlobal && <CommunityLinksRow community={c} onSent={() => void load()} />}
      <Txt variant="note">
        {c.memberCount === null ? 'Member list not visible to non-members'
          : isGlobal ? `Everyone is a member — ${c.memberCount} account${c.memberCount === 1 ? '' : 's'} seen by this device`
          : `${c.memberCount} member${c.memberCount === 1 ? '' : 's'}`}
      </Txt>
      {/* Per-community mute (ADR 020): local-only, feeds activityFeed. */}
      <Toggle
        label="Mute community"
        value={muted}
        onChange={(v) => { setMuted(v); void setCommunityMuted(id, v); }}
      />

      {canJoin && (
        <>
          {!!c.rules && (
            <Card style={{ padding: 12 }}>
              <Txt variant="h2">How decisions work here</Txt>
              {describeRules(c.rules, c.public).map((line) => (
                <Txt key={line} variant="note" style={{ marginBottom: 2 }}>· {line}</Txt>
              ))}
            </Card>
          )}
          <Btn label={joining ? 'Joining…' : 'Join this community'} onPress={join} disabled={joining} />
          <View style={{ height: 10 }} />
        </>
      )}
      {!!joinErr && <Callout tone="warning" title="Could not join">{joinErr}</Callout>}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <TourStart id="group" />
        <TourTarget id="group-settings"><Btn label="Rules & settings" variant="ghost" onPress={() => nav.navigate('community-settings', { communityId: id })} /></TourTarget>
        {(c.myRole === 'member' || c.myRole === 'owner') && <>
          <Btn label="Meetings" variant="secondary" onPress={() => nav.navigate('community-resources', { communityId: id, kind: 'event' })} />
          <Btn label="Documents" variant="secondary" onPress={() => nav.navigate('community-resources', { communityId: id, kind: 'document' })} />
          <Btn label="Institutions & submissions" variant="secondary" onPress={() => nav.navigate('community-delivery', { communityId: id })} />
        </>}
      </View>

      {pinRows.length > 0 && (
        <Card style={{ padding: 12 }}>
          <Txt variant="h2">Pinned</Txt>
          {pinRows.map((row) => (
            <Txt key={row.cid} variant="p" style={{ marginBottom: 2 }}>
              Record {shortDid(row.cid)}{` · pinned by ${rolesNames[row.by] ?? shortDid(row.by)}`}
            </Txt>
          ))}
        </Card>
      )}

      {/* The shared Activity list, filtered to this community — hidden
          when it has nothing to show. */}
      <ActivityFeed communityId={id} communityName={c.name} title="Activity" />

      <TourTarget id="group-tabs"><TabSwitcher tab={tab} setTab={setTab} /></TourTarget>

      {tab === 'proposals' && (c.myRole === 'owner' || c.myRole === 'member') && (
        <>
          <Btn label="New proposal" variant="secondary"
            onPress={() => nav.navigate('compose-proposal', { communityId: c.id })} />
          <View style={{ height: 12 }} />
        </>
      )}
      {tab === 'proposals' && (
        proposals === null ? <Loading label="Loading proposals" /> :
        proposals.length === 0 ? <Empty>No proposals yet.</Empty> :
        proposals.map((p) => (
          <ListRow
            key={p.id}
            icon={<Icon name="file" color={t.accentForeground} size={20} />}
            title={p.title}
            meta={`${p.stageLabel} · by ${p.authorName ?? shortDid(p.authorId)}${p.summary ? `\n${richTextToPlain(p.summary)}` : ''}`}
            onPress={() => nav.navigate('proposal', { id: p.id })}
          />
        ))
      )}

      {tab === 'decisions' && (c.myRole === 'owner' || c.myRole === 'member') && <>
        <Btn label="New poll" variant="secondary" onPress={() => nav.navigate('compose-poll', { communityId: c.id })} />
        {!isGlobal && <Btn label="New election" variant="ghost" onPress={() => nav.navigate('compose-election', { communityId: c.id })} />}
        <View style={{ height: 12 }} />
      </>}
      {tab === 'decisions' && isGlobal && catchingUp > 0 && (
        <Txt variant="note">
          Catching up on {catchingUp} answers from while demOS was in the background — results may be incomplete.
        </Txt>
      )}
      {tab === 'decisions' && (
        votes === null ? <Loading label="Loading votes" /> :
        votes.length === 0 && (gpolls?.polls.length ?? 0) === 0 ? <Empty>No polls or elections yet.</Empty> :
        <>
          {votes.some((v) => v.kind === 'election') && (
            <Callout tone="warning" title="Available · Unverified">
              Community elections work for internal decisions. Candidate identity and results are not independently verified — they are not for public office.
            </Callout>
          )}
          {votes.map((v) => {
            const mine = myVoteChip(v.my, v.status === 'closed' || v.status === 'cancelled');
            return (
              <ListRow
                key={`${v.kind}:${v.id}`}
                icon={<Icon name={v.kind === 'election' ? 'vote' : 'chart'} color={t.accentForeground} size={20} />}
                title={v.title}
                meta={`${CONTEXT_LABEL[v.context]}${v.anonymous ? ' · Anonymous' : v.context === 'removal' ? ' · Attributed — moderation' : ''}`}
                accessibilityLabel={`${v.title}, ${CONTEXT_LABEL[v.context]}${v.anonymous ? ', Anonymous' : v.context === 'removal' ? ', Attributed, names are visible' : ''}, ${v.statusLabel}${mine ? `, my vote: ${mine}` : ''}`}
                trailing={
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <StatusChip label={v.statusLabel} />
                    {mine && <StatusChip label={mine} tone="info" />}
                  </View>
                }
                onPress={() => nav.navigate('vote', { kind: v.kind, id: v.id })}
              />
            );
          })}
          {/* ADR 046 catalogue polls list after the community's own
              votes — same row format, always open. */}
          {isGlobal && (gpolls?.polls ?? []).map((p) => (
            <ListRow
              key={`gpoll:${p.id}`}
              icon={<Icon name="chart" color={t.accentForeground} size={20} />}
              title={p.question}
              meta={`${CONTEXT_LABEL.poll} · Anonymous`}
              accessibilityLabel={`${p.question}, Poll, Anonymous, Open${p.answered ? `, my answer: ${p.pending ? 'Sending…' : 'Answered'}` : ''}`}
              trailing={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <StatusChip label="Open" />
                  {p.answered && <StatusChip label={p.pending ? 'Sending…' : 'Answered'} tone="info" />}
                </View>
              }
              onPress={() => nav.navigate('gpoll', { id: p.id })}
            />
          ))}
          {/* 5b/G: the decision register — derived outcomes, newest
              close first, under the live votes. */}
          {(register ?? []).length > 0 && (
            <View style={{ marginTop: 12 }}>
              <Txt variant="h2" style={{ marginBottom: 6 }}>Register</Txt>
              {(register ?? []).map((e) => (
                <ListRow
                  key={`reg:${e.proposalId}`}
                  title={e.title}
                  meta={e.outcome.text}
                  accessibilityLabel={`${e.title}, ${e.outcome.text}`}
                  onPress={() => nav.navigate('proposal', { id: e.proposalId })}
                />
              ))}
            </View>
          )}
        </>
      )}

      {tab === 'roles' && (c.myRole === 'owner' || c.myRole === 'member') && (
        <RolesTab communityId={id} revision={getDataRevision()} />
      )}

      {tab === 'members' && (
        <Card>
          <Txt variant="h2">Members</Txt>
          {isGlobal && (
            <Txt variant="note">
              Everyone with a demOS account is a member — this list shows the accounts this device knows.
            </Txt>
          )}
          {c.members === null ? (
            <Empty>Only members can see the member list of a private community.</Empty>
          ) : c.members.length === 0 ? (
            <Empty>No members yet.</Empty>
          ) : c.members.map((m) => (
            <View key={m.accountId} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Txt variant="p" style={{ marginBottom: 0 }} selectable>{m.name ?? shortDid(m.accountId)}</Txt>
                <Txt variant="note" style={{ marginBottom: 0 }}>
                  Joined {m.joinedAt ? new Date(m.joinedAt).toLocaleDateString() : '—'}
                </Txt>
              </View>
              {m.role === 'owner' && <StatusChip label="Owner" />}
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}
