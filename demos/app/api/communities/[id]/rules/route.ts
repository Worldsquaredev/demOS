import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { communityStorage } from '@/lib/hybrid-storage-community';
import { proposalStorage, proposalVersionStorage } from '@/lib/hybrid-storage-proposal';
import { RULE_SPECS, GUARDRAIL_NOTE, checkRulebook, ROLE_PAYLOAD_KEYS } from '@/lib/community-governance';
import { v4 as uuidv4 } from 'uuid';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

/** Only keys declared in RULE_SPECS, values checked by checkRulebook. */
const validateRuleChange = (body: any): Record<string, unknown> | null => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const change: Record<string, unknown> = {};
  for (const key of Object.keys(body)) {
    if (!RULE_SPECS[key] && !ROLE_PAYLOAD_KEYS.has(key)) return null;
    change[key] = body[key];
  }
  return Object.keys(change).length > 0 && checkRulebook(change).length === 0 ? change : null;
};

const describeValue = (v: unknown) =>
  typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);

const ROLE_LABELS: Record<string, (v: any) => string> = {
  roles: (v) => `Role: ${v?.name ?? v?.roleId ?? 'role'}`,
  powerGrants: (v) => `Grant power to role ${v?.roleId}: ${(v?.powers ?? []).join(', ')}`,
  roleRemovals: (v) => `Remove role ${v?.roleId}`,
};

const describeRule = (key: string, v: unknown) =>
  ROLE_PAYLOAD_KEYS.has(key)
    ? (Array.isArray(v) ? v : [v]).map((e: any) => ROLE_LABELS[key]?.(e) ?? key).join('; ')
    : `${RULE_SPECS[key].label}: ${describeValue(v)}`;

const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

// POST /api/communities/[id]/rules
// A rule change is a proposal like any other: it gathers seconds and
// discussion, then a member puts it to a vote. Nothing applies instantly.
// The body may be the bare change map (legacy) or
// { change, title?, description?, fromCatalogue?, fromSuggestion? }.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await params;
    const community = await communityStorage.get(id);
    if (!community) return NextResponse.json({ error: 'Community not found' }, { status: 404 });
    if (!(await communityStorage.isMember(id, userId))) {
      return NextResponse.json({ error: 'Members only' }, { status: 403 });
    }

    const body = await request.json();
    const payload = body && typeof body === 'object' && body.change !== undefined ? body.change : body;
    const violations = checkRulebook(payload);
    const change = validateRuleChange(payload);
    if (!change) {
      const note = violations[0]
        ? `${violations[0].key ? `${violations[0].key}: ` : ''}${GUARDRAIL_NOTE[violations[0].guardrail] ?? 'Outside the guardrails'}`
        : 'Provide at least one valid rule change.';
      return NextResponse.json(
        { error: note },
        { status: 400 }
      );
    }
    const title = str(body?.title, 200) ? body.title.trim() || 'Amend community rules' : 'Amend community rules';
    const fromCatalogue = str(body?.fromCatalogue, 100) ? body.fromCatalogue : undefined;
    const fromSuggestion = str(body?.fromSuggestion, 100) ? body.fromSuggestion : undefined;
    const description = str(body?.description, 5000) ? body.description : undefined;

    const lines = Object.keys(change).map((k) => describeRule(k, change[k]));
    const now = new Date().toISOString();
    const proposalId = uuidv4();
    const proposal = {
      id: proposalId,
      type: 'proposal',
      title,
      description: description ?? `Proposed rule change: ${lines.join('; ')}.`,
      communityId: id,
      content: {},
      ruleChange: change,
      ruleProposal: change, // legacy read field — same payload
      ...(fromCatalogue ? { fromCatalogue } : {}),
      ...(fromSuggestion ? { fromSuggestion } : {}),
      authorId: userId,
      ownerId: userId,
      author: {
        id: userId,
        name: session?.user?.name ?? null,
        image: session?.user?.image ?? null,
      },
      sections: [
        {
          id: 'proposed-change',
          title: 'Proposed change',
          content: `${lines.map((l) => `• ${l}`).join('\n')}\n\nLike any proposal, this needs seconds and discussion. If members put it to a vote, the community’s rules in effect when voting opens set the approval threshold and quorum.`,
          order: 0,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await proposalStorage.put(proposalId, proposal);
    const versionId = uuidv4();
    await proposalVersionStorage.put(versionId, {
      id: versionId,
      proposalId,
      version: 1,
      title: proposal.title,
      description: proposal.description,
      content: proposal.content,
      sections: proposal.sections,
      authorId: userId,
      createdAt: now,
    });

    return NextResponse.json(proposal, { status: 201 });
  } catch (error) {
    console.error('Error proposing community rule change:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
