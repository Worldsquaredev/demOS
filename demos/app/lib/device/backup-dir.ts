import os from 'os';
import path from 'path';

/** Where the backup file lands on disk. The user must be able to find
 *  it immediately — it is their only recovery — so it goes to a visible
 *  Documents folder, never the hidden app-data dir. DEMOS_BACKUP_DIR
 *  overrides (tests, unusual setups). */
export function backupDir(): string {
  return process.env.DEMOS_BACKUP_DIR || path.join(os.homedir(), 'Documents', 'demOS');
}

/** Last backup path this server wrote — the reveal route opens it so
 *  the client never supplies a filesystem path. */
export let lastSavedTo: string | null = null;
export function markSavedTo(p: string) { lastSavedTo = p; }
