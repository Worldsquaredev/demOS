/**
 * restart-persistence.phase.test.ts — one phase of a TRUE process-restart
 * durability check for the proposal workflow.
 *
 * This file does NOT run in the default jest suite: it skips unless
 * DEMOS_RESTART_PHASE=write|verify is set. Drive it via:
 *
 *   node scripts/restart-persistence-check.mjs
 *
 * which spawns this file twice in separate child processes (jest --env=node)
 * sharing one absolute scratch DEMOS_DATA_DIR under os.tmpdir():
 *
 *   PHASE=write   — real handlers write through the real durable FileAdapter
 *                   (<scratch>/hybrid-storage.jsonl); process then exits.
 *   PHASE=verify  — a genuinely fresh process reloads the JSONL through a
 *                   brand-new FileAdapter and re-invokes the real handlers.
 *
 * Harness differences from acceptance.workflow.test.ts (same real
 * handlers + mock-auth pattern, but durable):
 *   - run with --env=node and global window deleted BEFORE the storage
 *     facade is required, so lib/hybrid-storage.ts takes its real
 *     server path: FileAdapter + InMemoryAdapter instead of jest's
 *     InMemoryAdapter-only;
 *   - JEST_WORKER_ID is deleted before the facade loads (the facade
 *     disables durable storage whenever it detects jest);
 *   - all route/storage imports are lazy require()s INSIDE the phase so a
 *     normal suite run never touches the filesystem.
 *
 * Scratch state between processes is passed via
 * <DEMOS_RESTART_DIR>/restart-check.json (proposal id, tag ids, etc.).
 */
import path from 'path';
import { promises as fs } from 'fs';
import { getServerSession } from 'next-auth/next';
import type { TestAccount } from '@/test-utils/accounts';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({
  communityStorage: { get: jest.fn(), isMember: jest.fn(async () => false) },
}));
jest.mock('@/lib/hybrid-storage-poll-vote', () => ({
  pollStorage: { getAll: jest.fn(async () => []) },
}));
jest.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() } } }));
jest.mock('@/lib/device/keystore', () => ({
  ...jest.requireActual('@/lib/device/keystore'),
  deviceBoot: jest.fn(async () => {}),
  getUnlocked: jest.fn(() => null),
}));

const PHASE = process.env.DEMOS_RESTART_PHASE;
const SCRATCH = process.env.DEMOS_RESTART_DIR || process.env.DEMOS_DATA_DIR;
const MARKER = SCRATCH ? path.join(SCRATCH, 'restart-check.json') : '';
const ACTIVE = (PHASE === 'write' || PHASE === 'verify') && !!SCRATCH;

let author = 'restart-author';
let invitee = 'restart-invitee';
const accounts = new Map<string, TestAccount>();
const asUser = (id: string) => {
  const account = accounts.get(id);
  require('@/lib/device/keystore').getUnlocked.mockReturnValue(account
    ? { device: account.device, accountId: id, displayName: 'Synthetic restart account' } : null);
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id } });
};
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (method: string, body?: unknown) =>
  new Request('http://localhost/api/proposals', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

// Loaded lazily inside the phase so a normal suite run never touches disk.
let handlers: any;
let stores: any;
let hybridStorage: any;

const bootDurableStorage = () => {
  // Force the production server path through the facade: no window,
  // no JEST_WORKER_ID. Must happen before hybrid-storage.ts evaluates.
  delete (globalThis as any).window;
  delete (globalThis as any).document;
  delete (globalThis as any).navigator;
  delete process.env.JEST_WORKER_ID;

  hybridStorage = require('@/lib/hybrid-storage').default;
  stores = {
    proposalStorage: require('@/lib/hybrid-storage-proposal').proposalStorage,
    proposalVersionStorage: require('@/lib/hybrid-storage-proposal').proposalVersionStorage,
    tagStorage: require('@/lib/hybrid-storage-tag').tagStorage,
  };
  handlers = {
    POST: require('./route').POST,
    GET: require('./[id]/route').GET,
    PUT: require('./[id]/route').PUT,
    collabGET: require('./[id]/collaborators/route').GET,
    invite: require('./[id]/collaborators/route').POST,
    collabPATCH: require('./[id]/collaborators/[collaboratorId]/route').PATCH,
    versionsGET: require('./[id]/versions/route').GET,
  };
};

(ACTIVE ? describe : describe.skip)('restart durability — real FileAdapter across a process boundary', () => {
  beforeAll(async () => {
    bootDurableStorage();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    if (PHASE === 'write') {
      const { mkTestAccount } = require('@/test-utils/accounts');
      const owner: TestAccount = await mkTestAccount('restart-author');
      const collaborator: TestAccount = await mkTestAccount('restart-invitee');
      author = owner.accountId; invitee = collaborator.accountId;
      accounts.set(author, owner); accounts.set(invitee, collaborator);
    } else {
      const manifest = JSON.parse(await fs.readFile(MARKER, 'utf8'));
      author = manifest.author; invitee = manifest.invitee;
    }
    require('@/lib/prisma').prisma.user.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === invitee ? { id: invitee, name: 'Synthetic Invitee' } : null);
  });

  it('reports the durable FileAdapter as active', async () => {
    const status = await hybridStorage.getStatus();
    expect(status).toMatchObject({ persistent: true });
    expect(status.adapters).toContain('FileAdapter');
  });

  if (PHASE === 'write') {
    it('WRITE: writes tagged proposal, revision 2, and a revoked collaborator', async () => {
      const { proposalStorage, tagStorage } = stores;
      const { POST, PUT, invite, collabPATCH } = handlers;

      asUser(author);
      const existing = await tagStorage.findOrCreate('Restart Existing', author);
      expect(existing).not.toBeNull();
      const created = await (
        await POST(request('POST', {
          title: 'Restart v1',
          description: 'Synthetic restart-check proposal',
          content: { summary: 'Original content' },
          sections: [{ id: 'restart-section', title: 'Original section', content: 'Original text', order: 0 }],
          tags: ['Restart New', { id: existing!.id }],
        }))
      ).json();
      expect(created?.id).toBeTruthy();
      const id = created.id as string;

      // Edit → revision 2 appended.
      expect((await PUT(request('PUT', {
        title: 'Restart v2', content: { summary: 'Edited content' },
      }), context(id))).status).toBe(200);

      // Invite synthetic existing user → pending → accept → role change → revoke.
      const invited = await invite(request('POST', {
        userId: invitee, role: 'editor',
      }), context(id));
      expect(invited.status).toBe(201);
      const invitation = await invited.json();
      const collaboratorContext = () => ({ params: Promise.resolve({ id, collaboratorId: invitation.id }) });

      asUser(invitee);
      expect((await collabPATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(200);
      asUser(author);
      const changed = await collabPATCH(request('PATCH', { role: 'viewer' }), collaboratorContext());
      expect(changed.status).toBe(200);
      expect(await changed.json()).toMatchObject({ role: 'viewer', status: 'pending', acceptedAt: null });
      expect((await collabPATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(403);
      asUser(invitee);
      expect((await collabPATCH(request('PATCH', { status: 'accepted' }), collaboratorContext())).status).toBe(200);
      asUser(author);
      expect((await collabPATCH(request('PATCH', { status: 'revoked' }), collaboratorContext())).status).toBe(200);
      const revoked = await require('@/lib/records/server-view').serverView.head('collaboration', `${id}|${invitee}`);
      expect(revoked?.data).toMatchObject({ collaboratorId: invitee, role: 'viewer', status: 'revoked', authorId: author });

      // Hand the proposal id + expectations to the verify process.
      await fs.writeFile(MARKER, JSON.stringify({
        proposalId: id,
        author, invitee,
        collaboratorId: invitation.id,
        existingTag: { id: existing!.id, name: 'Restart Existing' },
        newTagName: 'Restart New',
      }));
    });
  }

  if (PHASE === 'verify') {
    it('VERIFY: proposal, tags, revisions and revoked access survive a real restart', async () => {
      const { proposalStorage, proposalVersionStorage, tagStorage } = stores;
      const { GET, collabGET, versionsGET } = handlers;
      const manifest = JSON.parse(await fs.readFile(MARKER, 'utf8'));
      const { proposalId: id } = manifest;

      // Author reads the current head: v2 content, resolved {id,name} tags.
      asUser(author);
      const response = await GET(request('GET'), context(id));
      expect(response.status).toBe(200);
      const proposal = await response.json();
      const newTag = (await tagStorage.getAll()).find((t: any) => t.name === manifest.newTagName);
      expect(newTag).toBeDefined(); // tag catalog survived; no dangling tagIds
      const expectedTags = [manifest.existingTag, { id: newTag!.id, name: manifest.newTagName }];
      expect(proposal.title).toBe('Restart v2');
      expect(proposal.content).toEqual({ summary: 'Edited content' });
      expect(proposal.tags).toEqual(expectedTags);
      expect(proposal.tagIds).toHaveLength(proposal.tags.length); // every tagId resolved

      // Revision history survived: v1 + v2 both present, newest first.
      const versionsResponse = await versionsGET(request('GET'), context(id));
      expect(versionsResponse.status).toBe(200);
      const versions = await versionsResponse.json();
      expect(versions.map((v: any) => ({ version: v.version, title: v.title }))).toEqual([
        { version: 2, title: 'Restart v2' },
        { version: 1, title: 'Restart v1' },
      ]);
      expect(await proposalVersionStorage.getAll(id)).toHaveLength(2);

      // Revoked-collaborator history persisted — record still readable.
      const collaborators = await (await collabGET(request('GET'), context(id))).json();
      expect(collaborators).not.toContainEqual(expect.objectContaining({ userId: invitee }));
      const revoked = await require('@/lib/records/server-view').serverView.head('collaboration', `${id}|${invitee}`);
      expect(revoked?.data).toMatchObject({ collaboratorId: invitee, role: 'viewer', status: 'revoked', authorId: author });

      // Denial is durable, not an in-memory artifact: the revoked user is
      // still rejected by a brand-new process reading the same log.
      asUser(invitee);
      expect([403, 404]).toContain((await GET(request('GET'), context(id))).status);
      expect([403, 404]).toContain((await collabGET(request('GET'), context(id))).status);
    });
  }
});
