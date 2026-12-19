/** @jest-environment node */
// ADR 085: the desktop prefers a device whose share holds one of its groups.
import { _groupHoldersForTests } from '@/lib/hybrid-storage';
import { groupShare, shareIndex, SHARE_MOD } from '../../../lib/core/records/sealed';
import { mkTestAccount, seedCommunity, asAccount } from '../../test-utils/accounts';

it('picks out candidates whose network DID falls in one of my groups\u2019 shares', async () => {
  const me = await mkTestAccount('holders-me');
  await seedCommunity(me, 'holders-group', {});
  asAccount(me);
  const didWith = (want: boolean) => {
    for (let i = 1; ; i++) {
      const d = `did:ethr:0x${i.toString(16).padStart(40, '0')}`;
      if ((shareIndex(d) === groupShare('holders-group')) === want) return d;
    }
  };
  const holder = { did: didWith(true), origin: 'http://h' };
  const other = { did: didWith(false), origin: 'http://o' };
  const found = await _groupHoldersForTests([other, holder]);
  if (SHARE_MOD > 1) expect(found).toEqual([holder]);
});
