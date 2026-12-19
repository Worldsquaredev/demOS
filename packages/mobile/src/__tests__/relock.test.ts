import { createRelockGate } from '../relock';

it('locks on return after >5 min in any non-active state', () => {
  const lock = jest.fn();
  const gate = createRelockGate(lock);
  gate('inactive', 1_000); // a screen lock may never emit 'background'
  gate('active', 1_000 + 6 * 60_000);
  expect(lock).toHaveBeenCalledTimes(1);
});

it('does not lock on a short background absence', () => {
  const lock = jest.fn();
  const gate = createRelockGate(lock);
  gate('background', 0);
  gate('active', 2 * 60_000);
  expect(lock).not.toHaveBeenCalled();
});

it('the clock starts on the first non-active transition and is not reset', () => {
  const lock = jest.fn();
  const gate = createRelockGate(lock);
  gate('inactive', 0);
  gate('background', 4 * 60_000); // later non-active states don't restart it
  gate('active', 5 * 60_000 + 1);
  expect(lock).toHaveBeenCalledTimes(1);
});

it('active clears the clock — a fresh absence needs a fresh 5 min', () => {
  const lock = jest.fn();
  const gate = createRelockGate(lock);
  gate('background', 0);
  gate('active', 60_000);
  gate('background', 120_000);
  gate('active', 120_000 + 4 * 60_000);
  expect(lock).not.toHaveBeenCalled();
  gate('background', 130_000);
  gate('active', 130_000 + 5 * 60_000 + 1);
  expect(lock).toHaveBeenCalledTimes(1);
});

describe('native lastBackgroundedAt (OS-stamped)', () => {
  const flush = () => new Promise<void>(r => setImmediate(r));

  it('locks when the native timestamp is >5 min old even if the JS background event only arrives at resume', async () => {
    const lock = jest.fn();
    const bg = Date.now() - 6 * 60_000; // OS stamped it 6 min ago
    const gate = createRelockGate(lock, 5 * 60_000,
      { lastBackgroundedAt: async () => bg });
    // Suspended runtime: 'background'/'active' both flush at resume —
    // the JS clock stamps resume-time, the native one still decides.
    gate('background');
    gate('active');
    await flush();
    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('does not lock for a short native absence', async () => {
    const lock = jest.fn();
    const bg = Date.now() - 2 * 60_000;
    const gate = createRelockGate(lock, 5 * 60_000,
      { lastBackgroundedAt: async () => bg });
    gate('background');
    gate('active');
    await flush();
    expect(lock).not.toHaveBeenCalled();
  });

  it('each native timestamp is handled once — no double lock on later actives', async () => {
    const lock = jest.fn();
    const bg = Date.now() - 6 * 60_000;
    const gate = createRelockGate(lock, 5 * 60_000,
      { lastBackgroundedAt: async () => bg });
    gate('active');
    await flush();
    gate('active');
    await flush();
    expect(lock).toHaveBeenCalledTimes(1);
  });
});
