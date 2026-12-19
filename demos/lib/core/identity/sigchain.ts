import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { CryptoUtilsViem } from '../../hybrid/crypto';
import type { SignedObject } from '../../hybrid/storage/types';
import { generateDeviceKey } from './keys';
import type {
  AuthorshipResult,
  DeviceEntry,
  DeviceKey,
  Platform,
  SigchainLinkData,
  SigchainOp,
  SigchainState,
} from './types';

export class SigchainError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'SigchainError';
    this.code = code;
  }
}

const ADDRESS_RE = /^0x[0-9a-f]{40}$/;
const PLATFORMS = new Set(['windows', 'android', 'other']);

function checkDeviceEntry(entry: DeviceEntry): string | null {
  if (typeof entry.label !== 'string' || entry.label.length === 0 || entry.label.length > 64) {
    return 'bad-device-label';
  }
  if (!PLATFORMS.has(entry.platform)) return 'bad-device-platform';
  if (typeof entry.addedAt !== 'string' || Number.isNaN(Date.parse(entry.addedAt))) {
    return 'bad-device-added-at';
  }
  return null;
}

/**
 * Deterministic account id derived from the genesis payload. Key order is
 * part of the spec — do not reorder: top level { at, device, nonce },
 * device { address, label, platform, addedAt }.
 */
export function deriveAccountId(genesis: { device: DeviceEntry; at: string; nonce: string }): string {
  const canonical = {
    at: genesis.at,
    device: {
      address: genesis.device.address,
      label: genesis.device.label,
      platform: genesis.device.platform,
      addedAt: genesis.device.addedAt,
    },
    nonce: genesis.nonce,
  };
  return 'did:demos:' + bytesToHex(sha256(utf8ToBytes(JSON.stringify(canonical))));
}

function makeLinkData(
  accountId: string,
  seq: number,
  prev: string | null,
  at: string,
  opFields: SigchainOp,
): SigchainLinkData {
  return {
    type: 'sigchain-link',
    id: `${accountId}:${seq}`,
    accountId,
    authorId: accountId,
    seq,
    prev,
    at,
    ...opFields,
  } as SigchainLinkData;
}

async function signLink(
  data: SigchainLinkData,
  signer: DeviceKey,
): Promise<SignedObject<SigchainLinkData>> {
  return CryptoUtilsViem.createSignedObject(
    data,
    signer.privateKey,
    signer.address,
    {},
    data.prev === null ? undefined : data.prev,
  );
}

function normalizeEntry(device: Omit<DeviceEntry, 'addedAt'> & { addedAt?: string }, at: string): DeviceEntry {
  return {
    address: device.address.toLowerCase(),
    label: device.label,
    platform: device.platform,
    addedAt: device.addedAt ?? at,
  };
}

function isActiveDevice(state: SigchainState, address: string): boolean {
  const d = state.devices[address.toLowerCase()];
  return !!d && d.revokedAtSeq === undefined;
}

function isAuthorizedSigner(state: SigchainState, signer: string): boolean {
  const addr = signer.toLowerCase();
  return isActiveDevice(state, addr) || (state.recoveryAddress !== null && addr === state.recoveryAddress);
}

/**
 * Validate a candidate link's op against the state BEFORE it. Returns null
 * when valid, an error reason string otherwise. Does not mutate state.
 */
function checkLink(link: SignedObject<SigchainLinkData>, state: SigchainState): string | null {
  const data = link.data;
  const signer = link.publicKey.toLowerCase();

  switch (data.op) {
    case 'genesis':
      // Genesis is only ever validated at seq 0 before the state exists;
      // seeing one later is malformed.
      return 'genesis-not-at-head';

    case 'add-device': {
      if (!isAuthorizedSigner(state, signer)) return 'unauthorized-signer';
      const addr = data.device.address.toLowerCase();
      if (!ADDRESS_RE.test(addr)) return 'bad-device-address';
      if (state.devices[addr]) return 'device-already-exists';
      const entryError = checkDeviceEntry(data.device);
      if (entryError) return entryError;
      return null;
    }

    case 'revoke-device': {
      if (!isAuthorizedSigner(state, signer)) return 'unauthorized-signer';
      const target = state.devices[data.address.toLowerCase()];
      if (!target || target.revokedAtSeq !== undefined) return 'unknown-or-revoked-device';
      if (!Number.isInteger(data.fromSeq) || data.fromSeq < 1 || data.fromSeq > data.seq) {
        return 'bad-from-seq';
      }
      const remaining = Object.keys(state.devices).filter(
        (a) => a !== data.address.toLowerCase() && state.devices[a].revokedAtSeq === undefined,
      );
      if (remaining.length === 0 && state.recoveryAddress === null) return 'last-device';
      return null;
    }

    case 'set-recovery': {
      if (!isAuthorizedSigner(state, signer)) return 'unauthorized-signer';
      if (!ADDRESS_RE.test(data.recoveryAddress)) return 'bad-recovery-address';
      if (state.devices[data.recoveryAddress]) return 'recovery-is-device';
      return null;
    }

    case 'recover': {
      if (state.recoveryAddress === null || signer !== state.recoveryAddress) return 'unauthorized-signer';
      const addr = data.device.address.toLowerCase();
      if (!ADDRESS_RE.test(addr)) return 'bad-device-address';
      if (state.devices[addr]) return 'device-already-exists';
      const entryError = checkDeviceEntry(data.device);
      if (entryError) return entryError;
      return null;
    }

    default:
      return 'unknown-op';
  }
}

/** Apply a validated link's op to state. */
function applyLink(link: SignedObject<SigchainLinkData>, state: SigchainState): void {
  const data = link.data;
  switch (data.op) {
    case 'add-device':
    case 'recover': {
      const entry = { ...data.device, address: data.device.address.toLowerCase() };
      state.devices[entry.address] = { entry, addedSeq: data.seq };
      break;
    }
    case 'revoke-device': {
      const target = state.devices[data.address.toLowerCase()];
      target.revokedFromSeq = data.fromSeq;
      target.revokedAtSeq = data.seq;
      break;
    }
    case 'set-recovery':
      state.recoveryAddress = data.recoveryAddress;
      break;
  }
  state.headSeq = data.seq;
  state.headCid = link.cid;
}

function genesisAccountId(link: SignedObject<SigchainLinkData>): string | null {
  const d = link.data;
  if (d.op !== 'genesis') return null;
  return deriveAccountId({ device: d.device, at: d.at, nonce: d.nonce });
}

function isValidGenesis(link: SignedObject<SigchainLinkData>): boolean {
  const d = link.data;
  if (d.op !== 'genesis' || d.seq !== 0 || d.prev !== null) return false;
  const accountId = genesisAccountId(link);
  if (accountId === null) return false;
  return (
    link.publicKey.toLowerCase() === d.device.address.toLowerCase() &&
    d.accountId === accountId &&
    d.authorId === accountId &&
    d.id === `${accountId}:0` &&
    ADDRESS_RE.test(d.device.address) &&
    checkDeviceEntry(d.device) === null
  );
}

/** Throw unless the pending link is valid against the given state. */
function assertBuildable(link: SignedObject<SigchainLinkData>, state: SigchainState): void {
  const reason = checkLink(link, state);
  if (reason !== null) throw new SigchainError(reason);
}

export async function createAccount(opts: {
  label: string;
  platform: Platform;
  now?: Date;
}): Promise<{ accountId: string; device: DeviceKey; genesis: SignedObject<SigchainLinkData> }> {
  const device = generateDeviceKey();
  const at = (opts.now ?? new Date()).toISOString();
  const nonce = bytesToHex(randomBytes(32));
  const entry: DeviceEntry = {
    address: device.address,
    label: opts.label,
    platform: opts.platform,
    addedAt: at,
  };
  const accountId = deriveAccountId({ device: entry, at, nonce });
  const data = makeLinkData(accountId, 0, null, at, { op: 'genesis', device: entry, nonce });
  const genesis = await signLink(data, device);
  return { accountId, device, genesis };
}

export async function addDevice(
  state: SigchainState,
  signer: DeviceKey,
  device: Omit<DeviceEntry, 'addedAt'> & { addedAt?: string },
  now?: Date,
): Promise<SignedObject<SigchainLinkData>> {
  const at = (now ?? new Date()).toISOString();
  const entry = normalizeEntry(device, at);
  const data = makeLinkData(state.accountId, state.headSeq + 1, state.headCid, at, {
    op: 'add-device',
    device: entry,
  });
  const link = await signLink(data, signer);
  assertBuildable(link, state);
  return link;
}

export async function revokeDevice(
  state: SigchainState,
  signer: DeviceKey,
  address: string,
  fromSeq: number = state.headSeq + 1,
  now?: Date,
): Promise<SignedObject<SigchainLinkData>> {
  const at = (now ?? new Date()).toISOString();
  const data = makeLinkData(state.accountId, state.headSeq + 1, state.headCid, at, {
    op: 'revoke-device',
    address: address.toLowerCase(),
    fromSeq,
  });
  const link = await signLink(data, signer);
  assertBuildable(link, state);
  return link;
}

export async function setRecovery(
  state: SigchainState,
  signer: DeviceKey,
  recoveryAddress: string,
  now?: Date,
): Promise<SignedObject<SigchainLinkData>> {
  const at = (now ?? new Date()).toISOString();
  const data = makeLinkData(state.accountId, state.headSeq + 1, state.headCid, at, {
    op: 'set-recovery',
    recoveryAddress: recoveryAddress.toLowerCase(),
  });
  const link = await signLink(data, signer);
  assertBuildable(link, state);
  return link;
}

export async function recoverAccount(
  state: SigchainState,
  recoveryKey: DeviceKey,
  device: Omit<DeviceEntry, 'addedAt'> & { addedAt?: string },
  now?: Date,
): Promise<SignedObject<SigchainLinkData>> {
  const at = (now ?? new Date()).toISOString();
  const entry = normalizeEntry(device, at);
  const data = makeLinkData(state.accountId, state.headSeq + 1, state.headCid, at, {
    op: 'recover',
    device: entry,
  });
  const link = await signLink(data, recoveryKey);
  assertBuildable(link, state);
  return link;
}

/**
 * Resolve a set of sigchain links into the accepted chain state.
 * Deterministic: forks are broken by lowest cid, independent of input order.
 */
export async function resolveSigchain(links: SignedObject<SigchainLinkData>[]): Promise<SigchainState> {
  const errors: string[] = [];
  const orphans: string[] = [];
  const forks: number[] = [];

  // 1. Drop links failing signature/CID verification.
  const verified: SignedObject<SigchainLinkData>[] = [];
  for (const link of links) {
    if (await CryptoUtilsViem.verifySignedObject(link as never)) {
      verified.push(link);
    } else {
      errors.push(`invalid-signature:${link.cid}`);
    }
  }

  // 2. Exactly one valid genesis; lowest cid wins for determinism, extra
  //    geneses become orphans.
  const geneses = verified.filter(isValidGenesis).sort((a, b) => (a.cid < b.cid ? -1 : 1));
  if (geneses.length === 0) {
    throw new SigchainError('no-genesis');
  }
  const genesis = geneses[0];
  const gdata = genesis.data as Extract<SigchainLinkData, { op: 'genesis' }>;
  const accountId = gdata.accountId;
  const state: SigchainState = {
    accountId,
    headSeq: 0,
    headCid: genesis.cid,
    devices: {
      [gdata.device.address.toLowerCase()]: {
        entry: { ...gdata.device, address: gdata.device.address.toLowerCase() },
        addedSeq: 0,
      },
    },
    recoveryAddress: null,
    forks,
    orphans,
    errors,
  };
  const accepted = new Set<string>([genesis.cid]);
  for (const g of geneses.slice(1)) orphans.push(g.cid);

  // 3. Extend the chain seq by seq. Candidates must match accountId,
  //    authorId, id, and point prev at the accepted head.
  const pool = verified.filter((l) => l !== genesis && !orphans.includes(l.cid));
  for (;;) {
    const nextSeq = state.headSeq + 1;
    const expectedId = `${accountId}:${nextSeq}`;
    const candidates = pool.filter(
      (l) =>
        l.data.seq === nextSeq &&
        l.data.prev === state.headCid &&
        l.data.accountId === accountId &&
        l.data.authorId === accountId &&
        l.data.id === expectedId &&
        l.data.op !== 'genesis',
    );
    if (candidates.length === 0) break;

    const valid: SignedObject<SigchainLinkData>[] = [];
    for (const c of candidates) {
      const reason = checkLink(c, state);
      if (reason === null) {
        valid.push(c);
      } else {
        errors.push(`${reason}:${c.cid}`);
        orphans.push(c.cid);
      }
    }
    if (valid.length === 0) break;

    valid.sort((a, b) => (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0));
    const winner = valid[0];
    if (valid.length > 1) {
      forks.push(nextSeq);
      for (const loser of valid.slice(1)) orphans.push(loser.cid);
    }
    applyLink(winner, state);
    accepted.add(winner.cid);
  }

  // Anything verified that never attached is an orphan.
  for (const l of verified) {
    if (!accepted.has(l.cid) && !orphans.includes(l.cid)) orphans.push(l.cid);
  }

  return state;
}

export function isDeviceAuthorized(state: SigchainState, address: string, chainSeq: number): boolean {
  const device = state.devices[address.toLowerCase()];
  if (!device) return false;
  if (!Number.isInteger(chainSeq)) return false;
  if (chainSeq < device.addedSeq || chainSeq > state.headSeq) return false;
  if (device.revokedFromSeq !== undefined && chainSeq >= device.revokedFromSeq) return false;
  return true;
}

export function validateAuthorship(
  obj: SignedObject<{ authorId?: string; chainSeq?: number }>,
  state: SigchainState,
): AuthorshipResult {
  if (obj.data?.authorId !== state.accountId) return { ok: false, reason: 'wrong-account' };
  const address = obj.publicKey.toLowerCase();
  const device = state.devices[address];
  if (!device) return { ok: false, reason: 'unknown-device' };
  const chainSeq = obj.data.chainSeq;
  if (!Number.isInteger(chainSeq)) return { ok: false, reason: 'bad-chain-seq' };
  const seq = chainSeq as number;
  if (device.revokedFromSeq !== undefined && seq >= device.revokedFromSeq) {
    return { ok: false, reason: 'device-revoked' };
  }
  if (!isDeviceAuthorized(state, address, seq)) return { ok: false, reason: 'bad-chain-seq' };
  return { ok: true };
}
