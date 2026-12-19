/**
 * The QR scanner facade (src/node/qr-scan.ts) over the local DemosQrScanner
 * module (zxing-android-embedded) — no Google ML Kit, no expo-camera.
 */
const mockScan = jest.fn();
let mockPresent = true;
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => (mockPresent ? { scan: mockScan } : null),
}));

beforeEach(() => { jest.resetModules(); mockScan.mockReset(); mockPresent = true; });

it('returns the scanned text and treats a cancel or empty result as null', async () => {
  const { qrScanAvailable, scanQrCode } = require('../node/qr-scan');
  expect(qrScanAvailable()).toBe(true);
  mockScan.mockResolvedValueOnce('demos-link:1?x=y');
  await expect(scanQrCode('Point at the code')).resolves.toBe('demos-link:1?x=y');
  expect(mockScan).toHaveBeenCalledWith('Point at the code');
  mockScan.mockResolvedValueOnce(null);
  await expect(scanQrCode()).resolves.toBeNull();
  mockScan.mockResolvedValueOnce('');
  await expect(scanQrCode()).resolves.toBeNull();
});

it('reports a build without the native scanner honestly', async () => {
  mockPresent = false;
  const { qrScanAvailable, scanQrCode } = require('../node/qr-scan');
  expect(qrScanAvailable()).toBe(false);
  await expect(scanQrCode()).rejects.toThrow('scanner-unavailable');
});

it('the app no longer depends on expo-camera', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pkg = require('../../package.json');
  expect(pkg.dependencies['expo-camera']).toBeUndefined();
});
