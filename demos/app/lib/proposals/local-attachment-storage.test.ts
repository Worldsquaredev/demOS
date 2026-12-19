import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import {
  AttachmentValidationError,
  MAX_ATTACHMENT_BYTES,
  persistAttachmentFile,
  readAttachmentFile,
  removeAttachmentFile,
  sanitizeAttachmentName,
  StoredProposalAttachment,
} from './local-attachment-storage';

jest.mock('@/lib/hybrid-storage', () => ({
  __esModule: true,
  default: { query: jest.fn(async () => []), store: jest.fn(), delete: jest.fn() },
}));

const PDF = Buffer.from('%PDF-1.4 fake\n%%EOF');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const file = (buf: Buffer, name: string, type: string) =>
  ({ name, type, size: buf.length, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) }) as unknown as File;

let tmp: string;
let savedDir: string | undefined;

beforeEach(() => {
  savedDir = process.env.DEMOS_DATA_DIR;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-uploads-'));
  process.env.DEMOS_DATA_DIR = tmp;
});
afterEach(() => {
  if (savedDir === undefined) delete process.env.DEMOS_DATA_DIR;
  else process.env.DEMOS_DATA_DIR = savedDir;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const record = (storageName: string): StoredProposalAttachment => ({
  id: 'a1', proposalId: 'p1', name: 'n.pdf', type: 'application/pdf',
  size: 10, storageName, createdAt: '2026-01-01', uploadedById: 'u1', uploadedByName: 'U',
});

describe('persistAttachmentFile', () => {
  it('persists a valid PDF under a generated storage name', async () => {
    const r = await persistAttachmentFile('id-1', file(PDF, '../../evil.pdf', 'application/pdf'));
    expect(r.type).toBe('application/pdf');
    expect(r.storageName).toMatch(/^[0-9a-f-]+\.pdf$/);
    const buf = await readAttachmentFile(record(r.storageName));
    expect(buf.equals(PDF)).toBe(true);
    // File landed inside the uploads root, never at a user-chosen path.
    expect(fs.existsSync(path.join(tmp, 'uploads', 'proposals', r.storageName))).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'evil.pdf'))).toBe(false);
  });

  it('rejects a spoofed PDF (signature mismatch)', async () => {
    await expect(persistAttachmentFile('id-2', file(PNG, 'x.pdf', 'application/pdf')))
      .rejects.toBeInstanceOf(AttachmentValidationError);
  });

  it.each([
    [PDF, 'x.svg', 'image/svg+xml'],
    [Buffer.from('<html><script>1</script></html>'), 'x.html', 'text/html'],
    [PDF, 'x.zip', 'application/zip'],
    [PDF, 'x.exe', 'application/x-msdownload'],
  ])('rejects %s as %s', async (buf, name, type) => {
    await expect(persistAttachmentFile('id-3', file(buf, name, type)))
      .rejects.toBeInstanceOf(AttachmentValidationError);
  });

  it('rejects empty and oversized files', async () => {
    await expect(persistAttachmentFile('id-4', file(Buffer.alloc(0), 'e.pdf', 'application/pdf')))
      .rejects.toBeInstanceOf(AttachmentValidationError);
    const big = { name: 'big.pdf', type: 'application/pdf', size: MAX_ATTACHMENT_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    await expect(persistAttachmentFile('id-5', big)).rejects.toBeInstanceOf(AttachmentValidationError);
  });

  it('rejects a generic ZIP renamed to each Office type, accepts marker-bearing packages', async () => {
    const zip = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200, 7)]);
    for (const mime of [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ]) {
      await expect(persistAttachmentFile('id-z', file(zip, 'x.docx', mime)))
        .rejects.toBeInstanceOf(AttachmentValidationError);
    }
    const marker = (pkg: string) => Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.from(`[Content_Types].xml ${pkg}file.xml junk`)]);
    const docx = await persistAttachmentFile('id-w', file(marker('word/'), 'x.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
    expect(docx.storageName).toMatch(/\.docx$/);
    const xlsx = await persistAttachmentFile('id-x', file(marker('xl/'), 'x.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
    expect(xlsx.storageName).toMatch(/\.xlsx$/);
    const pptx = await persistAttachmentFile('id-p', file(marker('ppt/'), 'x.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'));
    expect(pptx.storageName).toMatch(/\.pptx$/);
  });

  it('accepts PNG and plain text by signature', async () => {
    expect((await persistAttachmentFile('id-6', file(PNG, 'x.png', 'image/png'))).storageName).toMatch(/\.png$/);
    expect((await persistAttachmentFile('id-7', file(Buffer.from('hello world\n'), 'n.txt', 'text/plain'))).storageName).toMatch(/\.txt$/);
  });
});

describe('path safety', () => {
  it('read rejects traversal storage names', async () => {
    await expect(readAttachmentFile(record('../../../etc/passwd'))).rejects.toBeInstanceOf(AttachmentValidationError);
    await expect(readAttachmentFile(record('sub/dir/x.pdf'))).rejects.toBeInstanceOf(AttachmentValidationError);
    await expect(removeAttachmentFile(record('..\\evil.pdf'))).rejects.toBeInstanceOf(AttachmentValidationError);
  });
});

describe('sanitizeAttachmentName', () => {
  it('strips paths and control chars, falls back when empty', () => {
    expect(sanitizeAttachmentName('../../etc/passwd', '.txt')).toBe('passwd');
    expect(sanitizeAttachmentName('C:\\fake\\report.pdf', '.pdf')).toBe('report.pdf');
    expect(sanitizeAttachmentName('a\0b.pdf', '.pdf')).toBe('ab.pdf');
    expect(sanitizeAttachmentName('   ', '.pdf')).toBe('attachment.pdf');
    expect(sanitizeAttachmentName('x'.repeat(300) + '.pdf', '.pdf').length).toBeLessThanOrEqual(180);
  });

  it('strips unpaired surrogates so encodeURIComponent cannot throw', () => {
    const clean = sanitizeAttachmentName('a\uD800b\uDFFF.pdf', '.pdf');
    expect(clean).toBe('ab.pdf');
    expect(() => encodeURIComponent(clean)).not.toThrow();
    expect(clean).not.toMatch(/[\r\n]/);
  });
});
