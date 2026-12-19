export type Platform = 'windows' | 'android' | 'other';

export interface DeviceKey {
  privateKey: `0x${string}`;
  /** lowercase 0x address */
  address: string;
  /** did:ethr:<address> */
  did: string;
}

export interface DeviceEntry {
  /** lowercase 0x address */
  address: string;
  label: string;
  platform: Platform;
  /** ISO timestamp */
  addedAt: string;
}

export type SigchainOp =
  | { op: 'genesis'; device: DeviceEntry; nonce: string /* 32-byte hex */ }
  | { op: 'add-device'; device: DeviceEntry }
  | { op: 'revoke-device'; address: string; fromSeq: number }
  | { op: 'set-recovery'; recoveryAddress: string }
  | { op: 'recover'; device: DeviceEntry };

export type SigchainLinkData = {
  type: 'sigchain-link';
  /** `${accountId}:${seq}` */
  id: string;
  accountId: string;
  /** === accountId */
  authorId: string;
  seq: number;
  /** cid of previous link, null on genesis */
  prev: string | null;
  /** ISO timestamp */
  at: string;
} & SigchainOp;

export interface DeviceState {
  entry: DeviceEntry;
  addedSeq: number;
  revokedFromSeq?: number;
  revokedAtSeq?: number;
}

export interface SigchainState {
  accountId: string;
  headSeq: number;
  headCid: string;
  /** keyed by lowercase address */
  devices: Record<string, DeviceState>;
  recoveryAddress: string | null;
  /** seqs where >1 valid candidate existed */
  forks: number[];
  /** cids not attached to the accepted chain */
  orphans: string[];
  /** first invalid link stops the chain; reason recorded */
  errors: string[];
}

export type AuthorshipResult = { ok: true } | { ok: false; reason: string };
