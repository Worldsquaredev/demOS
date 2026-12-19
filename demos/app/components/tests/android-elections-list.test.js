const { createRequire } = require('node:module');
const React = require('react');
const { createRoot } = require('react-dom/client');

const mobileRequire = createRequire(require.resolve('../../../../packages/mobile/package.json'));
jest.doMock(mobileRequire.resolve('react'), () => React);
jest.doMock(mobileRequire.resolve('react/jsx-runtime'), () => require('react/jsx-runtime'));
jest.doMock(mobileRequire.resolve('react-native'), () => ({
  View: ({ children }) => React.createElement('div', null, children),
  AppState: { currentState: 'active', addEventListener: jest.fn() },
}));
jest.mock('../../../../packages/mobile/src/nav', () => ({ useNav: () => ({ navigate: jest.fn() }) }));
jest.doMock('../../../../packages/mobile/src/ui', () => ({
  Txt: ({ children }) => children,
  Field: () => null,
  Btn: ({ label, onPress }) => React.createElement('button', { onClick: onPress }, label),
  ListRow: ({ title, trailing }) => React.createElement('div', null, title, ' — ', trailing),
  StatusChip: ({ label }) => label,
  Empty: ({ children }) => children,
  Loading: () => 'Loading',
}));
jest.mock('../../../../packages/mobile/src/screens/account', () => ({}));
jest.mock('../../../../packages/mobile/src/screens/activity-feed', () => ({}));
jest.mock('../../../../packages/mobile/src/screens/update-banner', () => ({}));
jest.mock('../../../../packages/mobile/src/screens/whats-new-pill', () => ({ WhatsNewPill: () => null }));
jest.mock('../../../../packages/mobile/src/node/api', () => ({ CONTEXT_LABEL: { election: 'Election' } }));
jest.mock('../../../../packages/mobile/src/node/api/home', () => ({ homeContent: jest.fn() }));
jest.mock('../../../../packages/mobile/src/node/node', () => ({ getStatus: jest.fn(), onStatusChange: jest.fn() }));

const { AppState } = require(mobileRequire.resolve('react-native'));
const { BrowseScreen } = require('../../../../packages/mobile/src/screens/home');
const { homeContent } = require('../../../../packages/mobile/src/node/api/home');
const { getStatus, onStatusChange } = require('../../../../packages/mobile/src/node/node');

const starts = Date.parse('2030-01-01T12:00:00Z');
const ends = starts + 60_000;
const act = React.act ?? require('react-dom/test-utils').act;
let container, root, revision, notify, setAppState, removeAppState, election;

function readContent() {
  const now = Date.now();
  const status = now < Date.parse(election.startDate) ? 'scheduled'
    : now < Date.parse(election.endDate) ? 'open' : 'closed';
  return {
    proposals: [], communities: [], gpolls: [], feed: [],
    votes: [{ ...election, status, statusLabel: {
      scheduled: 'Scheduled', open: 'Voting open', closed: 'Voting closed',
    }[status] }],
  };
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers({ now: starts - 10_000 });
  jest.clearAllMocks();
  election = {
    id: 'e1', kind: 'election', title: 'Town election', context: 'election',
    startDate: new Date(starts).toISOString(), endDate: new Date(ends).toISOString(),
  };
  revision = 0;
  getStatus.mockImplementation(async () => ({ dataRevision: revision }));
  onStatusChange.mockImplementation(listener => {
    notify = listener;
    return () => { notify = undefined; };
  });
  AppState.currentState = 'active';
  setAppState = state => { AppState.currentState = state; };
  removeAppState = jest.fn();
  AppState.addEventListener.mockImplementation((event, listener) => {
    setAppState = state => { AppState.currentState = state; listener(state); };
    return { remove: removeAppState };
  });
  homeContent.mockImplementation(async () => readContent());
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  jest.useRealTimers();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

const showElections = () => act(async () => root.render(React.createElement(BrowseScreen, { kind: 'elections' })));
const advance = ms => act(async () => jest.advanceTimersByTimeAsync(ms));

it('updates the same mounted row at scheduled start and end without a record write', async () => {
  await showElections();
  expect(container).toHaveTextContent('Town election — Scheduled');
  await advance(9_999);
  expect(container).toHaveTextContent('Town election — Scheduled');
  await advance(1);
  expect(container).toHaveTextContent('Town election — Voting open');
  await advance(60_000);
  expect(container).toHaveTextContent('Town election — Voting closed');
});

it('catches up on foreground resume when a boundary passed without running timers', async () => {
  await showElections();
  await act(async () => setAppState('background'));
  jest.setSystemTime(ends + 1);
  expect(container).toHaveTextContent('Town election — Scheduled');
  await act(async () => setAppState('active'));
  expect(container).toHaveTextContent('Town election — Voting closed');
});

it('keeps revision-based updates and reschedules an edited opening', async () => {
  await showElections();
  notify();
  await advance(1_000);
  expect(homeContent).toHaveBeenCalledTimes(1);
  election = { ...election, title: 'Updated election', startDate: new Date(starts + 15_000).toISOString() };
  revision++;
  notify();
  await advance(1_000);
  expect(container).toHaveTextContent('Updated election — Scheduled');
  await advance(8_000);
  expect(container).toHaveTextContent('Updated election — Scheduled');
  expect(homeContent).toHaveBeenCalledTimes(2);
  await advance(15_000);
  expect(container).toHaveTextContent('Updated election — Voting open');
});

it('refreshes a read whose scheduled status becomes stale before it finishes', async () => {
  let finishRead;
  homeContent.mockImplementationOnce(() => {
    const snapshot = readContent();
    return new Promise(resolve => { finishRead = () => resolve(snapshot); });
  });
  await showElections();
  await advance(10_000);
  await act(async () => finishRead());
  await advance(0);
  expect(container).toHaveTextContent('Town election — Voting open');
});

it('removes the timer, revision watcher and foreground subscription on exit', async () => {
  await showElections();
  await act(async () => root.unmount());
  root = null;
  expect(removeAppState).toHaveBeenCalledTimes(1);
  expect(notify).toBeUndefined();
  await advance(10_000);
  expect(homeContent).toHaveBeenCalledTimes(1);
});
