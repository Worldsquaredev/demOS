import { execFile } from 'child_process';
import path from 'path';
import { errorResponse, json, requireUnlockedSession } from '../../_util';
import { backupDir, lastSavedTo } from '@/lib/device/backup-dir';

// POST /api/device/backup/reveal → opens the file manager at the last
// backup this server wrote (or the backup folder). The client never
// sends a path — only paths this server itself produced can be opened.
export async function POST() {
  try {
    const gate = await requireUnlockedSession();
    if (gate) return gate;
    const target = lastSavedTo ?? backupDir();
    const exists = lastSavedTo ? require('fs').existsSync(target) : false;
    if (process.platform === 'win32') {
      // /select highlights the file; falls back to opening the folder.
      const args = exists ? ['/select,', target] : [target];
      execFile('explorer.exe', args, () => {});
    } else if (process.platform === 'darwin') {
      execFile('open', exists ? ['-R', target] : [target], () => {});
    } else {
      execFile('xdg-open', [path.dirname(target)], () => {});
    }
    return json({ revealed: true, path: target });
  } catch (e) {
    return errorResponse(e);
  }
}
