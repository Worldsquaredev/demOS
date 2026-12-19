// The comment API writes {targetId, content}; the engine must accept it.
import { mkTestAccount, asAccount, seedCommunity } from '../../test-utils/accounts';
import { writeRecord } from './write';
import { commentStorage } from '../hybrid-storage-social';
import type { TestAccount } from '../../test-utils/accounts';

let author: TestAccount;
beforeAll(async () => { author = await mkTestAccount('comment-author'); });

it('a comment created the way the API creates it passes the engine, and so does its edit', async () => {
  await seedCommunity(author, 'cw-c', { visibility: 'public' });
  asAccount(author);
  await writeRecord({ type: 'proposal', id: 'cw-p', title: 'p', communityId: 'cw-c', status: 'published' });
  const c = await commentStorage.create({ userId: author.accountId, targetId: 'cw-p', content: 'first', parentId: null });
  expect((await commentStorage.getForTarget('cw-p')).map((x: any) => x.content)).toEqual(['first']);
  await commentStorage.edit(c.id, { content: 'edited' });
  expect((await commentStorage.getForTarget('cw-p')).map((x: any) => x.content)).toEqual(['edited']);
});
