import path from 'path';
import { getServerSession } from 'next-auth/next';
import { submissionStorage } from '@/lib/hybrid-storage-submission';
import { GET } from './route';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));
// Only auth/storage are mocked: handler, templates, and converters are real.
jest.mock('@/lib/hybrid-storage-submission', () => ({ submissionStorage: { get: jest.fn() } }));

const { unzipSync, strFromU8 } = require('fflate');
const document = {
  id: 'synthetic-document', title: 'Synthetic shared plan', type: 'PROPOSAL',
  content: 'A clear decision record & next steps.',
  sections: [{ title: 'First section', content: 'Synthetic section content.' }],
  createdAt: '2026-01-01', updatedAt: '2026-01-02',
  metadata: { submittedBy: 'Synthetic author', documentVersion: '1', status: 'DRAFT' },
};
const originalCwd = process.cwd();
beforeAll(() => process.chdir(path.join(originalCwd, 'app')));
afterAll(() => process.chdir(originalCwd));
beforeEach(() => {
  jest.mocked(getServerSession).mockResolvedValue({ user: { id: 'synthetic-owner' } } as any);
  jest.mocked(submissionStorage.get).mockResolvedValue({
    id: 'synthetic-submission', title: document.title, createdBy: 'synthetic-owner',
    status: 'DRAFT', document,
  } as any);
});
const request = (format: string) => GET(
  new Request(`https://example.test/export?format=${format}&download=true`),
  { params: Promise.resolve({ id: 'synthetic-submission' }) }
);

it.each(['PROPOSAL', 'INITIATIVE', 'REPORT', 'UNKNOWN'])('exports %s using real templates to Markdown', async (type) => {
  jest.mocked(submissionStorage.get).mockResolvedValue({
    createdBy: 'synthetic-owner', title: document.title, status: 'DRAFT',
    document: { ...document, type },
  } as any);
  const response = await request('markdown');
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('text/markdown');
  expect(response.headers.get('Content-Disposition')).toMatch(/\.md"$/);
  const text = await response.text();
  expect(text).toContain('# Synthetic shared plan');
  expect(text).toContain('Author: Synthetic author');
  expect(text).toContain('Created: 2026-01-01');
  expect(text).toContain(document.content);
  expect(text).toContain('## First section');
  expect(text).toContain('Synthetic section content.');
  expect(text).toContain('Document ID: synthetic-document');
  expect(text).toContain('Version: 1');
  expect(text).toContain('DRAFT');
});

it('exports a DOCX containing title, author, sections, and metadata', async () => {
  const response = await request('docx');
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toContain('wordprocessingml.document');
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const xml = strFromU8(zip['word/document.xml']);
  for (const text of [document.title, 'Synthetic author', '2026-01-01', 'First section',
    'Synthetic section content.', 'Document ID: synthetic-document', 'Version: 1']) {
    expect(xml).toContain(text);
  }
  expect(xml).toContain('A clear decision record &amp; next steps.');
});

it('escapes user content rather than interpreting it as template HTML', async () => {
  jest.mocked(submissionStorage.get).mockResolvedValue({ createdBy: 'synthetic-owner',
    document: { ...document, content: '<script>synthetic</script>' } } as any);
  const response = await request('html');
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('&lt;script&gt;synthetic&lt;/script&gt;');
  expect(html).not.toContain('<script>');
});

it('returns an explicit 501 when optional Playwright is absent', async () => {
  const response = await request('pdf');
  expect(response.status).toBe(501);
  expect(await response.json()).toEqual({
    error: 'PDF export requires the optional playwright dependency which is not installed',
  });
});
