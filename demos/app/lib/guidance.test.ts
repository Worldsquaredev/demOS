import { dismissTip, isTipHidden, neverShowTip, resetTips } from './guidance';

describe('guidance tips', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('shows a tip until it is dismissed for the session', () => {
    expect(isTipHidden('seconding')).toBe(false);
    dismissTip('seconding');
    expect(isTipHidden('seconding')).toBe(true);
    sessionStorage.clear(); // a new browser session
    expect(isTipHidden('seconding')).toBe(false);
  });

  it('remembers "Don’t show again" across sessions on this device', () => {
    neverShowTip('voting');
    sessionStorage.clear();
    expect(isTipHidden('voting')).toBe(true);
  });

  it('brings every tip back after a reset, leaving other storage alone', () => {
    localStorage.setItem('theme', 'dark');
    neverShowTip('a');
    dismissTip('b');
    resetTips();
    expect(isTipHidden('a')).toBe(false);
    expect(isTipHidden('b')).toBe(false);
    expect(localStorage.getItem('theme')).toBe('dark');
  });
});
