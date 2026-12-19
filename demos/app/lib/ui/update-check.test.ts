/**
 * Merged "Check for updates" decision logic: online offer wins (nearby
 * never runs), nearby is the fallback, 'latest' when neither, 'unreachable'
 * when online errored and nearby is empty, and a gated online check still
 * lets nearby run with a note.
 */
import { mergedResultLine, runMergedUpdateCheck } from './update-check';

const offer = { version: '0.1.3', releaseId: 'v0.1.3', size: 43 * 1024 * 1024, url: 'https://x/y', sha256: 'ab' };
const nearbyOffer = { platform: 'windows-x64', version: '0.1.3', origin: 'http://192.168.1.9:43180', signer: 'release' };

const online = (o: Parameters<typeof runMergedUpdateCheck>[0]['checkOnline'] extends () => Promise<infer T> ? T : never) =>
  jest.fn(async () => o);
const nearby = (n: { current: string | null; updates: typeof nearbyOffer[]; errorCount: number }) =>
  jest.fn(async () => n);

describe('runMergedUpdateCheck', () => {
  it('returns the online offer without calling nearby', async () => {
    const near = nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 0 });
    const r = await runMergedUpdateCheck({ checkOnline: online({ status: 'offer', offer, current: '0.1.2' }), checkNearby: near });
    expect(r).toEqual({ kind: 'online', offer, current: '0.1.2' });
    expect(near).not.toHaveBeenCalled();
    expect(mergedResultLine(r)).toBe('demOS 0.1.3 is available (43 MB)');
  });

  it('falls back to a nearby offer when online has nothing', async () => {
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'none', current: '0.1.2' }),
      checkNearby: nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 1 }),
    });
    expect(r).toMatchObject({ kind: 'nearby', updates: [nearbyOffer], errorCount: 1 });
  });

  it('reports latest when neither finds anything', async () => {
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'none', current: '0.1.2' }),
      checkNearby: nearby({ current: '0.1.2', updates: [], errorCount: 0 }),
    });
    expect(r).toEqual({ kind: 'latest', current: '0.1.2', note: undefined });
    expect(mergedResultLine(r)).toBe('You have the latest version (0.1.2).');
  });

  it('reports unreachable when online failed and nearby is empty', async () => {
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'failed', reason: 'unreachable', current: '0.1.2' }),
      checkNearby: nearby({ current: '0.1.2', updates: [], errorCount: 0 }),
    });
    expect(r).toEqual({ kind: 'unreachable', reason: 'unreachable', current: '0.1.2', note: undefined });
    expect(mergedResultLine(r)).toBe("Couldn't reach GitHub (unreachable); no newer version on nearby devices.");
  });

  it('still runs nearby when online is gated, with a note', async () => {
    const near = nearby({ current: '0.1.2', updates: [], errorCount: 0 });
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'skipped', reason: "'Use mobile data' is off", current: '0.1.2' }),
      checkNearby: near,
    });
    expect(near).toHaveBeenCalled();
    expect(r.kind).toBe('latest');
    expect(r.note).toContain('mobile data');
    const r2 = await runMergedUpdateCheck({
      checkOnline: online({ status: 'skipped', reason: "'Use mobile data' is off", current: '0.1.2' }),
      checkNearby: nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 0 }),
    });
    expect(r2).toMatchObject({ kind: 'nearby', updates: [nearbyOffer] });
    expect(r2.note).toContain('mobile data');
  });
});
