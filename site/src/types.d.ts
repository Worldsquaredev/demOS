// Minimal ambient declarations for shared node-side sources the site
// bundles (they compile here under the site's tsconfig too).
interface Window {
  /** Injected by wallet extensions; only read, never required. */
  ethereum?: {
    request: (args: { method: string; params?: unknown[] }) => Promise<any>;
  };
}

// The QR code library ships no types; the site uses one call.
declare module 'qrcode' {
  const QRCode: {
    toDataURL(text: string, options?: Record<string, unknown>): Promise<string>;
    toString(text: string, options?: Record<string, unknown>): Promise<string>;
  };
  export default QRCode;
}
