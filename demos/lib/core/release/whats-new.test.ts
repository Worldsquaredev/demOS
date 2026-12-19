import { whatsNew, closeWhatsNew, changelogUrl, WHATS_NEW_MS } from './whats-new';

const NOW = Date.UTC(2027, 0, 10);

describe('"See what\'s new" after an update', () => {
  it('a fresh install records the version and shows nothing', () => {
    const r = whatsNew(null, '0.1.6', false, NOW);
    expect(r).toEqual({ state: { version: '0.1.6' }, show: false, changed: true });
  });

  it('an install that existed before this version (no record yet) counts as an update', () => {
    const r = whatsNew(null, '0.1.6', true, NOW);
    expect(r.show).toBe(true);
    expect(r.state).toEqual({ version: '0.1.6', updatedAt: NOW });
  });

  it('a newer version than the recorded one shows the pill', () => {
    const r = whatsNew({ version: '0.1.6' }, '0.1.7', true, NOW);
    expect(r).toEqual({ state: { version: '0.1.7', updatedAt: NOW }, show: true, changed: true });
  });

  it('the same version keeps its state; the pill shows for 7 days, then goes', () => {
    const s = { version: '0.1.6', updatedAt: NOW };
    expect(whatsNew(s, '0.1.6', true, NOW + WHATS_NEW_MS - 1)).toEqual({ state: s, show: true, changed: false });
    expect(whatsNew(s, '0.1.6', true, NOW + WHATS_NEW_MS).show).toBe(false);
  });

  it('closing or opening it hides it for that version only', () => {
    const closed = closeWhatsNew({ version: '0.1.6', updatedAt: NOW });
    expect(whatsNew(closed, '0.1.6', true, NOW + 1000).show).toBe(false);
    expect(whatsNew(closed, '0.1.7', true, NOW + 2000).show).toBe(true);
  });

  it('a downgrade records the running version without a pill', () => {
    const r = whatsNew({ version: '0.1.7', updatedAt: NOW }, '0.1.6', true, NOW);
    expect(r).toEqual({ state: { version: '0.1.6' }, show: false, changed: true });
  });

  it('an update stamp far in the future (a clock that ran ahead) does not pin the pill', () => {
    const s = { version: '0.1.6', updatedAt: NOW + 30 * 86_400_000 };
    expect(whatsNew(s, '0.1.6', true, NOW).show).toBe(false);
  });

  it('links to the version on the public changelog', () => {
    expect(changelogUrl('0.1.6')).toBe('https://demos.us.com/changelog/#0.1.6');
  });
});
