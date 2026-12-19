// Three-node M4b anonymous-voting walkthrough: run from the repo root.
// A/B/C in one community (m=3 → t=2, shareholders 3, maxRequests 3).
// NOTE: a PUBLIC community cannot work here — fresh members are inside
// the 7-day join cooldown, so the publish-time electorate snapshot would
// be empty and there is no production-reachable way to shorten it. The
// private community used below gives the same m=3 panel shape.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP = 'demos/app';
const out = [];
const log = (...a) => { out.push(a.join(' ')); console.log(...a); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-m4-'));
const port = { A: 3160, B: 3161, C: 3162 };
const procs = [];

const wait = (p) => new Promise(async (ok) => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://localhost:${p}/api/device/status`)).status < 599) return ok(); }
    catch {}
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error(`server :${p} never came up`);
});

// Full-mesh pulls: every node pulls every node directly. A relay/ring
// topology hits a real pull-cursor hole: the sync endpoint pages by
// record timestamp, so records a relay acquired AFTER the puller's
// cursor advanced are never re-served. (Reported separately.)
const ALL = ['A', 'B', 'C'].map((n) => `http://localhost:${port[n]}`).join(',');
const peerOf = { A: 'B', B: 'C', C: 'A' }; // push target only

function start(node) {
  const p = spawn('node', ['node_modules/next/dist/bin/next', 'dev', '-p', String(port[node])], {
    cwd: APP,
    env: {
      ...process.env,
      DEMOS_DATA_DIR: path.join(dir, node),
      DEMOS_PEER_URL: `http://localhost:${port[peerOf[node]]}`,
      DEMOS_BOOTSTRAP_PEERS: ALL,
      DEMOS_OPEN_PEER_SYNC: '1',
      DEMOS_LAN_DISCOVERY: '0',
      NEXT_DIST_DIR: `.next-wta-${node}`,
      NEXT_TELEMETRY_DISABLED: '1',
      DEMOS_VOTE_DUTY_MS: '2000',
      DEMOS_ANON_DELAY_MS: '0',
      DEMOS_ANON_LOG_DELAY_MS: '0',
      DEMOS_TOKEN_TIMEOUT_MS: '20000',
      // M4b-4: keep the relay observable but fast.
      DEMOS_RELAY_MIN_DELAY_MS: '300',
      DEMOS_RELAY_MAX_DELAY_MS: '2000',
      DEMOS_RELAY_RETRY_MS: '8000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  procs.push(p);
  const errPath = path.join(dir, `${node}-stderr.log`);
  const errFd = fs.openSync(errPath, 'w');
  p.stderr.on('data', (d) => { fs.writeSync(errFd, d); });
  p.stdout.on('data', (d) => { fs.writeSync(errFd, d); });
  log(`[${node}] stderr → ${errPath}`);
  return p;
}

const jar = {};
async function api(node, method, url, body) {
  const res = await fetch(`http://localhost:${port[node]}${url}`, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30_000),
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
  const csrf = await (await get(node, '/api/auth/csrf')).json();
  const res = await fetch(`http://localhost:${port[node]}/api/auth/callback/device`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: jar[node] ?? '' },
    body: new URLSearchParams({ csrfToken: csrf.csrfToken, pin, callbackUrl: '/', json: 'true' }),
  });
  const setC = res.headers.getSetCookie?.() ?? [];
  if (setC.length) jar[node] = [...(jar[node]?.split('; ') ?? []), ...setC.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
  log(`signin ${node}:`, res.status);
}

const step = (n, s) => log(`\n=== ${n}: ${s}`);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 120000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(2000);
  }
}
const readStore = (n) => fs.readFileSync(path.join(dir, n, 'hybrid-storage.jsonl'), 'utf8')
  .split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

async function main() {
  log('three-node anonymous-voting walkthrough');
  log('data dirs:', dir);
  start('A'); start('B'); start('C');
  await wait(port.A); await wait(port.B); await wait(port.C);

  step(1, 'create accounts A/B/C');
  const acct = {};
  for (const n of ['A', 'B', 'C']) {
    acct[n] = await (await post(n, '/api/device/account', { displayName: `Node ${n}`, deviceLabel: n, pin: `pin-${n}111` })).json();
    log(`${n} account:`, acct[n].accountId);
    await signin(n, `pin-${n}111`);
  }
  const didOf = (n) => `did:ethr:${String(JSON.parse(fs.readFileSync(path.join(dir, n, 'device-key.json'), 'utf8')).deviceAddress).toLowerCase()}`;
  const did = { A: didOf('A'), B: didOf('B'), C: didOf('C') };
  log('node DIDs:', did.A, did.B, did.C);
  log('open sync on all three — restart not needed, continuing');

  step(2, 'private community: A creates, B and C join (m=3)');
  // Private, not public: fresh public-community members sit inside the
  // 7-day voting cooldown, which would empty the electorate snapshot.
  const c = await (await post('A', '/api/communities', { name: 'Panel test room', visibility: 'private' })).json();
  log('community:', c.id);
  const listOf = async (n) => { const j = await (await get(n, '/api/communities')).json(); return Array.isArray(j) ? j : (j.data ?? []); };
  for (const n of ['B', 'C']) {
    await post('A', `/api/communities/${c.id}/invites`, { inviteeId: acct[n].accountId });
    const seen = await until(async () => (await listOf(n)).some((x) => x.id === c.id));
    log(`${n} sees community:`, !!seen);
    let lastJoin = '';
    let attempts = 0;
    const j = await until(async () => {
      attempts++;
      // Re-issue the invite periodically: a new version carries a new
      // cid, so a peer that dropped the first one gets a fresh serve.
      if (attempts % 20 === 1 && attempts > 1) {
        await post('A', `/api/communities/${c.id}/invites`, { inviteeId: acct[n].accountId }).catch(() => {});
      }
      const r = await post(n, `/api/communities/${c.id}/join`, {});
      if (r.ok) return r;
      lastJoin = `${r.status} ${(await r.text()).slice(0, 160)}`;
      return null;
    }, 360000);
    log(`${n} joins:`, j ? j.status : `never (last: ${lastJoin})`);
  }
  // Wait until all three nodes see 3 members — the poll's electorate is
  // snapshotted at publish, so a missing member here shrinks the panel.
  const memberCount = await until(async () => {
    for (const n of ['A', 'B', 'C']) {
      const j = await (await get(n, `/api/communities/${c.id}`)).json().catch(() => ({}));
      if ((j.memberIds ?? j.members ?? []).length !== 3) return null;
    }
    return true;
  }, 360000);
  log('all nodes see 3 members:', !!memberCount);

  step(3, 'anonymous poll: A publishes, B votes (expect 202)');
  const pollRes = await post('A', '/api/polls', {
    title: 'Lunch spot?', description: 'Pick one', communityId: c.id, type: 'SINGLE_CHOICE',
    options: [{ text: 'Tacos' }, { text: 'Pho' }], minSelections: 1, maxSelections: 1,
  });
  const poll = await pollRes.json().catch(() => ({}));
  log('A creates poll:', pollRes.status, poll.id, 'anonymous:', poll.anonymous);
  const pub = await api('A', 'PATCH', `/api/polls/${poll.id}`, { status: 'PUBLISHED' });
  log('A publishes:', pub.status, pub.ok ? '' : (await pub.text()).slice(0, 160));
  const optIds = (poll.options ?? []).map((o) => o.id);

  // B's node needs the published poll before its POST accepts.
  const bReady = await until(async () => {
    const r = await post('B', `/api/polls/${poll.id}/vote`, { optionIds: [optIds[0]] });
    return r.status === 202 ? r : null;
  }, 300000);
  const voteBody = bReady ? await bReady.json() : {};
  log('B votes:', bReady ? 202 : 'never', JSON.stringify(voteBody).slice(0, 160));

  step(4, 'duty converges: tokens → ballot (via 2-hop relay)');
  // M4b-4: between signing and the record's return through sync, B must
  // report waiting-for-relays/relaying and must NOT hold the ballot in
  // its own store — what B never stores, B's sync GET can never serve.
  let bState = null; let sawRelaying = false; let leakedEarly = null; let earlyReceipt = null;
  {
    const deadline = Date.now() + 360000;
    while (Date.now() < deadline && !bState) {
      const j = await (await get('B', `/api/polls/${poll.id}/vote`)).json().catch(() => ({}));
      earlyReceipt ??= j.receipt ?? null;
      if (j.state === 'waiting-for-relays' || j.state === 'relaying') {
        sawRelaying = true;
        if (j.receipt && leakedEarly === null) {
          leakedEarly = readStore('B').some((o) => o.cid === j.receipt);
        }
      }
      if (j.state === 'submitted' || j.state === 'revealed') bState = j;
      else await sleep(2000);
    }
  }
  log('B own-vote state:', bState ? `${bState.state} receipt=${bState.receipt}` : 'never submitted');
  const receipt = bState?.receipt ?? earlyReceipt;
  log('B relay state observed (waiting-for-relays/relaying):', sawRelaying,
    '| ballot cid in B store while relaying:', leakedEarly === null ? 'n/a' : leakedEarly);

  step(5, 'open-phase checks on A');
  // The ballot can sit in A's pending queue while panel-key dependencies
  // arrive — poll (bounded) until A's detail counts it, not a single read.
  const aDetail = await until(async () => {
    const j = await (await get('A', `/api/polls/${poll.id}`)).json().catch(() => ({}));
    return j.anon?.ballots === 1 ? j : null;
  }, 600000);
  log('A detail anon:', aDetail ? JSON.stringify(aDetail.anon) : 'never saw the ballot');
  log('every voteCount null:', aDetail ? aDetail.options.every((o) => o.voteCount === null) : 'n/a');
  const tallyA = await until(async () => {
    const j = await (await get('A', `/api/polls/${poll.id}/tally`)).json().catch(() => ({}));
    return (j.ballots ?? j.counted ?? []).length >= 1 ? j : null;
  }, 600000) ?? await (await get('A', `/api/polls/${poll.id}/tally`)).json().catch(() => ({}));
  const countedA = (tallyA.ballots ?? tallyA.counted ?? []).length;
  // Selections must not appear while open — inspect the counted entries
  // only; the response legitimately echoes the poll's option list.
  const countedJson = JSON.stringify(tallyA.ballots ?? tallyA.counted ?? []);
  const hasSelections = optIds.some((id) => countedJson.includes(id));
  log('A tally: counted', countedA, 'digest', tallyA.digest?.slice(0, 24), 'selections exposed:', hasSelections);
  const verA = await until(async () => {
    if (!receipt) return null;
    const j = await (await get('A', `/api/votes/verify?receipt=${encodeURIComponent(receipt)}`)).json().catch(() => ({}));
    return j.status === 'counted' ? j : null;
  }, 300000);
  // optionIds may be present but must be EMPTY until close (verify route
  // fills it only from an unlocked choice once the poll is closed).
  const leakedChoices = verA && Array.isArray(verA.optionIds) && verA.optionIds.length > 0;
  log('B receipt verifies on A:', verA ? verA.status : 'never', '| optionIds exposed while open:', verA ? leakedChoices : 'n/a');

  step(6, 'anonymity on disk at A');
  const aStore = readStore('A');
  const ballot = aStore.find((o) => o.data?.type === 'anon-ballot' && o.cid === receipt);
  // signers/holders/shares are protocol fields: B legitimately appears
  // there as a panel member and shareholder (all 3 members are, at m=3).
  // The voter check is about everything else: no authorId/chainSeq, no
  // device DID/address, no account id in non-protocol fields.
  const { signers, holders, shares, ...balRest } = ballot?.data ?? {};
  const ballotJson = JSON.stringify({ ...balRest, vectorClock: ballot?.vectorClock, publicKey: ballot?.publicKey });
  const bAddr = String(JSON.parse(fs.readFileSync(path.join(dir, 'B', 'device-key.json'), 'utf8')).deviceAddress);
  const leaks = [acct.B.accountId, did.B, bAddr, bAddr.toLowerCase()].filter((x) => x && ballotJson.includes(x));
  log('anon-ballot on A contains B identifiers:', leaks.length ? leaks.join(',') : 'NONE',
    '| authorId/chainSeq present:', 'authorId' in (ballot?.data ?? {}) || 'chainSeq' in (ballot?.data ?? {}));
  const logEntries = aStore.filter((o) => o.data?.type === 'community-log-entry' &&
    (o.data.recordsCids ?? o.data.cids ?? []).includes(receipt));
  const logAuthors = [...new Set(logEntries.map((e) => e.data.authorId ?? e.data.accountId))];
  log('log entries containing the ballot:', logEntries.length, 'authors:', logAuthors.join(','));
  log('logged by B?', logAuthors.includes(acct.B.accountId));

  step(7, 'anonymous election with a ~3.5 min window: B and C vote');
  const elStart = new Date(Date.now() + 90_000).toISOString();
  const elEnd = new Date(Date.now() + 240_000).toISOString();
  const elRes = await post('A', '/api/elections', {
    title: 'Coordinator', description: 'Choose a coordinator for the room.', type: 'FIRST_PAST_THE_POST',
    startDate: elStart, endDate: elEnd, terms: ['One month'], communityId: c.id,
  });
  const el = await elRes.json().catch(() => ({}));
  log('A creates election:', elRes.status, el.id, 'anonymous:', el.anonymous);
  const candIds = {};
  for (const n of ['A', 'B']) {
    const nom = await until(async () => { const r = await post(n, `/api/elections/${el.id}/candidates`, { name: `Node ${n}` }); return r.ok ? r : null; });
    const cand = nom ? await nom.json() : {};
    candIds[n] = cand.id;
    log(`${n} nominates:`, nom ? nom.status : 'never', cand.id ?? '');
    // The candidacy record must sync to A before it can be approved.
    const ap = await until(async () => {
      const r = await api('A', 'PATCH', `/api/elections/${el.id}/candidates/${cand.id}`, { approved: true });
      return r.ok ? r : null;
    }, 180000);
    log('A approves:', ap ? ap.status : 'never');
  }
  const sched = await until(async () => {
    const r = await api('A', 'PATCH', `/api/elections/${el.id}/status`, { status: 'SCHEDULED' });
    return r.ok ? r : null;
    }, 120000);
  log('A schedules:', sched ? sched.status : 'never', sched?.ok ? '' : 'failed');
  await sleep(Math.max(0, Date.parse(elStart) - Date.now() + 5000));

  for (const [n, cand] of [['B', candIds.B], ['C', candIds.A]]) {
    const v = await until(async () => { const r = await post(n, `/api/elections/${el.id}/votes`, { candidateIds: [cand] }); return r.status === 202 ? r : null; }, 300000);
    log(`${n} votes:`, v ? 202 : 'never', v ? JSON.stringify(await v.json()).slice(0, 120) : '');
  }
  for (const n of ['B', 'C']) {
    const s = await until(async () => {
      const j = await (await get(n, `/api/elections/${el.id}/votes`)).json().catch(() => ({}));
      return j.state === 'submitted' || j.state === 'revealed' ? j : null;
    }, 360000);
    log(`${n} ballot submitted:`, s ? s.state : 'never');
  }

  step(8, 'after close: shares + reveals → identical tallies');
  const closeAt = Date.parse(elEnd);
  log('waiting for close at', elEnd, `(${Math.max(0, closeAt - Date.now())}ms)`);
  await sleep(Math.max(0, closeAt - Date.now() + 5000));

  const resultsOf = async (n) => {
    const j = await (await get(n, `/api/elections/${el.id}/results`)).json().catch(() => ({}));
    const t = await (await get(n, `/api/elections/${el.id}/tally`)).json().catch(() => ({}));
    return { results: j, digest: t.digest, anon: j.anon ?? t.anon };
  };
  const conv = await until(async () => {
    const [a, b, cc] = await Promise.all([resultsOf('A'), resultsOf('B'), resultsOf('C')]);
    if (!a.digest || a.digest !== b.digest || a.digest !== cc.digest) return null;
    if ((a.anon?.unlocked ?? 0) < (a.anon?.ballots ?? 1)) return null;
    return { a, b, c: cc };
  }, 420000);
  if (!conv) {
    const [a, b, cc] = await Promise.all([resultsOf('A'), resultsOf('B'), resultsOf('C')]);
    log('NOT CONVERGED — digests:', a.digest, b.digest, cc.digest);
    log('A anon:', JSON.stringify(a.anon));
  } else {
    log('tally digests identical on A/B/C:', conv.a.digest === conv.b.digest && conv.b.digest === conv.c.digest, conv.a.digest);
    log('A anon:', JSON.stringify(conv.a.anon));
    log('disputed:', conv.a.anon?.disputed, '| unlocked == ballots:', conv.a.anon?.unlocked === conv.a.anon?.ballots);
    log('A totals:', JSON.stringify(conv.a.results.results ?? conv.a.results).slice(0, 300));
    const sameTotals = JSON.stringify(conv.a.results.results) === JSON.stringify(conv.b.results.results) &&
      JSON.stringify(conv.b.results.results) === JSON.stringify(conv.c.results.results);
    log('identical totals on A/B/C:', sameTotals);
  }

  step(9, 'relay + ADR 038 convergence: counters, ballot everywhere, zero conflicts');
  // Give pending drains a beat, then compare the immutable record sets.
  await sleep(15000);
  // M4b-4: the ballot must be held by all three nodes (it returned to B
  // through sync), B's relay counter shows the send, and some hop shows
  // the exit delivery. Counters only — never routes or origins.
  if (receipt) {
    const held = {};
    for (const n of ['A', 'B', 'C']) held[n] = readStore(n).some((o) => o.cid === receipt);
    log('ballot held on A/B/C:', JSON.stringify(held));
    const relayOf = (n) => {
      try { return JSON.parse(fs.readFileSync(path.join(dir, n, 'relay-pool.json'), 'utf8')).counters ?? {}; }
      catch { return {}; }
    };
    const [rb, ra, rc] = [relayOf('B'), relayOf('A'), relayOf('C')];
    log('relay counters: B', JSON.stringify(rb), '| A', JSON.stringify(ra), '| C', JSON.stringify(rc));
    log('B sent ≥1:', (rb.sent ?? 0) >= 1, '| an exit delivered ≥1:', ((ra.delivered ?? 0) + (rc.delivered ?? 0)) >= 1);
  } else {
    log('relay counters: skipped (no receipt)');
  }
  const setOf = (n, type) => {
    const m = new Map();
    for (const o of readStore(n)) if (o?.data?.type === type) m.set(o.data.id, o.cid);
    return m;
  };
  const sameMap = (a, b) =>
    a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
  for (const type of ['community-log-entry', 'private-envelope']) {
    const sa = setOf('A', type), sb = setOf('B', type), sc = setOf('C', type);
    const same = sameMap(sa, sb) && sameMap(sb, sc);
    log(`${type}: identical id→cid sets on A/B/C:`, same,
      `(A:${sa.size} B:${sb.size} C:${sc.size})`);
    if (!same) {
      for (const [n, s] of [['B', sb], ['C', sc]]) {
        const missing = [...sa].filter(([k, v]) => s.get(k) !== v).map(([k]) => k);
        if (missing.length) log(`  ${n} missing/divergent:`, missing.slice(0, 8));
      }
    }
  }
  let conflicts = 0;
  for (const n of ['A', 'B', 'C']) {
    const err = fs.readFileSync(path.join(dir, `${n}-stderr.log`), 'utf8');
    const n1 = (err.match(/conflicting-entry/g) ?? []).length;
    const n2 = (err.match(/conflicting-envelope/g) ?? []).length;
    conflicts += n1 + n2;
    log(`${n} stderr: conflicting-entry x${n1}, conflicting-envelope x${n2}`);
  }
  log('total conflicts:', conflicts, conflicts === 0 ? 'PASS' : 'FAIL');

  const outDir = path.join(os.tmpdir(), 'demos-m4');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'walkthrough-b.txt'), out.join('\n'));
  log('\noutput saved to', path.join(outDir, 'walkthrough-b.txt'));
}

main().catch((e) => { log('FATAL', e); try {
  const outDir = path.join(os.tmpdir(), 'demos-m4');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'walkthrough-b.txt'), out.join('\n'));
} catch {} }).finally(() => procs.forEach((p) => p.kill()));
