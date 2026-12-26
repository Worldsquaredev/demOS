import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { base64ToBytes } from '../vendor/core/identity/link';
import { addAttachment, getProposal } from './api/proposals';
import { me, uuid } from './api/common';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export interface LocalAttachmentInput { uri: string; name: string; mimeType?: string; size?: number }
const starts = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((v, i) => bytes[offset + i] === v);
const ascii = (value: string) => Array.from(value, c => c.charCodeAt(0));
const contains = (bytes: Uint8Array, value: string) => {
  const signature = ascii(value);
  for (let i = 0; i <= bytes.length - signature.length; i++) if (bytes[i] === signature[0] && starts(bytes, signature, i)) return true;
  return false;
};
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const TYPES: Record<string, { ext: string; valid: (bytes: Uint8Array) => boolean }> = {
  'image/jpeg': { ext: '.jpg', valid: b => starts(b, [0xff, 0xd8, 0xff]) },
  'image/png': { ext: '.png', valid: b => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  'image/gif': { ext: '.gif', valid: b => starts(b, ascii('GIF87a')) || starts(b, ascii('GIF89a')) },
  'image/webp': { ext: '.webp', valid: b => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8) },
  'application/pdf': { ext: '.pdf', valid: b => starts(b, ascii('%PDF-')) },
  'text/plain': { ext: '.txt', valid: b => {
    if (b.some(v => v === 0 || (v < 0x20 && ![9, 10, 13].includes(v)) || v === 0x7f)) return false;
    try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; }
  } },
  'application/msword': { ext: '.doc', valid: b => starts(b, OLE) },
  'application/vnd.ms-excel': { ext: '.xls', valid: b => starts(b, OLE) },
  'application/vnd.ms-powerpoint': { ext: '.ppt', valid: b => starts(b, OLE) },
  ...Object.fromEntries([
    ['wordprocessingml.document', '.docx', 'word/'], ['spreadsheetml.sheet', '.xlsx', 'xl/'], ['presentationml.presentation', '.pptx', 'ppt/'],
  ].map(([type, ext, marker]) => [`application/vnd.openxmlformats-officedocument.${type}`, { ext,
    valid: (b: Uint8Array) => starts(b, [0x50, 0x4b, 3, 4]) && contains(b, '[Content_Types].xml') && contains(b, marker),
  }])),
};
export const ATTACHMENT_TYPES = Object.keys(TYPES);
export function attachmentExtension(bytes: Uint8Array, type: string): string {
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) throw new Error('Choose a non-empty file no larger than 10 MB.');
  const rule = TYPES[type];
  if (!rule) throw new Error('Choose a PDF, image, plain text or supported Office file.');
  if (!rule.valid(bytes)) throw new Error('The file contents do not match its reported type.');
  return rule.ext;
}
function localFile(proposalId: string, storageName: string): string {
  const accountId = me();
  if (!accountId) throw new Error('Unlock this device to access local files.');
  if (!/^[a-f0-9-]{36}\.(?:jpg|png|gif|webp|pdf|txt|doc|xls|ppt|docx|xlsx|pptx)$/.test(storageName)) throw new Error('Invalid attachment storage name.');
  if (!FileSystem.documentDirectory) throw new Error('Local file storage is unavailable.');
  return `${FileSystem.documentDirectory}proposal-attachments/${bytesToHex(sha256(utf8ToBytes(`${accountId}|${proposalId}`)))}/${storageName}`;
}
export async function addLocalAttachment(proposalId: string, asset: LocalAttachmentInput) {
  const proposal = await getProposal(proposalId);
  if (!proposal.canEdit || proposal.frozen) throw new Error('Only editors can attach files before voting opens.');
  if (proposal.attachments.length >= 10) throw new Error('A proposal may have up to 10 attachments.');
  if (!/^(?:file|content):\/\//.test(asset.uri)) throw new Error('Choose a file from this device.');
  const info = await FileSystem.getInfoAsync(asset.uri);
  if (!info.exists || info.isDirectory || info.size > MAX_ATTACHMENT_BYTES) throw new Error('Choose a local file no larger than 10 MB.');
  const encoded = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: MAX_ATTACHMENT_BYTES + 1 });
  const bytes = base64ToBytes(encoded);
  const type = asset.mimeType ?? '';
  const ext = attachmentExtension(bytes, type);
  const storageName = `${uuid()}${ext}`, destination = localFile(proposalId, storageName);
  const name = asset.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f\ud800-\udfff]/g, '').trim().slice(0, 180) || `attachment${ext}`;
  await FileSystem.makeDirectoryAsync(destination.slice(0, destination.lastIndexOf('/')), { intermediates: true });
  await FileSystem.writeAsStringAsync(destination, encoded, { encoding: FileSystem.EncodingType.Base64 });
  try {
    return await addAttachment(proposalId, { name, type, size: bytes.length, storageName, contentHash: bytesToHex(sha256(bytes)) });
  } catch (e) { await FileSystem.deleteAsync(destination, { idempotent: true }); throw e; }
}
export async function shareLocalAttachment(proposalId: string, attachmentId: string): Promise<void> {
  const attachment = (await getProposal(proposalId)).attachments.find(a => a.id === attachmentId);
  if (!attachment?.storageName) throw new Error('Only the file reference is held here. File bytes are not transferred by record sync.');
  const uri = localFile(proposalId, attachment.storageName);
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || info.isDirectory) throw new Error('This device does not hold the file. Record sync transfers metadata, not file bytes.');
  if (info.size > MAX_ATTACHMENT_BYTES) throw new Error('The local file exceeds the attachment size limit.');
  if (attachment.contentHash) {
    const encoded = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: MAX_ATTACHMENT_BYTES + 1 });
    if (bytesToHex(sha256(base64ToBytes(encoded))) !== attachment.contentHash) throw new Error('The local file does not match its signed attachment record.');
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('No sharing application is available on this device.');
  await Sharing.shareAsync(uri, { mimeType: attachment.type, dialogTitle: `Open or share ${attachment.name}` });
}
