/**
 * The daily 09:00 update-check slot shared by both apps, plus a
 * cross-check that the CommonJS twin (desktop/update-schedule.cjs)
 * returns identical answers for the same inputs.
 */
import { createRequire } from 'module';
import {
  AUTO_CHECK_HOUR, CHECK_RETRY_MS, DOWNLOAD_RETRY_MS, autoCheckDue, latestCheckSlot,
  nextAttemptDue, retryElapsed,
} from './schedule';

const twin = createRequire(__filename)('../../../app/desktop/update-schedule.cjs');

// Local-calendar constructors throughout — never UTC offsets — so the
// assertions hold under DST changes on both sides of the 09:00 slot.
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe('latestCheckSlot', () => {
  it('is today 09:00 after 09:00 and yesterday before it', () => {
    const after = latestCheckSlot(at(2026, 3, 10, 10));
    expect(after.getHours()).toBe(AUTO_CHECK_HOUR);
    expect(after.getDate()).toBe(10);
    const before = latestCheckSlot(at(2026, 3, 10, 8));
    expect(before.getHours()).toBe(AUTO_CHECK_HOUR);
    expect(before.getDate()).toBe(9);
    const exact = latestCheckSlot(at(2026, 3, 10, 9));
    expect(exact.getDate()).toBe(10);
  });

  it('just after midnight the slot is yesterday 09:00', () => {
    const slot = latestCheckSlot(at(2026, 3, 11, 0, 30));
    expect(slot.getDate()).toBe(10);
    expect(slot.getHours()).toBe(AUTO_CHECK_HOUR);
  });
});

describe('autoCheckDue', () => {
  const now = at(2026, 3, 10, 10);

  it('is due on the first run (null, undefined, invalid)', () => {
    expect(autoCheckDue(now, null)).toBe(true);
    expect(autoCheckDue(now, undefined)).toBe(true);
    expect(autoCheckDue(now, 'not-a-date')).toBe(true);
  });

  it('is not due after a check since today 09:00, due for an older one', () => {
    expect(autoCheckDue(now, at(2026, 3, 10, 9, 30).toISOString())).toBe(false);
    expect(autoCheckDue(now, at(2026, 3, 10, 8, 30).toISOString())).toBe(true);
    expect(autoCheckDue(now, at(2026, 3, 8, 9, 0).toISOString())).toBe(true); // two days ago
    expect(autoCheckDue(now, at(2026, 3, 10, 9, 30).getTime())).toBe(false); // epoch ms
  });

  it('before 09:00 a check since yesterday 09:00 still counts', () => {
    const early = at(2026, 3, 10, 8);
    expect(autoCheckDue(early, at(2026, 3, 9, 9, 30).toISOString())).toBe(false);
    expect(autoCheckDue(early, at(2026, 3, 9, 8, 30).toISOString())).toBe(true);
  });

  it('works across DST boundaries (US spring forward and fall back)', () => {
    // Constructing with local fields keeps these assertions valid whatever
    // the machine zone is; a DST switch just moves the offset.
    for (const d of [at(2026, 3, 8, 10), at(2026, 11, 1, 10)]) {
      const slot = latestCheckSlot(d);
      expect(slot.getHours()).toBe(AUTO_CHECK_HOUR);
      expect(slot.getDate()).toBe(d.getDate());
      expect(autoCheckDue(d, at(d.getFullYear(), d.getMonth() + 1, d.getDate(), 8).toISOString())).toBe(true);
      expect(autoCheckDue(d, at(d.getFullYear(), d.getMonth() + 1, d.getDate(), 9, 30).toISOString())).toBe(false);
    }
  });
});

describe('clock rollback (a clock that ran ahead, then was corrected)', () => {
  const now = at(2026, 3, 10, 10);
  const ahead = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();

  it('a last automatic check stamped in the future does not suppress the daily check', () => {
    expect(autoCheckDue(now, ahead(25))).toBe(true);
    expect(autoCheckDue(now, new Date(now.getTime() + 2 * 60_000).toISOString())).toBe(false); // small drift is not a rollback
  });

  it('a transport retry scheduled far in the future is due now', () => {
    expect(nextAttemptDue(now, ahead(25))).toBe(true);
    expect(nextAttemptDue(now, new Date(now.getTime() + 10 * 60_000).toISOString())).toBe(false);
    expect(nextAttemptDue(now, new Date(now.getTime() - 1).toISOString())).toBe(true);
    expect(nextAttemptDue(now, undefined)).toBe(true);
  });

  it('a download failure stamped in the future does not block the retry', () => {
    expect(retryElapsed(now, ahead(25), DOWNLOAD_RETRY_MS)).toBe(true);
    expect(retryElapsed(now, new Date(now.getTime() - 10 * 60_000).toISOString(), DOWNLOAD_RETRY_MS)).toBe(false);
    expect(retryElapsed(now, new Date(now.getTime() - DOWNLOAD_RETRY_MS).toISOString(), DOWNLOAD_RETRY_MS)).toBe(true);
    expect(retryElapsed(now, undefined, DOWNLOAD_RETRY_MS)).toBe(true);
  });
});

describe('the CommonJS twin agrees', () => {
  const now = at(2026, 3, 10, 10);
  it('same slot and due answers for the same inputs', () => {
    expect(twin.AUTO_CHECK_HOUR).toBe(AUTO_CHECK_HOUR);
    expect(twin.CHECK_RETRY_MS).toBe(CHECK_RETRY_MS);
    expect(twin.DOWNLOAD_RETRY_MS).toBe(DOWNLOAD_RETRY_MS);
    expect(twin.latestCheckSlot(now).getTime()).toBe(latestCheckSlot(now).getTime());
    for (const last of [null, 'garbage', at(2026, 3, 10, 9, 30).toISOString(), at(2026, 3, 8, 0).toISOString(), now.getTime()]) {
      expect(twin.autoCheckDue(now, last)).toBe(autoCheckDue(now, last));
    }
    const far = new Date(now.getTime() + 25 * 86_400_000).toISOString();
    expect(twin.autoCheckDue(now, far)).toBe(autoCheckDue(now, far));
    for (const t of [undefined, far, new Date(now.getTime() + 600_000).toISOString(), new Date(now.getTime() - 1).toISOString()]) {
      expect(twin.nextAttemptDue(now, t)).toBe(nextAttemptDue(now, t));
      expect(twin.retryElapsed(now, t, DOWNLOAD_RETRY_MS)).toBe(retryElapsed(now, t, DOWNLOAD_RETRY_MS));
    }
  });
});
