'use client';

/**
 * Client-side error/log ring buffer for bug reports. Self-installs on first
 * import: captures window 'error' / 'unhandledrejection' events plus
 * console.error / console.warn output into a bounded in-memory buffer.
 * Nothing is persisted or sent anywhere — the buffer is only read when the
 * user explicitly attaches a log tail to a bug report.
 */

const MAX_ENTRIES = 50;
const buffer: string[] = [];
let installed = false;

function push(kind: string, parts: unknown[]) {
  const text = parts
    .map((p) => {
      if (typeof p === 'string') return p;
      if (p instanceof Error) return `${p.name}: ${p.message}`;
      try { return JSON.stringify(p); } catch { return String(p); }
    })
    .join(' ')
    .slice(0, 500);
  buffer.push(`${new Date().toISOString()} [${kind}] ${text}`);
  if (buffer.length > MAX_ENTRIES) buffer.splice(0, buffer.length - MAX_ENTRIES);
}

export function installReportLogCapture() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => push('error', [e.message, e.filename ? `${e.filename}:${e.lineno}` : '']));
  window.addEventListener('unhandledrejection', (e) => push('unhandledrejection', [e.reason]));
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => { push(level, args); orig(...args); };
  }
}

export function getLogTail(): string {
  return buffer.slice(-MAX_ENTRIES).join('\n');
}
