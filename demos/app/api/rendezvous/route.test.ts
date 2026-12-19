import { generatePrivateKey } from 'viem/accounts';
import { GET, POST } from './route';
import {
  RESPONSE_CHALLENGE_HEADER, RESPONSE_DID_HEADER, RESPONSE_PROOF_HEADER, signNodeRecord, signResponse,
} from '../../../lib/core/records/dht';
import {
  lookupRendezvous, registerRendezvousContact, rendezvousConfig, RENDEZVOUS_LEASE_MS, RENDEZVOUS_PATH,
} from '../../../lib/core/records/rendezvous';

const service = 'http://127.0.0.1:32731';
const origin = 'http://127.0.0.1:32732';
const url = service + RENDEZVOUS_PATH;
const config = rendezvousConfig(undefined, service);
const key = generatePrivateKey();
const request = (target: string, init: RequestInit) => {
  const req = new Request(target, init);
  return Promise.resolve(req.method === 'POST' ? POST(req) : GET(req));
};

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env, DEMOS_RENDEZVOUS_NODE: '1', DEMOS_LAB_RENDEZVOUS_NODE: '1',
    DEMOS_RENDEZVOUS_PUBLIC_ORIGIN: '',
  });
});
afterEach(() => jest.restoreAllMocks());

it('requires both the signed record and a matching one-time proof; expires the record from signed lookup results', async () => {
  const now = Date.now();
  const record = await signNodeRecord(key, origin, now, RENDEZVOUS_LEASE_MS);
  const body = JSON.stringify(record);
  const nonce = async () => (await GET(new Request(url + '?register=1')).json()).challenge;
  const registration = async (challenge: string, signingKey = key, recordBody = body, signedUrl = url) => {
    const { did, proof } = await signResponse(signingKey, signedUrl, challenge, recordBody);
    return request(url, { method: 'POST', body: recordBody, headers: {
      [RESPONSE_CHALLENGE_HEADER]: challenge, [RESPONSE_DID_HEADER]: did, [RESPONSE_PROOF_HEADER]: proof,
    } });
  };
  expect((await registration(await nonce(), generatePrivateKey())).status).toBe(401);
  expect((await registration(await nonce(), key, body, url + '?register=1')).status).toBe(401);
  expect((await registration(await nonce(), key, JSON.stringify({ ...record, signature: '0x' }))).status).toBe(401);
  expect((await registration(await nonce(), key, ' '.repeat(1500) + body)).status).toBe(400);
  const challenge = await nonce();
  expect((await registration(challenge)).status).toBe(201);
  expect((await registration(challenge)).status).toBe(401);
  expect(await lookupRendezvous(config, () => true, request)).toContainEqual(record);
  const forged = { ...record, origin: 'http://127.0.0.1:32733' };
  const tampered = async () => Response.json([forged]);
  expect(await lookupRendezvous(config, () => true, tampered)).toEqual([]);
  jest.spyOn(Date, 'now').mockReturnValue(now + RENDEZVOUS_LEASE_MS);
  expect(await GET(new Request(url)).json()).toEqual([]);
  expect(await lookupRendezvous(config, () => true, async () => Response.json([record]))).toEqual([]);
});

it('does not contact a service when disabled or when the configured list is empty', async () => {
  const network = jest.fn(request);
  const empty = rendezvousConfig();
  expect(empty.services).toEqual([]);
  for (const [cfg, active] of [[empty, true], [config, false]] as const) {
    expect(await lookupRendezvous(cfg, async () => active, network)).toEqual([]);
    await registerRendezvousContact(cfg, origin, key, async () => active, network);
  }
  expect(network).not.toHaveBeenCalled();
  process.env.DEMOS_RENDEZVOUS_NODE = '0';
  expect(GET(new Request(url)).status).toBe(404);
  expect((await POST(new Request(url, { method: 'POST' }))).status).toBe(404);
});
