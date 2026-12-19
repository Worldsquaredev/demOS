/** @jest-environment node */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  DHT_K, bucketIndex, closestNodes, decodeNodeHeader, emptyTable, encodeNodeHeader, findNodeUrl,
  insertNode, iterativeFindNode, newChallenge, signNodeRecord, signResponse, verifyFindNodeAnswer,
  verifyNodeRecord, verifyResponse, type DhtContact, type DhtNodeRecord, type FindNodeAnswer,
} from './dht';

const https = (o: string) => o.startsWith('https://');
const didOf = (key: string) => `did:ethr:${privateKeyToAccount(key as `0x${string}`).address.toLowerCase()}`;

interface FakeNode { key: string; did: string; origin: string; record: DhtNodeRecord; knows: DhtNodeRecord[] }
async function node(i: number): Promise<FakeNode> {
  const key = generatePrivateKey();
  const origin = `https://node-${i}.lab.invalid`;
  return { key, did: didOf(key), origin, record: await signNodeRecord(key, origin), knows: [] };
}

/** A transport that answers like the real route: signed self, signed body. */
async function answer(n: FakeNode, target: string, url: string, challenge: string, forge?: string) {
  const body = JSON.stringify({ self: n.record, share: true, nodes: n.knows.slice(0, 16) });
  const { proof } = await signResponse(forge ?? n.key, url, challenge, body);
  return verifyFindNodeAnswer({ origin: n.origin, did: undefined }, url, challenge, body, proof, https);
}

test('node records bind DID, origin and lifetime to the node key', async () => {
  const key = generatePrivateKey();
  const r = await signNodeRecord(key, 'https://a.lab.invalid');
  expect(await verifyNodeRecord(r, https)).toEqual(r);
  expect(await verifyNodeRecord({ ...r, origin: 'https://b.lab.invalid' }, https)).toBeNull();
  expect(await verifyNodeRecord({ ...r, expires: r.expires + 1 }, https)).toBeNull();
  expect(await verifyNodeRecord(r, https, r.expires)).toBeNull();
  expect(await verifyNodeRecord(await signNodeRecord(key, 'http://a.lab.invalid'), https)).toBeNull();
  await expect(signNodeRecord(key, 'https://a.lab.invalid/path')).rejects.toThrow();
  expect(decodeNodeHeader(encodeNodeHeader(r))).toEqual(r);
  expect(decodeNodeHeader('not-hex')).toBeNull();
});

test('a FIND_NODE answer counts only when the dialled node proves the request', async () => {
  const a = await node(1), b = await node(2);
  a.knows = [b.record];
  const challenge = newChallenge();
  const url = findNodeUrl(a.origin, b.did, challenge);
  const ok = await answer(a, b.did, url, challenge);
  expect(ok?.self.did).toBe(a.did);
  expect(ok?.nodes.map(n => n.did)).toEqual([b.did]);
  // Wrong key, replayed for another challenge, or answering for another origin.
  expect(await answer(a, b.did, url, challenge, generatePrivateKey())).toBeNull();
  const body = JSON.stringify({ self: a.record, nodes: [] });
  const { proof } = await signResponse(a.key, url, challenge, body);
  expect(await verifyFindNodeAnswer({ origin: a.origin }, url, newChallenge(), body, proof, https)).toBeNull();
  expect(await verifyFindNodeAnswer({ origin: b.origin }, url, challenge, body, proof, https)).toBeNull();
  expect(await verifyFindNodeAnswer({ origin: a.origin, did: b.did }, url, challenge, body, proof, https)).toBeNull();
  expect(await verifyResponse(a.did, url, challenge, body, proof)).toBe(true);
});

test('k-buckets keep live entries and order by XOR distance', async () => {
  const self = didOf(generatePrivateKey());
  const table = emptyTable(self);
  const records = await Promise.all(Array.from({ length: 40 }, (_, i) => node(i).then(n => n.record)));
  for (const r of records) insertNode(table, r);
  // Half of all random ids share bucket 159 — capped at k.
  expect(table.buckets[159].length).toBeLessThanOrEqual(DHT_K);
  const target = records[7].did;
  const closest = closestNodes(table, target, 3);
  expect(closest[0].did).toBe(target);
  expect(bucketIndex(self, self)).toBe(-1);
  // A newer record for the same DID replaces the old one in place.
  const key = generatePrivateKey();
  const t2 = emptyTable(self);
  const old = await signNodeRecord(key, 'https://old.lab.invalid', Date.now() - 1000);
  insertNode(t2, old);
  insertNode(t2, await signNodeRecord(key, 'https://new.lab.invalid'));
  expect(closestNodes(t2, self).map(r => r.origin)).toEqual(['https://new.lab.invalid']);
});

test('with every starter offline, a walk from one live hint reaches unknown nodes', async () => {
  const nodes = await Promise.all(Array.from({ length: DHT_K - 1 }, (_, i) => node(i)));
  // A chain: each node knows only the next one — nobody is a directory.
  nodes.forEach((n, i) => { if (nodes[i + 1]) n.knows = [nodes[i + 1].record]; });
  const fresh = didOf(generatePrivateKey());
  const byOrigin = new Map(nodes.map(n => [n.origin, n]));
  const queried: string[] = [];
  const query = async (c: DhtContact): Promise<FindNodeAnswer | null> => {
    queried.push(c.origin);
    const n = byOrigin.get(c.origin);
    if (!n) return null; // offline starter
    const challenge = newChallenge();
    return answer(n, fresh, findNodeUrl(n.origin, fresh, challenge), challenge);
  };
  const starters = ['https://starter-1.lab.invalid', 'https://starter-2.lab.invalid'].map(origin => ({ origin }));
  const none = await iterativeFindNode({ self: fresh, target: fresh, seeds: starters, query });
  expect(none.authenticated).toEqual([]);
  const result = await iterativeFindNode({
    self: fresh, target: fresh, seeds: [...starters, { origin: nodes[0].origin }], query, maxQueries: 40,
  });
  expect(result.authenticated.map(r => r.did).sort()).toEqual(nodes.map(n => n.did).sort());
  expect(queried).toEqual(expect.arrayContaining(starters.map(s => s.origin)));
});

test('a relayed record that the node cannot back up is heard but never authenticated', async () => {
  const a = await node(1), ghost = await node(2);
  a.knows = [ghost.record];
  const fresh = didOf(generatePrivateKey());
  const result = await iterativeFindNode({
    self: fresh, target: fresh, seeds: [{ origin: a.origin }],
    query: async c => {
      if (c.origin !== a.origin) {
        // An impostor at the ghost's origin answering with its own key.
        const impostor = { ...ghost, key: generatePrivateKey() };
        const challenge = newChallenge();
        return answer(impostor, fresh, findNodeUrl(c.origin, fresh, challenge), challenge);
      }
      const challenge = newChallenge();
      return answer(a, fresh, findNodeUrl(a.origin, fresh, challenge), challenge);
    },
  });
  expect(result.authenticated.map(r => r.did)).toEqual([a.did]);
  expect(result.heard.map(r => r.did)).toContain(ghost.did);
});
