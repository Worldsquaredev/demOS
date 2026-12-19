// Two-node M2 walkthrough: run from the repo root with `node scripts/walkthrough-two-node.mjs`.
// Starts two isolated next dev servers (3150/3151) and checks engine-validated sync end to end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP = 'demos/app';
const out = [];
const log = (...a) => { out.push(a.join(' ')); console.log(...a); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-m3-'));
// The run's log goes with its evidence, never into the repository (WALKTHROUGH_OUT overrides).
const outFile = process.env.WALKTHROUGH_OUT || path.join(dir, 'walkthrough.txt');
const saveLog = () => { fs.writeFileSync(outFile, out.join('\n')); console.log('log written to', outFile); };
const port = { A: 3150, B: 3151, C: 3152 };
const procs = [];

const wait = (p) => new Promise(async (ok) => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://localhost:${p}/api/device/status`)).status < 599) return ok(); }
    catch {}
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error(`server :${p} never came up`);
});

/** Load the TS share audit through Next's bundled jiti (no build step). */
async function loadShareAudit() {
  const req = (await import('node:module')).createRequire(path.resolve(APP, 'package.json'));
  const jiti = req('jiti')(path.resolve(APP, 'package.json'), { interopDefault: true });
  return jiti(path.resolve('demos/lib/core/records/share-audit.ts'));
}

function start(node, peers, extra = {}) {
  const peerPort = node === 'A' ? port.B : port.A;
  const p = spawn('node', ['node_modules/next/dist/bin/next', 'dev', '-p', String(port[node]), '-H', '127.0.0.1'], {
    cwd: APP,
    env: {
      ...process.env,
      DEMOS_DATA_DIR: path.join(dir, node),
      DEMOS_PEER_URL: `http://localhost:${peerPort}`,
      // Walkthrough nodes stay on loopback — no LAN peer discovery.
      DEMOS_LAN_DISCOVERY: '0',
      DEMOS_TRUSTED_PEERS: peers,
      // Sections 7/8 exercise the attributed-ballot receipt path.
      DEMOS_ALLOW_ATTRIBUTED_VOTES: '1',
      NEXT_DIST_DIR: `.next-wt-${node}`,
      // next-auth's dev fallback secret can differ between routes, failing
      // the device sign-in's CSRF check; the installed app always has one.
      NEXTAUTH_SECRET: `walkthrough-${node}`,
      NEXT_TELEMETRY_DISABLED: '1',
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  procs.push(p);
  p.stderr.on('data', (d) => { const s = String(d); if (/error|Error/.test(s)) log(`[${node}err]`, s.slice(0, 300)); });
  return p;
}

const jar = {};
async function api(node, method, url, body) {
  const res = await fetch(`http://localhost:${port[node]}${url}`, {
    method, redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(jar[node] ? { cookie: jar[node] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setC = res.headers.getSetCookie?.() ?? [];
  if (setC.length) jar[node] = setC.map((c) => c.split(';')[0]).join('; ');
  return res;
}
const get = (n, u) => api(n, 'GET', u);
const post = (n, u, b) => api(n, 'POST', u, b);

async function signin(node, pin) {
  const csrfRes = await get(node, '/api/auth/csrf');
  const csrf = await csrfRes.json();
  const res = await fetch(`http://localhost:${port[node]}/api/auth/callback/device`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: jar[node] ?? '' },
    body: new URLSearchParams({ csrfToken: csrf.csrfToken, pin, callbackUrl: '/', json: 'true' }),
  });
  const setC = res.headers.getSetCookie?.() ?? [];
  if (setC.length) jar[node] = [...(jar[node]?.split('; ') ?? []), ...setC.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
  log(`signin ${node}:`, res.status, 'cookies:', (res.headers.getSetCookie?.() ?? []).map((c) => c.split('=')[0]).join(','));
  const sess = await get(node, '/api/auth/session');
  log(`session ${node}:`, (await sess.text()).slice(0, 120));
}

const step = (n, s) => log(`\n=== ${n}: ${s}`);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 90000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(2000);
  }
}
const lines = (n) => {
  try { return fs.readFileSync(path.join(dir, n, 'hybrid-storage.jsonl'), 'utf8').split('\n').filter(Boolean).length; }
  catch { return 0; }
};

async function main() {
  log('two-node walkthrough — engine-validated writes + peer sync');
  log('data dirs:', dir);
  start('A', ''); start('B', '');
  await wait(port.A); await wait(port.B);

  step(1, 'create accounts (A=author, B=joiner)');
  const aA = await (await post('A', '/api/device/account', { displayName: 'Node A', deviceLabel: 'A', pin: 'pin-aa111' })).json();
  const aB = await (await post('B', '/api/device/account', { displayName: 'Node B', deviceLabel: 'B', pin: 'pin-bb111' })).json();
  log('A account:', aA.accountId, '\nB account:', aB.accountId);
  await signin('A', 'pin-aa111'); await signin('B', 'pin-bb111');

  // trusted peers need each node's device DID — read node-identity
  // The peer DID is the device's did:ethr address (device-key.json).
  const addrOf = (n) => JSON.parse(fs.readFileSync(path.join(dir, n, 'device-key.json'), 'utf8')).deviceAddress;
  const idA = `did:ethr:${String(addrOf('A')).toLowerCase()}`;
  const idB = `did:ethr:${String(addrOf('B')).toLowerCase()}`;
  log('node DIDs:', idA, idB);
  log('restarting with DEMOS_TRUSTED_PEERS…');
  procs.splice(0).forEach((p) => p.kill());
  await new Promise(r => setTimeout(r, 3000));
  // A also runs open sync (ADR 035) so outsider node C can pull the
  // public + ciphertext surface without an allowlist slot.
  start('A', idB, { DEMOS_OPEN_PEER_SYNC: '1' }); start('B', idA);
  await wait(port.A); await wait(port.B);
  // unlock after restart
  await signin('A', 'pin-aa111'); await signin('B', 'pin-bb111');

  step(2, 'A creates a public community');
  log('jarA:', jar.A); log('sessionA check:', (await (await get('A', '/api/auth/session')).text()).slice(0, 100));
  const cPubRes = await post('A', '/api/communities', { name: 'Public plaza', description: 'open', visibility: 'public' });
  const cPub = await cPubRes.json().catch(async () => ({ raw: await cPubRes.text() }));
  log('community POST:', cPubRes.status, JSON.stringify(cPub).slice(0, 300));
  log('community:', cPub.id, 'visibility', cPub.visibility);

  step(3, 'B sees it after sync + joins');
  const listOf = async (n) => { const j = await (await get(n, '/api/communities')).json(); return Array.isArray(j) ? j : (j.data ?? []); };
  const found = await until(async () => (await listOf('B')).find((c) => c.id === cPub.id));
  log('store lines A/B:', lines('A'), lines('B'));
  const geo = (await listOf('B')).filter((c) => String(c.id).startsWith('geo:country:'));
  log('B country communities:', geo.length);
  log('B sees community:', !!found);
  const join1 = await post('B', `/api/communities/${cPub.id}/join`, {});
  log('B joins public:', join1.status);

  step(4, 'private community: join 403 → invite → join 200');
  const cPriv = await (await post('A', '/api/communities', { name: 'Private room', visibility: 'private' })).json();
  log('private community:', cPriv.id);
  log('B sees private community:', !!(await until(async () => (await listOf('B')).some((c) => c.id === cPriv.id))));
  const joinNo = await post('B', `/api/communities/${cPriv.id}/join`, {});
  log('B private join (expect 403):', joinNo.status);
  const inv = await post('A', `/api/communities/${cPriv.id}/invites`, { inviteeId: aB.accountId });
  log('A invites B:', inv.status);
  const joinYes = await until(async () => { const r = await post('B', `/api/communities/${cPriv.id}/join`, {}); return r.ok ? r : null; });
  log('B private join after invite (expect 200):', joinYes ? joinYes.status : 'never');

  step(5, 'proposal + second → readyForVote');
  const prop = await (await post('A', '/api/proposals', { title: 'First proposal', communityId: cPub.id })).json();
  log('proposal:', prop.id);
  const sec = (await until(async () => { const r = await post('B', `/api/proposals/${prop.id}/second`, {}); return r.ok ? r : null; })) ?? await post('B', `/api/proposals/${prop.id}/second`, {});
  log('B seconds:', sec.status);
  if (sec.ok) {
    const body = await sec.json();
    log('seconds:', JSON.stringify(body.seconds), 'readyForVote:', body.readyForVote);
  }

  step(6, 'invite B as editor → B accepts → B edits → A sees');
  const inv2 = await post('A', `/api/proposals/${prop.id}/collaborators`, { userId: aB.accountId, role: 'editor' });
  log('A invites B as editor:', inv2.status);
  const acc = (await until(async () => { const r = await api('B', 'PATCH', `/api/proposals/${prop.id}/collaborators/${aB.accountId}`, { status: 'accepted' }); return r.ok ? r : null; })) ?? await api('B', 'PATCH', `/api/proposals/${prop.id}/collaborators/${aB.accountId}`, { status: 'accepted' });
  log('B accepts:', acc.status);
  const edit = await api('B', 'PUT', `/api/proposals/${prop.id}`, { description: 'edited by B' });
  log('B edits:', edit.status);
  const propA = (await until(async () => { const j = await (await get('A', `/api/proposals/${prop.id}`)).json(); return j.description === 'edited by B' ? j : null; })) ?? await (await get('A', `/api/proposals/${prop.id}`)).json().catch(() => ({}));
  log('A sees B edit:', propA.description === 'edited by B' ? 'YES' : JSON.stringify(propA).slice(0, 200));

  // Steps 7–8 use the PRIVATE community: the voting cooldown applies only
  // to public communities, and B joined it moments ago.
  step(7, 'poll in the private community: B votes, changes vote; A sees one ballot');
  const pollRes = await post('A', '/api/polls', {
    title: 'Lunch spot?', description: 'Pick one', communityId: cPriv.id, type: 'SINGLE_CHOICE',
    // Attributed ballot — polls default to anonymous since M4b; this
    // section exercises the M4a receipt path.
    isAnonymous: false,
    options: [{ text: 'Tacos' }, { text: 'Pho' }], minSelections: 1, maxSelections: 1,
  });
  const pollC = await pollRes.json().catch(() => ({}));
  log('A creates poll:', pollRes.status, pollC.id ?? JSON.stringify(pollC).slice(0, 160));
  const pub = await api('A', 'PATCH', `/api/polls/${pollC.id}`, { status: 'PUBLISHED' });
  log('A publishes poll:', pub.status, pub.ok ? '' : (await pub.text()).slice(0, 160));
  const optIds = (pollC.options ?? []).map((o) => o.id);
  const v1 = await until(async () => { const r = await post('B', `/api/polls/${pollC.id}/vote`, { optionIds: [optIds[0]] }); return r.ok ? r : null; });
  log('B votes:', v1 ? v1.status : 'never');
  const receipt = v1 ? (await v1.json()).receipts?.[0] : null;
  const wd = await api('B', 'DELETE', `/api/polls/${pollC.id}/vote`);
  const v2 = await post('B', `/api/polls/${pollC.id}/vote`, { optionIds: [optIds[1]] });
  log('B withdraws + re-votes:', wd.status, v2.status);
  const receipt2 = v2.ok ? (await v2.json()).receipts?.[0] : null;
  const seenA = await until(async () => {
    const j = await (await get('A', `/api/polls/${pollC.id}`)).json();
    const counts = (j.options ?? []).map((o) => o.voteCount);
    return counts[0] === 0 && counts[1] === 1 ? counts : null;
  });
  log('A sees counts [Tacos, Pho]:', seenA ? JSON.stringify(seenA) : 'NOT CONVERGED');
  const ver = await get('B', `/api/votes/verify?receipt=${encodeURIComponent(receipt2 ?? '')}`);
  const verBody = await ver.text();
  const verJson = JSON.parse(verBody);
  // Witness DIDs are legitimately in the response; voter/author fields are not.
  const leaksVoter = 'authorId' in verJson || 'voterId' in verJson ||
    Object.keys(verJson).some((k) => /voter|author/i.test(k));
  log('B verifies receipt:', ver.status, verBody.slice(0, 160), '| voter field exposed:', leaksVoter);
  log('old receipt (withdrawn) lookup:', (await get('B', `/api/votes/verify?receipt=${encodeURIComponent(receipt ?? '')}`)).status);

  // M4a: receipts are ballot-version cids — they verify on A after sync.
  const verA = await until(async () => {
    const j = await (await get('A', `/api/votes/verify?receipt=${encodeURIComponent(receipt2 ?? '')}`)).json().catch(() => ({}));
    return j.status === 'counted' ? j : null;
  });
  log('A verifies B receipt:', verA
    ? `${verA.status} chainValid=${verA.log?.chainValid} witnesses=${verA.log?.witnesses?.length ?? 0} logSeq=${verA.log?.seq ?? 'none'}`
    : 'never counted on A');
  const oldA = await (await get('A', `/api/votes/verify?receipt=${encodeURIComponent(receipt ?? '')}`)).json().catch(() => ({}));
  log('old receipt on A:', oldA.status ?? oldA.reason ?? 'not-found');
  const tallyA = await (await get('A', `/api/polls/${pollC.id}/tally`)).json().catch(() => ({}));
  const tallyB = await (await get('B', `/api/polls/${pollC.id}/tally`)).json().catch(() => ({}));
  log('poll tally digests equal:', tallyA.digest === tallyB.digest, '| counted:', tallyA.ballotsCounted, tallyB.ballotsCounted);
  const detailA = await (await get('A', `/api/polls/${pollC.id}`)).json().catch(() => ({}));
  log('tally totals match poll detail:', tallyA.totals?.totalVotes === detailA.totalVotes);

  step(8, 'election in the private community: nominate, approve, schedule, vote');
  const elStart = new Date(Date.now() + 150_000).toISOString();
  const elEnd = new Date(Date.now() + 3_600_000).toISOString();
  const elRes = await post('A', '/api/elections', {
    title: 'Coordinator', description: 'Choose a coordinator for the room.', type: 'FIRST_PAST_THE_POST',
    startDate: elStart, endDate: elEnd, terms: ['One month'], communityId: cPriv.id,
    isAnonymous: false, // attributed ballot — see the poll note above
  });
  const el = await elRes.json().catch(() => ({}));
  log('A creates election:', elRes.status, el.id ?? JSON.stringify(el).slice(0, 160));
  // The candidate's name comes from the account profile — no name field.
  const nomB = await until(async () => { const r = await post('B', `/api/elections/${el.id}/candidates`, {}); return r.ok ? r : null; });
  const cand = nomB ? await nomB.json() : {};
  log('B self-nominates:', nomB ? nomB.status : 'never', cand.id ?? '');
  let lastAppr = '';
  const appr = await until(async () => {
    const r = await api('A', 'PATCH', `/api/elections/${el.id}/candidates/${cand.id}`, { approved: true });
    if (!r.ok) lastAppr = `${r.status} ${(await r.text()).slice(0, 200)}`;
    return r.ok ? r : null;
  });
  log('A approves candidate:', appr ? appr.status : `never (last: ${lastAppr})`);
  // Scheduling needs at least two approved candidates: A stands too.
  const nomA = await post('A', `/api/elections/${el.id}/candidates`, {});
  const candA = await nomA.json().catch(() => ({}));
  const apprA = await api('A', 'PATCH', `/api/elections/${el.id}/candidates/${candA.id}`, { approved: true });
  log('A self-nominates + approves self:', nomA.status, apprA.status);
  log('A candidate count:', ((await (await get('A', `/api/elections/${el.id}/candidates`)).json()) ?? []).length);
  const sched = await api('A', 'PATCH', `/api/elections/${el.id}/status`, { status: 'SCHEDULED' });
  log('A schedules election:', sched.status, sched.ok ? '' : (await sched.text()).slice(0, 160));
  await sleep(Math.max(0, Date.parse(elStart) - Date.now() + 2000));
  const ev = await until(async () => { const r = await post('B', `/api/elections/${el.id}/votes`, { candidateIds: [cand.id] }); return r.ok ? r : null; });
  log('B votes in election:', ev ? ev.status : 'never');
  const evReceipt = ev ? (await ev.json()).receipts?.[0] : null;
  // M4a: the election ballot receipt verifies on A once it has synced.
  const evVerA = await until(async () => {
    if (!evReceipt) return null;
    const j = await (await get('A', `/api/votes/verify?receipt=${encodeURIComponent(evReceipt)}`)).json().catch(() => ({}));
    return j.status === 'counted' ? j : null;
  });
  log('A verifies B election receipt:', evVerA
    ? `${evVerA.status} chainValid=${evVerA.log?.chainValid} witnesses=${evVerA.log?.witnesses?.length ?? 0}`
    : `never counted on A (receipt ${evReceipt ? 'present' : 'missing'})`);
  const elSeen = await until(async () => {
    const j = await (await get('A', `/api/elections/${el.id}`)).json();
    return (j.voteCount ?? j.totalVotes ?? j._count?.votes) === 1 ? j : null;
  }, 60000);
  log('A sees 1 election ballot:', elSeen ? 'YES' : 'NO');
  if (!elSeen) {
    const j = await (await get('A', `/api/elections/${el.id}`)).json().catch(() => ({}));
    log('A election detail vote fields:', JSON.stringify(Object.fromEntries(Object.entries(j).filter(([k]) => /vote|count|ballot/i.test(k)))));
  }
  const mine = await get('B', `/api/elections/${el.id}/votes`);
  log('B reads own election vote:', mine.status);

  step(9, 'M3a: B verifies the community log chain + its own checkpoint');
  // Parse B's durable store directly — the log + checkpoints are ordinary
  // synced records, so file evidence is the honest check.
  const readStore = (n) => fs.readFileSync(path.join(dir, n, 'hybrid-storage.jsonl'), 'utf8')
    .split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const bStore = readStore('B');
  const entries = bStore.filter((o) => o.data?.type === 'community-log-entry' && o.data.communityId === cPriv.id)
    .sort((a, b) => a.data.seq - b.data.seq);
  log('B holds log entries for private community:', entries.map((e) => e.data.seq).join(','));
  // ADR 038 DAG check: every entry's prevEntryCids are held and its seq
  // is 1 + max(parent seqs); a legacy linear entry normalizes the same
  // way (prevEntryCid → [prevEntryCid]).
  const byCid = new Map(entries.map((e) => [e.cid, e]));
  const parentsOf = (e) => Array.isArray(e.data.prevEntryCids) ? e.data.prevEntryCids
    : (typeof e.data.prevEntryCid === 'string' && e.data.prevEntryCid ? [e.data.prevEntryCid] : []);
  let chainOk = entries.length > 0;
  for (const e of entries) {
    const parents = parentsOf(e);
    if (e.data.seq === 0 ? parents.length !== 0
        : parents.some((p) => !byCid.has(p)) ||
          e.data.seq !== 1 + Math.max(...parents.map((p) => byCid.get(p)?.data.seq ?? 0))) chainOk = false;
  }
  log('DAG linkage valid:', chainOk);
  // Recompute headsHash the way core does (multiformats raw CID of
  // {communityId, headCids}).
  let hashUtil = null;
  try {
    const req = (await import('node:module')).createRequire(path.resolve('demos/app/package.json'));
    const { CID } = req('multiformats/cid');
    const { sha256 } = req('@noble/hashes/sha256');
    const { create } = req('multiformats/hashes/digest');
    const json = req('multiformats/codecs/json');
    hashUtil = async (communityId, headCids) => CID.create(1, 0x55, create(0x12, sha256(json.encode({
      communityId, headCids: [...headCids].sort(),
    })))).toString();
  } catch (e) { log('hash util unavailable:', e.message); }
  // Current heads = entries nothing references; B's per-witness LWW
  // checkpoint attests exactly that set.
  const referenced = new Set(entries.flatMap(parentsOf));
  const headCids = entries.filter((e) => !referenced.has(e.cid)).map((e) => e.cid).sort();
  const bCps = bStore.filter((o) => o.data?.type === 'log-checkpoint' && o.data.communityId === cPriv.id);
  const ownCp = bCps.find((c) => c.data.authorId === aB.accountId &&
    JSON.stringify(c.data.headCids) === JSON.stringify(headCids));
  log('B emitted checkpoint for head set', headCids.length, ':', !!ownCp);
  if (ownCp && hashUtil) {
    log('B checkpoint headCids match current heads:', JSON.stringify(ownCp.data.headCids) === JSON.stringify(headCids));
    log('B checkpoint headsHash recomputes:', ownCp.data.headsHash === await hashUtil(cPriv.id, headCids));
  }
  const aCpFromB = await until(async () => readStore('A').find((o) => o.data?.type === 'log-checkpoint' &&
    o.data.communityId === cPriv.id && o.data.authorId === aB.accountId &&
    JSON.stringify(o.data.headCids) === JSON.stringify(headCids)), 30000);
  log('A holds B\'s checkpoint for the same head set:', !!aCpFromB);

  /* ---------------------------- M3c ---------------------------- */

  step(10, 'M3c: private-community records exist on disk only as sealed envelopes (D39)');
  const aStore = readStore('A');
  const aEnvelopes = aStore.filter((o) => o.data?.type === 'private-envelope' && o.data.communityId === cPriv.id);
  const aKeys = aStore.filter((o) => o.data?.type === 'community-key' && o.data.communityId === cPriv.id);
  const leaked = aStore.filter((o) =>
    o.data?.type !== 'private-envelope' &&
    o.data?.communityId === cPriv.id &&
    !['community', 'membership', 'invite', 'community-key', 'community-log-entry', 'log-checkpoint', 'sigchain-link'].includes(o.data?.type));
  log('A holds envelopes for private community:', aEnvelopes.length);
  log('A holds community-key records:', aKeys.length, '(wraps:', JSON.stringify(aKeys.map((k) => (k.data.wraps ?? []).map((w) => w.accountId))), ')');
  log('plaintext content records leaked:', leaked.length, leaked.map((o) => o.data?.type).join(',') || '(none)');
  const ctBlob = JSON.stringify(aEnvelopes.map((e) => e.data.ciphertext));
  log('ciphertext contains no poll/election titles:', !/Tacos|Pho|Coordinator|Lunch/.test(ctBlob));

  step(11, 'member B decrypts a held envelope; wraps cover A and B');
  const bEnvelopes = readStore('B').filter((o) => o.data?.type === 'private-envelope' && o.data.communityId === cPriv.id);
  log('B holds envelopes:', bEnvelopes.length);
  const bKey = readStore('B').filter((o) => o.data?.type === 'community-key' && o.data.communityId === cPriv.id)
    .sort((x, y) => x.data.seq - y.data.seq).at(-1);
  log('B key head seq/epoch:', bKey?.data.seq, bKey?.data.epoch,
    'wraps B:', (bKey?.data.wraps ?? []).some((w) => w.accountId === aB.accountId));
  const decB = await until(async () => {
    for (const env of bEnvelopes) {
      const r = await get('B', `/api/records/decrypt?cid=${encodeURIComponent(env.cid)}`);
      if (r.status === 200) return { env, body: await r.json() };
    }
    return null;
  });
  log('B decrypted envelope:', decB ? JSON.stringify(decB.body.data).slice(0, 160) : 'FAILED');

  step(12, 'outsider node C holds the envelope openly but cannot decrypt');
  start('C', '', { DEMOS_OPEN_PEER_SYNC: '1' });
  await wait(port.C);
  const aC = await (await post('C', '/api/device/account', { displayName: 'Node C', deviceLabel: 'C', pin: 'pin-cc111' })).json().catch(() => ({}));
  log('C account:', aC.accountId);
  await signin('C', 'pin-cc111');
  // C is not allowlisted on A — open sync serves it the metadata spine +
  // ciphertext only (D39). Its pulls converge on envelopes + keys.
  const cEnv = await until(async () =>
    readStore('C').find((o) => o.data?.type === 'private-envelope' && o.data.communityId === cPriv.id), 120000);
  log('C holds private-envelope:', !!cEnv);
  const cKey = await until(async () =>
    readStore('C').find((o) => o.data?.type === 'community-key' && o.data.communityId === cPriv.id), 30000);
  log('C holds community-key (wrapped ciphertext):', !!cKey);
  if (cEnv) {
    const r = await get('C', `/api/records/decrypt?cid=${encodeURIComponent(cEnv.cid)}`);
    log('C decrypt attempt (expect 403 no-wrap):', r.status);
  }
  // M4a: B's private ballot receipt resolves for member B but not for
  // outsider C — same not-found as an unknown receipt, no leak.
  const bSelf = await (await get('B', `/api/votes/verify?receipt=${encodeURIComponent(receipt2 ?? '')}`)).json().catch(() => ({}));
  const cOut = await (await get('C', `/api/votes/verify?receipt=${encodeURIComponent(receipt2 ?? '')}`)).json().catch(() => ({}));
  log('member B verifies own receipt:', bSelf.found === true ? 'found' : 'NOT FOUND');
  log('outsider C on same receipt:', cOut.found === false ? 'found:false (no leak)' : 'LEAK');

  step(13, 'minimal share (D31): foreign records held only on the deterministic share of each node');
  // The audit runs the production hold rule itself (lib/core/records/share-audit.ts) —
  // this script carries no copy of it, so it cannot drift.
  const { auditShare } = await loadShareAudit();
  let violationsTotal = 0;
  for (const [n, acct] of [['A', aA.accountId], ['B', aB.accountId], ['C', aC.accountId]]) {
    const did = `did:ethr:${String(JSON.parse(fs.readFileSync(path.join(dir, n, 'device-key.json'), 'utf8')).deviceAddress).toLowerCase()}`;
    const r = await auditShare(readStore(n), { did, accountId: acct });
    violationsTotal += r.violations.length;
    const kinds = [...new Set(r.violations.map((v) => v.type))].join(',');
    log(`node ${n}: held=${r.held}, undetermined (sealed scope)=${r.undetermined.length}, off-share violations=${r.violations.length}${kinds ? ` [${kinds}]` : ''}`);
  }
  if (violationsTotal > 0) {
    log(`\nFAIL: ${violationsTotal} record(s) held against the D31 hold rule`);
    saveLog();
    procs.forEach((p) => p.kill());
    process.exit(1);
  }

  log('\nDONE — evidence in', dir);
  saveLog();
  procs.forEach((p) => p.kill());
  process.exit(0);
}
main().catch((e) => { log('FATAL', e.stack); saveLog(); procs.forEach((p) => p.kill()); process.exit(1); });
