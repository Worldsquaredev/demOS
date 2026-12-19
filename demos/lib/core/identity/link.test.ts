/** @jest-environment node */
import {
  buildLinkUri,
  comparisonCode,
  linkMac,
  newLinkSecret,
  parseLinkUri,
  verifyLinkMac,
} from './link';

const URI = {
  mode: 'add-phone' as const,
  secret: newLinkSecret(),
  hosts: ['192.168.1.10:43180', '172.16.0.5:43180'],
  desktopAddress: '0x' + 'a'.repeat(40),
  accountId: 'did:demos:' + 'f'.repeat(64),
};

describe('link URI', () => {
  it('round-trips', () => {
    const uri = buildLinkUri(URI);
    expect(uri.startsWith('demos-link:1?')).toBe(true);
    expect(parseLinkUri(uri)).toEqual(URI);
  });

  it('rejects malformed URIs', () => {
    expect(() => parseLinkUri('https://x')).toThrow('not-a-link-uri');
    expect(() => parseLinkUri(buildLinkUri({ ...URI, mode: 'x' as never }))).toThrow('bad-mode');
    expect(() => parseLinkUri(buildLinkUri({ ...URI, hosts: [] }))).toThrow('bad-hosts');
    expect(() => parseLinkUri(buildLinkUri({ ...URI, desktopAddress: '0xzz' }))).toThrow('bad-desktop-address');
    expect(() => parseLinkUri(buildLinkUri({ ...URI, accountId: 'did:ethr:0x1' }))).toThrow('bad-account');
  });
});

describe('linkMac', () => {
  const body = { deviceAddress: '0x' + 'b'.repeat(40), nonce: 'abc123', label: 'phone' };

  it('verifies a correct MAC and rejects tampering', () => {
    const mac = linkMac(URI.secret, body);
    expect(verifyLinkMac(URI.secret, { ...body, mac })).toBe(true);
    expect(verifyLinkMac(URI.secret, { ...body, label: 'evil', mac })).toBe(false);
    expect(verifyLinkMac(URI.secret, { ...body, mac: '0'.repeat(64) })).toBe(false);
    expect(verifyLinkMac(newLinkSecret(), { ...body, mac })).toBe(false);
  });

  it('is key-order independent', () => {
    const a = linkMac(URI.secret, { x: 1, y: { b: 2, a: 1 } });
    const b = linkMac(URI.secret, { y: { a: 1, b: 2 }, x: 1 });
    expect(a).toBe(b);
  });
});

describe('comparisonCode', () => {
  it('is 6 digits, stable, and secret-dependent', () => {
    const c1 = comparisonCode(URI.secret, URI.desktopAddress);
    expect(c1).toMatch(/^\d{6}$/);
    expect(comparisonCode(URI.secret, URI.desktopAddress)).toBe(c1);
    expect(comparisonCode(newLinkSecret(), URI.desktopAddress)).not.toBe(c1);
  });
});
