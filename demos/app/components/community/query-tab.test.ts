import { queryTab } from './query-tab';

const TABS = ['proposals', 'polls', 'elections', 'meetings', 'documents'];

it('maps the Discuss, Decide and Meet tiles and other deep links to their tabs', () => {
  expect(queryTab('proposals', null, TABS)).toBe('proposals');
  expect(queryTab('polls', null, TABS)).toBe('polls');
  expect(queryTab('meetings', null, TABS)).toBe('meetings');
  expect(queryTab('gpolls', null, TABS)).toBe('polls');
  expect(queryTab(null, 'election', TABS)).toBe('elections');
  expect(queryTab('nonsense', null, TABS)).toBeNull();
  expect(queryTab(null, null, TABS)).toBeNull();
});
