/**
 * Merged "Check for updates" decision logic (M7d): online offer wins
 * (nearby never runs), nearby is the fallback, 'latest' when neither,
 * 'unreachable' when online errored and nearby is empty, and a
 * mobile-data-gated online check still lets nearby run with a note.
 * Pure logic — no RN mocks needed.
 */
import {
  mergedResultLine, nearbyOutcomeOf, onlineOutcomeOf, runMergedUpdateCheck,
  type NearbyOutcome, type OnlineOutcome,
} from '../node/update-check';

const offer = { version: '0.1.3', releaseId: 'v0.1.3', size: 141 * 1024 * 1024, url: 'https://x/y.apk', sha256: 'ab' };
const nearbyOffer = { platform: 'android-apk', version: '0.1.3', origin: 'http://192.168.1.9:43182', signer: 'release' };

const online = (o: OnlineOutcome) => jest.fn(async () => o);
const nearby = (n: NearbyOutcome) => jest.fn(async () => n);

describe('runMergedUpdateCheck', () => {
  it('returns the online offer without calling nearby', async () => {
    const near = nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 0 });
    const r = await runMergedUpdateCheck({ checkOnline: online({ status: 'offer', offer, current: '0.1.2' }), checkNearby: near });
    expect(r).toEqual({ kind: 'online', offer, current: '0.1.2' });
    expect(near).not.toHaveBeenCalled();
    expect(mergedResultLine(r)).toBe('demOS 0.1.3 is available (141 MB)');
  });

  it('falls back to a nearby offer when online has nothing', async () => {
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'none', current: '0.1.2' }),
      checkNearby: nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 0 }),
    });
    expect(r).toMatchObject({ kind: 'nearby', updates: [nearbyOffer] });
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
    expect(r.kind).toBe('unreachable');
    expect(mergedResultLine(r)).toBe("Couldn't reach GitHub (unreachable); no newer version on nearby devices.");
  });

  it('mobile-data gated: nearby still runs and the note mentions mobile data', async () => {
    const near = nearby({ current: '0.1.2', updates: [nearbyOffer], errorCount: 0 });
    const r = await runMergedUpdateCheck({
      checkOnline: online({ status: 'skipped', reason: "'Use mobile data' is off", current: '0.1.2' }),
      checkNearby: near,
    });
    expect(near).toHaveBeenCalled();
    expect(r.kind).toBe('nearby');
    expect(r.note).toContain('mobile data');
  });
});

describe('adapters', () => {
  it('maps the gated online result to skipped', () => {
    expect(onlineOutcomeOf({ update: null, error: 'mobile-data-off' }, '0.1.2')).toEqual({
      status: 'skipped', reason: "'Use mobile data' is off", current: '0.1.2',
    });
  });
  it('maps an online offer and a transport error', () => {
    expect(onlineOutcomeOf({ update: { available: true, ...offer } }, '0.1.2')).toEqual({
      status: 'offer', offer, current: '0.1.2',
    });
    expect(onlineOutcomeOf({ update: null, error: 'unreachable' }, '0.1.2')).toEqual({
      status: 'failed', reason: 'unreachable', current: '0.1.2',
    });
  });
  it('maps the nearby check (including a null failure)', () => {
    expect(nearbyOutcomeOf({ current: '0.1.2', updates: [], errors: [{ origin: 'x', reason: 'y' }] })).toEqual({
      current: '0.1.2', updates: [], errorCount: 1,
    });
    expect(nearbyOutcomeOf(null)).toEqual({ current: null, updates: [], errorCount: 0 });
  });
});
