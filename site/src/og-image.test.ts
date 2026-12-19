/**
 * Link-preview assets shipped in site/public: the OG image must be a
 * real 1200x1200 (square) PNG under the 300 KB budget social scrapers impose,
 * and the Apple touch icon must be the 180x180 PNG iOS expects.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const PUBLIC = join(__dirname, '..', 'public');
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngInfo(file: string) {
  const buf = readFileSync(join(PUBLIC, file));
  expect(buf.length).toBeGreaterThan(24);
  expect(buf.subarray(0, 8).equals(PNG_SIG)).toBe(true);
  expect(buf.toString('ascii', 12, 16)).toBe('IHDR');
  return { buf, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('og-image-square.png (the address the pages use)', () => {
  it('is a square 1200x1200 PNG under 300 KB', () => {
    const { buf, width, height } = pngInfo('og-image-square.png');
    expect({ width, height }).toEqual({ width: 1200, height: 1200 });
    expect(buf.length).toBeLessThanOrEqual(300 * 1024);
  });

  it('the old /og-image.png address serves the same image', () => {
    // Link previews cached the old wide image under /og-image.png; the
    // pages moved to a new address, and the old one must not go stale.
    expect(pngInfo('og-image.png').buf.equals(pngInfo('og-image-square.png').buf)).toBe(true);
  });
});

describe('apple-touch-icon.png', () => {
  it('is a 180x180 PNG', () => {
    const { width, height } = pngInfo('apple-touch-icon.png');
    expect({ width, height }).toEqual({ width: 180, height: 180 });
  });
});
