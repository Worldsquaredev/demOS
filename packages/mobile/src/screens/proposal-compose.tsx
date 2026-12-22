/**
 * Compose / edit proposal (pushed route) — the phone counterpart of the
 * web editor behind POST /api/proposals and PUT /api/proposals/[id]:
 * title (≤200), summary/description (≤2000), an ordered list of text
 * sections (≤50, each title ≤200 / content ≤100k), attachment
 * references, and a draft/publish choice on create. Editing appends a
 * durable revision, exactly like the web. Attachment records on mobile
 * are metadata references only — no file bytes leave the device.
 */
import { PROPOSAL_TEMPLATES } from '../vendor/core/proposals/templates';
import { TourStart, TourTarget } from '../tour';
import React, { useEffect, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { richTextToPlain } from '../vendor/core/rich-text';
import * as DocumentPicker from 'expo-document-picker';
import { addLocalAttachment, ATTACHMENT_TYPES, type LocalAttachmentInput } from '../node/attachment-files';
import {
  ApiError, addAttachment, createProposal, editProposal, getProposal,
  type ProposalSection,
} from '../node/api';
import { Btn, Callout, Field, ListRow, Loading, StatusChip, Txt } from '../ui';
import { useNav } from '../nav';
import { delivery } from '../node/api/delivery';
import { getRoles } from '../node/api/roles';
import { ProposalTags } from './proposal-tags';
import { useTheme, radius, TOUCH } from '../theme';

function errText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.reason ?? e.code) {
      case 'bad-title': return 'Give the proposal a title (up to 200 characters).';
      case 'bad-description': return 'The summary is too long (2,000 characters max).';
      case 'bad-sections': return 'One of the sections is too long.';
      case 'frozen': return 'This proposal is frozen because voting has opened.';
      case 'not-author': return 'Only the author or an accepted collaborator can edit this proposal.';
      case 'not-member': return 'Only community members can add proposals here.';
      case 'device-locked': return 'Unlock the device to write.';
      default: return e.reason ? `Couldn't save (${e.reason}).` : 'Could not save the proposal.';
    }
  }
  return e instanceof Error ? e.message : String(e);
}

function ProposalBodyField(props: { label: string; value: string; onChangeText: (value: string) => void; multiline?: boolean; placeholder?: string }) {
  if (!/<\/?[a-z][^<>]*>/i.test(props.value)) return <Field {...props} multiline />;
  return <View style={{ marginBottom: 12 }}>
    <Txt variant="label">{props.label}</Txt>
    <Txt variant="p" selectable>{richTextToPlain(props.value, true)}</Txt>
    <Txt variant="note">This section uses desktop rich-text formatting. Saving other fields preserves that source unchanged.</Txt>
    <Btn label={`Edit ${props.label.toLowerCase()} as plain text`} variant="secondary" onPress={() => Alert.alert('Convert to plain text?',
      'This removes formatting from this field, not its text. Existing saved revisions are retained. It does not change other fields.', [
        { text: 'Keep formatting', style: 'cancel' }, { text: 'Convert', onPress: () => props.onChangeText(richTextToPlain(props.value, true)) },
      ])} />
  </View>;
}

interface Section extends ProposalSection { key: number; hint?: string }
let nextKey = 1;

export function ProposalComposeScreen({
  communityId, id, reviewOf,
}: { communityId?: string; id?: string; reviewOf?: string }) {
  const t = useTheme();
  const nav = useNav();
  const editing = !!id;
  const [loading, setLoading] = useState(editing);
  const [loadErr, setLoadErr] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [attachments, setAttachments] = useState<{ name: string; asset?: LocalAttachmentInput; uploaded?: boolean }[]>([]);
  const [savedId, setSavedId] = useState<string | null>(id ?? null);
  const [attachName, setAttachName] = useState('');
  const [publish, setPublish] = useState(false);
  const [autoSubmitTo, setAutoSubmitTo] = useState<string | null>(null);
  const [reviewAt, setReviewAt] = useState('');
  // 5c/E: 2-5 options send the proposal straight to a ranked choice
  // vote instead of consent rounds.
  const [options, setOptions] = useState<string[]>([]);
  const [mandateRoles, setMandateRoles] = useState<{ roleId: string; name: string }[]>([]);
  const [mandateRoleId, setMandateRoleId] = useState('');
  const [destinations, setDestinations] = useState<Record<string, any>[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (communityId) {
      void delivery().listInstitutions(communityId).then(setDestinations).catch(e => setErr(`Could not load delivery destinations: ${e instanceof Error ? e.message : String(e)}`));
      void getRoles(communityId).then((r) =>
        setMandateRoles(r.roles.filter((x) => x.mandate).map((x) => ({ roleId: x.roleId, name: x.name })))).catch(() => {});
    }
  }, [communityId]);

  useEffect(() => {
    if (!editing) return;
    void getProposal(id!).then((p) => {
      setTitle(p.title);
      setSummary(p.summary);
      setTagIds(p.tagIds);
      setSections(p.sections.map((s) => ({ ...s, key: nextKey++ })));
      setPublish(p.status === 'published' || p.status === 'in_review');
      setAutoSubmitTo(p.autoSubmitTo);
      if (p.communityId) void delivery().listInstitutions(p.communityId).then(setDestinations).catch(e => setErr(`Could not load delivery destinations: ${e instanceof Error ? e.message : String(e)}`));
      setAttachments(p.attachments.map((a) => ({ name: a.name, uploaded: true })));
      setLoading(false);
    }).catch((e) => {
      setLoadErr(e instanceof Error ? e.message : String(e));
      setLoading(false);
    });
  }, [editing, id]);

  const chooseFile = async () => {
    setBusy(true); setErr('');
    try {
      if (attachments.length >= 10) throw new Error('A proposal may have up to 10 attachments.');
      const result = await DocumentPicker.getDocumentAsync({ type: ATTACHMENT_TYPES, copyToCacheDirectory: true });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setAttachments(current => [...current, { name: asset.name, asset }]);
      }
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); }
  };

  const move = (i: number, dir: -1 | 1) => {
    setSections((s) => {
      const j = i + dir;
      if (j < 0 || j >= s.length) return s;
      const copy = [...s];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  };

  const save = async () => {
    setErr('');
    setBusy(true);
    const input = {
      title, description: summary, autoSubmitTo, tagIds,
      sections: sections.map(({ title: st, content }) => ({ title: st, content })),
      status: (publish ? 'published' : 'draft') as 'published' | 'draft',
      ...(reviewOf ? { reviewOf } : {}),
      ...(options.filter((o) => o.trim()).length >= 2
        ? { options: options.map((o) => o.trim()).filter(Boolean) } : {}),
      ...(reviewAt.trim() && !Number.isNaN(Date.parse(`${reviewAt.trim()}T00:00:00`))
        ? { reviewAt: new Date(`${reviewAt.trim()}T00:00:00`).toISOString() } : {}),
      ...(mandateRoleId ? { mandateRoleId } : {}),
    };
    let persisted = false;
    try {
      const p = savedId ? await editProposal(savedId, input) : await createProposal(communityId!, input);
      setSavedId(p.id); persisted = true;
      // Attachment references are their own records — written once
      // the proposal exists (same order as the web flow).
      for (const a of attachments.filter(item => !item.uploaded)) {
        if (a.asset) await addLocalAttachment(p.id, a.asset);
        else await addAttachment(p.id, { name: a.name });
        setAttachments(current => current.map(item => item === a ? { ...item, uploaded: true } : item));
      }
      // Replace (not push) so Back from the proposal returns to the
      // community, not to an empty editor.
      nav.replace('proposal', { id: p.id });
    } catch (e) {
      setErr(`${errText(e)}${persisted ? ' The proposal was saved. Retry remaining attachments, or open the saved proposal without them.' : ''}`);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading label="Loading proposal" />;
  if (loadErr) return <Callout tone="warning" title="Could not load">{loadErr}</Callout>;

  return (
    <View>
      <Txt variant="h">{editing ? 'Edit proposal' : 'New proposal'}</Txt>
      {editing && (
        <Txt variant="note">
          Saving adds a permanent revision — earlier versions stay readable in the history.
        </Txt>
      )}
      <TourStart id="proposal" enabled={!editing} />
      <TourTarget id="proposal-title"><Field label="Title" value={title} onChangeText={setTitle} placeholder="What are you proposing?" /></TourTarget>
      <ProposalBodyField label="Summary" value={summary} onChangeText={setSummary} multiline
        placeholder="One paragraph members see in lists (optional)" />

      <ProposalTags value={tagIds} onChange={setTagIds} />
      <TourTarget id="proposal-body"><Txt variant="h2">Sections</Txt></TourTarget>
      {sections.length === 0 && (
        <Txt variant="note">No sections yet — the full text can live in one section, or start from a template.</Txt>
      )}
      {sections.length === 0 && !editing && (
        <View accessibilityLabel="Proposal templates" style={{ gap: 6, marginBottom: 12 }}>
          {PROPOSAL_TEMPLATES.map((tpl) => (
            <ListRow key={tpl.id} title={tpl.name} meta={tpl.description}
              onPress={() => setSections(tpl.sections.map((sec) => ({ key: nextKey++, title: sec.title, content: '', hint: sec.hint })))} />
          ))}
        </View>
      )}
      {sections.map((s, i) => (
        <View key={s.key} style={{
          borderWidth: 1, borderColor: t.border, borderRadius: radius.lg,
          padding: 12, marginBottom: 12, backgroundColor: t.card,
        }}>
          <Field label={`Section ${i + 1} title`} value={s.title}
            onChangeText={(v) => setSections((x) => x.map((y, j) => j === i ? { ...y, title: v } : y))}
            placeholder="Section heading (optional)" />
          <ProposalBodyField label={`Section ${i + 1} text`} value={s.content} multiline
            onChangeText={(v) => setSections((x) => x.map((y, j) => j === i ? { ...y, content: v } : y))}
            placeholder={s.hint || 'Section text'} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Move section ${i + 1} up`}
              disabled={i === 0} onPress={() => move(i, -1)}
              style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center', opacity: i === 0 ? 0.3 : 1 }}>
              <Text style={{ color: t.link, fontSize: 18 }}>↑</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Move section ${i + 1} down`}
              disabled={i === sections.length - 1} onPress={() => move(i, 1)}
              style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center', opacity: i === sections.length - 1 ? 0.3 : 1 }}>
              <Text style={{ color: t.link, fontSize: 18 }}>↓</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove section ${i + 1}`}
              onPress={() => setSections((x) => x.filter((_, j) => j !== i))}
              style={{ minHeight: TOUCH, paddingHorizontal: 12, justifyContent: 'center' }}>
              <Text style={{ color: t.destructive, fontSize: 14 }}>Remove</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
      <Btn label="Add a section" variant="secondary"
        onPress={() => setSections((x) => [...x, { title: '', content: '', key: nextKey++ }])} />
      <View style={{ height: 16 }} />

      {!editing && communityId && (
        <>
          <Txt variant="h2">Options (optional)</Txt>
          <Txt variant="note">With two to five options this goes straight to a ranked choice vote — Neither is always on the ballot.</Txt>
          {options.map((o, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Field label={`Option ${i + 1}`} value={o}
                  onChangeText={(v) => setOptions((x) => x.map((y, j) => j === i ? v : y))} />
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove option ${i + 1}`}
                onPress={() => setOptions((x) => x.filter((_, j) => j !== i))}
                style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center' }}>
                <Text style={{ color: t.destructive, fontSize: 16 }}>✕</Text>
              </TouchableOpacity>
            </View>
          ))}
          {options.length < 5 && (
            <Btn label="Add an option" variant="secondary" onPress={() => setOptions((x) => [...x, ''])} />
          )}
          <View style={{ height: 16 }} />

          <Txt variant="h2">Review date (optional)</Txt>
          <Txt variant="note">On this date the community is asked to keep, change or end what this proposal decided. Format YYYY-MM-DD.</Txt>
          <Field label="Review date" value={reviewAt} onChangeText={setReviewAt}
            placeholder="2027-06-01" />
          {!!reviewOf && <Txt variant="note">This proposal is the review of an earlier decision.</Txt>}
          <View style={{ height: 16 }} />
        </>
      )}

      {mandateRoles.length > 0 && (
        <>
          <Txt variant="h2">Report to a role (optional)</Txt>
          <Txt variant="note">The role's page lists this proposal so its holders can report on it.</Txt>
          <Btn label={!mandateRoleId ? 'No mandate role · Selected' : 'No mandate role'} variant={!mandateRoleId ? 'primary' : 'secondary'} onPress={() => setMandateRoleId('')} />
          {mandateRoles.map((r) => (
            <Btn key={r.roleId} label={`${r.name}${mandateRoleId === r.roleId ? ' · Selected' : ''}`}
              variant={mandateRoleId === r.roleId ? 'primary' : 'secondary'} onPress={() => setMandateRoleId(r.roleId)} />
          ))}
          <View style={{ height: 16 }} />
        </>
      )}
      <Txt variant="h2">Optional delivery mandate</Txt>
      <Txt variant="note">If the proposal passes, authorize preparing a results package for one institution. Delivery remains a person’s action, not an automatic message.</Txt>
      <Btn label={autoSubmitTo === null ? 'No delivery mandate · Selected' : 'No delivery mandate'} variant={autoSubmitTo === null ? 'primary' : 'secondary'} onPress={() => setAutoSubmitTo(null)} />
      {destinations.map(d => <Btn key={d.id} label={`${d.name}${autoSubmitTo === d.id ? ' · Selected' : ''}`} variant={autoSubmitTo === d.id ? 'primary' : 'secondary'} onPress={() => setAutoSubmitTo(d.id)} />)}
      {!!autoSubmitTo && !destinations.some(d => d.id === autoSubmitTo) && <Txt variant="note">Recorded destination: {autoSubmitTo}. It may be inactive or not synced here yet.</Txt>}
      <View style={{ height: 16 }} />
      <Txt variant="h2">Attachments</Txt>
      <Callout tone="neutral">
        Picked files stay in this app’s local storage; only their signed metadata syncs. Other
        devices need the file separately. Account-key backups do not include local file bytes.
      </Callout>
      <Btn label="Choose local file (up to 10 MB)" variant="secondary" disabled={busy || attachments.length >= 10} onPress={() => void chooseFile()} />
      {attachments.map((a, i) => (
        <View key={`${a.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, gap: 10 }}>
          <Txt variant="p" style={{ flex: 1, marginBottom: 0 }}>{a.name}</Txt>
          {!a.uploaded && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove attachment ${a.name}`}
              onPress={() => setAttachments((x) => x.filter((_, j) => j !== i))}
              style={{ minHeight: TOUCH, minWidth: TOUCH, justifyContent: 'center', alignItems: 'center' }}>
              <Text style={{ color: t.destructive, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      <Field label="Attachment name or link" value={attachName} onChangeText={setAttachName}
        placeholder="e.g. budget-2027.pdf" />
      <Btn label="Add attachment reference" variant="secondary" disabled={busy || !attachName.trim() || attachments.length >= 10}
        onPress={() => {
          setAttachments(current => [...current, { name: attachName.trim() }]); setAttachName('');
        }} />
      <View style={{ height: 16 }} />

      {!editing && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={publish ? 'Publish when saving' : 'Save as draft'}
          accessibilityHint="Published proposals are visible to community members and can collect seconds"
          onPress={() => setPublish((x) => !x)}
          style={{
            minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14,
            borderWidth: 1, borderColor: t.border, borderRadius: radius.lg, padding: 14,
            backgroundColor: t.card,
          }}>
          <StatusChip label={publish ? 'Publish' : 'Draft'} tone={publish ? 'info' : 'neutral'} />
          <Txt variant="note" style={{ flex: 1, marginBottom: 0 }}>
            {publish
              ? 'Members see it and can second it.'
              : 'Only you and collaborators see a draft.'}
          </Txt>
        </TouchableOpacity>
      )}

      {!!err && (
        <Txt variant="err" accessibilityLiveRegion="assertive" accessibilityRole="alert">{err}</Txt>
      )}
      {!!savedId && !editing && <Btn label="Open saved proposal" variant="secondary" onPress={() => nav.replace('proposal', { id: savedId })} />}
      <TourTarget id="proposal-save"><Btn label={busy ? 'Saving…' : editing ? 'Save a new revision' : publish ? 'Publish proposal' : 'Save draft'}
        onPress={save} disabled={busy || !title.trim()} /></TourTarget>
    </View>
  );
}
