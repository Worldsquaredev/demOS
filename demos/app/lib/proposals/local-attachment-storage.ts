import path from 'path';
import { promises as fs } from 'fs';
import { v4 as uuidv4 } from 'uuid';
import hybridStorage from '../hybrid-storage';
import { pickHeads } from '../crdt-merge';

// Self-hosted proposal attachments: bytes live on the local filesystem
// under DEMOS_DATA_DIR, metadata lives in HybridStorage like every other
// record. Filenames never become paths — the server generates storage
// names and verifies every resolved path stays inside the uploads root.

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PROPOSAL = 10;

export class AttachmentValidationError extends Error {
  readonly status = 400;
}

export interface StoredProposalAttachment {
  id: string;
  proposalId: string;
  name: string;
  type: string;
  size: number;
  storageName: string;
  createdAt: string;
  uploadedById: string;
  uploadedByName: string | null;
}

export interface MediaAttachmentShape {
  id: string;
  name: string;
  type: string;
  size: number;
  url: string;
  createdAt: string;
  uploadedBy?: { name: string | null };
}

const uploadsRoot = () =>
  path.resolve(process.cwd(), process.env.DEMOS_DATA_DIR || '.data', 'uploads', 'proposals');

/** Resolve a storage name inside the uploads root — traversal-proof. */
const filePathFor = (storageName: string): string => {
  const root = uploadsRoot();
  // Storage names are flat generated names — no directory components,
  // ever. win32 basename treats both '/' and '\' as separators on every
  // platform, so the comparison rejects '..', '/', '\', and subdirs.
  if (typeof storageName !== 'string' || storageName.length === 0 || storageName !== path.win32.basename(storageName)) {
    throw new AttachmentValidationError('Invalid storage name');
  }
  const resolved = path.resolve(root, storageName);
  if (!resolved.startsWith(root + path.sep)) {
    throw new AttachmentValidationError('Invalid storage name');
  }
  return resolved;
};

type SniffRule = { mime: string; ext: string; check: (b: Buffer) => boolean };
const ASCII = (s: string) => Buffer.from(s, 'ascii');
const startsWith = (sig: Buffer, offset = 0) => (b: Buffer) =>
  b.length >= offset + sig.length && b.subarray(offset, offset + sig.length).equals(sig);

const ALLOWED: SniffRule[] = [
  { mime: 'image/jpeg', ext: '.jpg', check: startsWith(Buffer.from([0xff, 0xd8, 0xff])) },
  { mime: 'image/png', ext: '.png', check: startsWith(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/gif', ext: '.gif', check: (b) => startsWith(ASCII('GIF87a'))(b) || startsWith(ASCII('GIF89a'))(b) },
  { mime: 'image/webp', ext: '.webp', check: (b) => startsWith(ASCII('RIFF'))(b) && startsWith(ASCII('WEBP'), 8)(b) },
  { mime: 'application/pdf', ext: '.pdf', check: startsWith(ASCII('%PDF-')) },
  {
    mime: 'text/plain', ext: '.txt',
    check: (b) => {
      // Valid UTF-8 with no NUL or C0/C1 control bytes (except tab/LF/CR).
      if (b.length === 0) return false;
      for (const byte of b) {
        if (byte === 0 || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) || byte === 0x7f) {
          return false;
        }
      }
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(b);
        return true;
      } catch {
        return false;
      }
    },
  },
  // OOXML is a ZIP package: require the ZIP magic plus its package
  // markers so a renamed archive cannot pass.
  {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx',
    check: (b) => startsWith(ASCII('PK\x03\x04'))(b) && b.includes(ASCII('[Content_Types].xml')) && b.includes(ASCII('word/')),
  },
  {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx',
    check: (b) => startsWith(ASCII('PK\x03\x04'))(b) && b.includes(ASCII('[Content_Types].xml')) && b.includes(ASCII('xl/')),
  },
  {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: '.pptx',
    check: (b) => startsWith(ASCII('PK\x03\x04'))(b) && b.includes(ASCII('[Content_Types].xml')) && b.includes(ASCII('ppt/')),
  },
  { mime: 'application/msword', ext: '.doc', check: startsWith(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) },
  { mime: 'application/vnd.ms-excel', ext: '.xls', check: startsWith(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) },
  { mime: 'application/vnd.ms-powerpoint', ext: '.ppt', check: startsWith(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) },
];

const MIME_SET = new Set(ALLOWED.map((r) => r.mime));
export const isAllowedAttachmentType = (mime: string) => MIME_SET.has(mime);

/** Basename only, control chars stripped, bounded — display name only. */
export function sanitizeAttachmentName(raw: string, ext: string): string {
  const base = path.win32.basename(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    // Unpaired surrogates make encodeURIComponent throw on download.
    .replace(/[\uD800-\uDFFF]/g, '')
    .trim()
    .slice(0, 180);
  return base || `attachment${ext}`;
}

/**
 * Validate and persist an uploaded file. The storage name is generated
 * here — never derived from the client filename or path. Writes are
 * exclusive (wx) so an existing object can never be overwritten.
 */
export async function persistAttachmentFile(
  id: string,
  file: File
): Promise<{ storageName: string; type: string; size: number }> {
  void id;
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new AttachmentValidationError('No file provided');
  }
  const size = file.size;
  if (!size || size <= 0) throw new AttachmentValidationError('File is empty');
  if (size > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentValidationError('File exceeds the 10 MB limit');
  }
  const rule = ALLOWED.find((r) => r.mime === file.type);
  if (!rule) throw new AttachmentValidationError('This file type is not allowed');
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!rule.check(buffer)) {
    throw new AttachmentValidationError('File contents do not match its type');
  }
  const storageName = `${uuidv4()}${rule.ext}`;
  await fs.mkdir(uploadsRoot(), { recursive: true });
  await fs.writeFile(filePathFor(storageName), buffer, { flag: 'wx' });
  return { storageName, type: rule.mime, size };
}

export async function readAttachmentFile(record: StoredProposalAttachment): Promise<Buffer> {
  return fs.readFile(filePathFor(record.storageName));
}

export async function removeAttachmentFile(record: StoredProposalAttachment): Promise<void> {
  await fs.rm(filePathFor(record.storageName), { force: true });
}

// --- Metadata (HybridStorage, same adapter seam as other stores) ---

const TYPE = 'proposal-attachment';
const unwrap = (r: any) => ({ ...(r.data ?? r), type: (r.data ?? r).mimeType ?? 'application/octet-stream', cid: r.cid });
const heads = async () =>
  pickHeads(await hybridStorage.query<any>(TYPE)).map(unwrap);

export const proposalAttachmentStorage = {
  async get(id: string): Promise<StoredProposalAttachment | null> {
    return (await heads()).find((a: any) => a.id === id) ?? null;
  },
  async forProposal(proposalId: string): Promise<StoredProposalAttachment[]> {
    return (await heads())
      .filter((a: any) => a.proposalId === proposalId)
      .sort((a: any, b: any) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
  },
  async put(record: StoredProposalAttachment) {
    return hybridStorage.store({ ...record, mimeType: record.type, type: TYPE });
  },
  async delete(id: string) {
    // Remove every stored version of this logical id or pickHeads
    // resurrects an older one.
    const versions = (await hybridStorage.query<any>(TYPE))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
};

/** Attachment ids are route segments: no slashes or control bytes. */
export const isSafeAttachmentId = (id: unknown): id is string =>
  typeof id === 'string' &&
  id.length > 0 &&
  id.length <= 200 &&
  !/[/\\\x00-\x1f\x7f]/.test(id);

export const canonicalAttachmentUrl = (proposalId: string, attachmentId: string): string =>
  `/api/proposals/${proposalId}/attachments/${encodeURIComponent(attachmentId)}`;

const ATTACHMENT_META_KEYS = ['id', 'name', 'type', 'size', 'createdAt', 'uploadedBy'] as const;

/**
 * Whitelist stored attachment metadata and force a canonical download
 * URL — client-supplied url/thumbnailUrl are never kept.
 */
export function normalizeAttachmentForStorage(
  proposalId: string,
  raw: unknown
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (!isSafeAttachmentId(a.id)) return null;
  const out: Record<string, unknown> = {};
  for (const key of ATTACHMENT_META_KEYS) {
    if (a[key] !== undefined) out[key] = a[key];
  }
  out.url = canonicalAttachmentUrl(proposalId, a.id as string);
  return out;
}

/** Public metadata: never the storage name, never the uploader's id. */
export function publicAttachment(record: StoredProposalAttachment): MediaAttachmentShape {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    size: record.size,
    url: `/api/proposals/${record.proposalId}/attachments/${record.id}`,
    createdAt: record.createdAt,
    uploadedBy: record.uploadedByName ? { name: record.uploadedByName } : undefined,
  };
}
