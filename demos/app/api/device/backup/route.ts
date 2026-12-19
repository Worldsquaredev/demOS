import { checkBackupPassphrase, exportBackup } from '@/lib/device/keystore';
import { backupDir, markSavedTo } from '@/lib/device/backup-dir';
import { errorResponse, json, requireUnlockedSession } from '../_util';
import fs from 'fs';
import path from 'path';

// POST /api/device/backup {pin, passphrase} → {fileName, fileText, savedTo}
export async function POST(request: Request) {
  try {
    const gate = await requireUnlockedSession();
    if (gate) return gate;
    const body = await request.json().catch(() => ({}));
    const { pin, passphrase } = body ?? {};
    if (typeof pin !== 'string' || typeof passphrase !== 'string') {
      return json({ error: 'pin-and-passphrase-required' }, { status: 400 });
    }
    if (!checkBackupPassphrase(passphrase)) {
      return json({ error: 'weak-passphrase' }, { status: 400 });
    }
    const fileText = await exportBackup({ pin, passphrase });
    const { getUnlocked } = await import('@/lib/device/keystore');
    const accountId = getUnlocked()!.accountId;
    // Timestamped so a newer backup never silently overwrites an older one.
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const fileName = `demos-backup-${accountId.replace(/^did:demos:/, '').slice(0, 8)}-${stamp}.json`;
    let savedTo: string | null = null;
    try {
      fs.mkdirSync(backupDir(), { recursive: true });
      savedTo = path.join(backupDir(), fileName);
      fs.writeFileSync(savedTo, fileText, 'utf8');
      markSavedTo(savedTo);
    } catch {
      // Disk write is best-effort — the browser download remains the fallback.
      savedTo = null;
    }
    return json({ fileName, fileText, savedTo });
  } catch (e) {
    return errorResponse(e);
  }
}
