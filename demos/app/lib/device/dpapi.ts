/**
 * Windows DPAPI (ProtectedData, CurrentUser scope) via PowerShell.
 * The script — with the base64 payload embedded in a here-string — is
 * written to powershell's stdin (`-Command -`); key material never
 * travels through argv or environment variables.
 */
import { spawn } from 'child_process';

const TIMEOUT_MS = 15_000;

async function runDpapi(direction: 'Protect' | 'Unprotect', b64: string): Promise<string> {
  if (process.platform !== 'win32') {
    throw new Error('DPAPI is only available on Windows');
  }
  // The payload is base64 ([A-Za-z0-9+/=] only), safe to embed as a
  // single-quoted literal inside the stdin script — never argv or env.
  const script = [
    `Add-Type -AssemblyName System.Security`,
    `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${direction}([Convert]::FromBase64String('${b64}'), $null, 'CurrentUser'))`,
  ].join('\r\n');

  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      ps.kill();
      reject(new Error(`DPAPI ${direction} timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    ps.stdout.on('data', (c) => (out += c));
    ps.stderr.on('data', (c) => (err += c));
    ps.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`DPAPI ${direction} failed to start: ${e.message}`));
    });
    ps.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 || !out.trim()) {
        reject(
          new Error(
            `DPAPI ${direction} failed (exit ${code}): ${err.trim() || 'no output'}`,
          ),
        );
        return;
      }
      resolve(out.trim());
    });
    ps.stdin.write(script);
    ps.stdin.end();
  });
}

/** Protect base64-encoded data for the current Windows user. */
export function dpapiProtect(b64: string): Promise<string> {
  return runDpapi('Protect', b64);
}

/** Unprotect a DPAPI blob (base64) back to the original base64 payload. */
export function dpapiUnprotect(b64: string): Promise<string> {
  return runDpapi('Unprotect', b64);
}
