/**
 * Mock factories for the records modules, for suites that drive the
 * routes with fixture-shaped storages. The engine itself is NOT mocked —
 * route-level writeRecord becomes a recorder so fixture tests can assert
 * entry-shaped writes without provisioning real accounts. Engine-level
 * coverage lives in lib/core/records tests.
 */
export const seed = {
  memberCount: 0,
  ruleOverrides: undefined as any,
  collaborations: [] as any[],
  seconds: [] as any[],
  memberships: [] as any[],
  invites: [] as any[],
  written: [] as any[],
};

export function resetSeed() {
  seed.collaborations = [];
  seed.seconds = [];
  seed.memberships = [];
  seed.invites = [];
  seed.written = [];
}

const head = (list: any[], match: (d: any) => boolean) =>
  list.filter(match).at(-1);

export const writeRecordMock = jest.fn(async (data: any) => {
  // Mirror the real writeRecord: stamp authorId from the entry-id
  // suffix (`parent|account`) when the caller didn't set one.
  if (!data.authorId && typeof data.id === 'string' && data.id.includes('|')) {
    data.authorId = data.id.split('|').pop();
  }
  seed.written.push(data);
  if (data.type === 'collaboration') {
    const i = seed.collaborations.findIndex((c) => c.collaboratorId === data.collaboratorId && c.proposalId === data.proposalId);
    if (i >= 0) seed.collaborations[i] = data; else seed.collaborations.push(data);
  }
  if (data.type === 'second') {
    const i = seed.seconds.findIndex((s) => s.proposalId === data.proposalId && s.authorId === data.authorId);
    if (i >= 0) seed.seconds[i] = data; else seed.seconds.push(data);
  }
  if (data.type === 'membership') {
    const i = seed.memberships.findIndex((m) => m.communityId === data.communityId && m.accountId === data.accountId);
    if (i >= 0) seed.memberships[i] = data; else seed.memberships.push(data);
  }
  if (data.type === 'invite') {
    const i = seed.invites.findIndex((m) => m.communityId === data.communityId && m.inviteeId === data.inviteeId);
    if (i >= 0) seed.invites[i] = data; else seed.invites.push(data);
  }
  return { cid: `cid-${seed.written.length}`, data, timestamp: Date.now(), previousCid: undefined, publicKey: 'pk', signature: 's', vectorClock: {} };
});

export class RecordRejectedMock extends Error {
  reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

export const entriesMock: any = {
  collaboratorsOf: jest.fn(async (proposalId: string) =>
    seed.collaborations.filter((c) => c.proposalId === proposalId).map((c) => ({
      id: `${c.proposalId}|${c.collaboratorId}`, userId: c.collaboratorId,
      role: c.role, status: c.status === 'invited' ? 'pending' : c.status,
      invitedById: c.authorId, invitedAt: c.createdAt,
      acceptedAt: c.status === 'accepted' ? c.createdAt : null,
    }))),
  secondsOf: jest.fn(async (proposalId: string) =>
    seed.seconds.filter((s) => s.proposalId === proposalId && s.active).map((s) => s.authorId)),
  withEntries: jest.fn(async (p: any) => p ? {
    ...p,
    collaborators: [
      ...(Array.isArray(p.collaborators) ? p.collaborators : []),
      ...(await entriesMock.collaboratorsOf(p.id)).filter(
        (c: any) => !(p.collaborators ?? []).some((x: any) => (x.userId ?? x.id) === c.userId)),
    ],
    seconds: [
      ...(Array.isArray(p.seconds) ? p.seconds : []),
      ...(await entriesMock.secondsOf(p.id)),
    ],
  } : p),
};

export const serverViewMock = {
  serverView: {
    head: jest.fn(async (type: string, id: string) => {
      const list = type === 'collaboration' ? seed.collaborations
        : type === 'second' ? seed.seconds
        : type === 'membership' ? seed.memberships
        : type === 'invite' ? seed.invites : [];
      const [parentId, accountId] = id.split('|');
      const d = head(list, (e) =>
        (e.proposalId ?? e.communityId ?? e.submissionId) === parentId &&
        (e.collaboratorId ?? e.authorId ?? e.accountId ?? e.inviteeId) === accountId);
      return d ? { cid: `h-${id}`, data: d, timestamp: 0 } : undefined;
    }),
    versions: jest.fn(async () => []),
    heads: jest.fn(async () => []),
    getByCid: jest.fn(async () => undefined),
    sigchain: jest.fn(async () => { throw new Error('no-genesis'); }),
    byAuthor: jest.fn(async () => []),
  },
};

// Ready-made module objects for `jest.mock('@/lib/records/x', () => require('@/test-utils/records-mocks').xModule)`.
export const writeModule = { writeRecord: writeRecordMock, RecordRejected: RecordRejectedMock };
export const entriesModule = entriesMock;
export const serverViewModule = { serverView: serverViewMock.serverView, invalidateServerView: jest.fn() };

export const governanceModule = {
  effectiveRules: jest.fn(async () => {
    const { resolveCommunityRules } = jest.requireActual('../../lib/core/records/rules');
    return resolveCommunityRules(seed.memberCount, seed.ruleOverrides);
  }),
  activeSeconds: jest.fn(async (_v: any, proposalId: string) =>
    new Map(seed.seconds.filter((s) => s.proposalId === proposalId && s.active)
      .map((s) => [s.authorId, 0] as const))),
  isMember: jest.fn(async (_v: any, communityId: string, accountId: string) =>
    seed.memberships.some((m) => m.communityId === communityId && m.accountId === accountId && m.status === 'joined')),
  membersOf: jest.fn(async (_v: any, communityId: string) =>
    new Map(seed.memberships.filter((m) => m.communityId === communityId && m.status === 'joined')
      .map((m) => [m.accountId, 0] as const))),
};
