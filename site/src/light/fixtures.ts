/**
 * Test fixtures: REAL did:demos accounts and REAL signed records, built
 * with the same core code the nodes run. The verification tests below
 * are only honest if a "forged" record is a real signature away.
 */
import { createAccount, type DeviceKey } from '../../../demos/lib/core/identity';
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import { CryptoUtilsViem } from '../../../demos/lib/hybrid/crypto';

export interface TestAccount {
  accountId: string;
  device: DeviceKey;
  genesis: SignedObject<any>;
}

export async function mkAccount(label = 'tester'): Promise<TestAccount> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'other' });
  return { accountId, device, genesis };
}

export async function sign(
  account: TestAccount,
  data: Record<string, unknown>,
  previousCid?: string,
): Promise<SignedObject<any>> {
  // chainSeq: the fixture accounts have a genesis-only chain (seq 0),
  // which is what real nodes stamp for records signed by that device.
  return CryptoUtilsViem.createSignedObject(
    { authorId: account.accountId, chainSeq: 0, ...data },
    account.device.privateKey,
    account.device.address,
    {},
    previousCid,
  );
}

/** A minimal valid public community owned by `account` (genesis + community + join). */
export async function publicCommunityFixture(
  account: TestAccount,
  communityId = 'c1',
  name = 'Testville',
): Promise<SignedObject<any>[]> {
  const community = await sign(account, {
    type: 'community', id: communityId, name, visibility: 'public', ownerId: account.accountId,
  });
  const join = await sign(account, {
    type: 'membership', id: `${communityId}|${account.accountId}`,
    communityId, accountId: account.accountId, status: 'joined',
  });
  return [account.genesis, community, join];
}
