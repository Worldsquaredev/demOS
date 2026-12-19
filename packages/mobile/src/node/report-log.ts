/**
 * In-memory ring buffer of recent errors/warnings for bug reports.
 * Captures console.error/console.warn and uncaught JS exceptions. Nothing
 * is persisted or sent — the buffer is read only when the user explicitly
 * attaches a log tail to a bug report.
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

interface ErrorUtilsLike {
  getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void;
  setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
}

export function installReportLogCapture() {
  if (installed) return;
  installed = true;
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => { push(level, args); orig(...args); };
  }
  const eu = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  const prev = eu?.getGlobalHandler?.();
  eu?.setGlobalHandler?.((error, isFatal) => {
    push(isFatal ? 'fatal' : 'error', [error]);
    prev?.(error, isFatal);
  });
}

export function getLogTail(): string {
  return buffer.slice(-MAX_ENTRIES).join('\n');
}
