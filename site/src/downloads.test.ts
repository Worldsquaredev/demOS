import { DOWNLOADS, HELPER_DOWNLOAD, detectPlatform } from './lib/downloads';
import { hasHelperDownload } from './lib/publication';

const ua = (userAgent: string, platform?: string) => ({ userAgent, userAgentData: platform ? { platform } : undefined });

describe('download platform detection', () => {
  it('picks Android from the user agent, including tablets', () => {
    expect(detectPlatform(ua('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile Safari/537.36'))).toBe('android');
    expect(detectPlatform(ua('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Safari/537.36'))).toBe('android');
  });

  it('picks Windows desktops', () => {
    expect(detectPlatform(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'))).toBe('windows');
  });

  it('prefers the client-hint platform when present', () => {
    expect(detectPlatform(ua('Mozilla/5.0 (X11; Linux x86_64)', 'Windows'))).toBe('windows');
    expect(detectPlatform(ua('Mozilla/5.0 (X11; Linux x86_64)', 'Android'))).toBe('android');
  });

  it('sends iPhone, Mac and Linux visitors to the download page', () => {
    expect(detectPlatform(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'))).toBe('other');
    expect(detectPlatform(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'))).toBe('other');
    expect(detectPlatform(ua('Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0'))).toBe('other');
  });

  it('links stable asset names on the latest public release', () => {
    expect(DOWNLOADS.windows.url).toBe('https://github.com/Worldsquaredev/demOS-releases/releases/latest/download/demOS-windows-x64-setup.exe');
    expect(DOWNLOADS.android.url).toBe('https://github.com/Worldsquaredev/demOS-releases/releases/latest/download/demOS-android.apk');
    expect(HELPER_DOWNLOAD).toBe('https://github.com/Worldsquaredev/demOS-releases/releases/latest/download/demos-linux-helper.tar.gz');
  });

  it('does not offer the helper download until the release carrying it', () => {
    expect(hasHelperDownload('0.1.8')).toBe(false);
    expect(hasHelperDownload('0.1.9')).toBe(true);
  });
});
