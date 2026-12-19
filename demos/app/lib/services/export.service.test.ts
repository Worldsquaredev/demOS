import { htmlToDocx, htmlToMarkdown, getExportFilename } from './export.service';

describe('document export helpers', () => {
  it('converts common HTML structure to readable Markdown', () => {
    const markdown = htmlToMarkdown(`
      <style>p { color: red }</style>
      <h1>Shared plan</h1>
      <p>A <strong>clear</strong> proposal with <a href="https://example.test">evidence</a>.</p>
      <ul><li>First step</li><li>Second <em>step</em></li></ul>
      <script>alert('no')</script>
    `);

    expect(markdown).toBe(
      '# Shared plan\n\nA **clear** proposal with [evidence](https://example.test).\n\n- First step\n- Second *step*\n'
    );
    expect(markdown).not.toContain('alert');
    expect(markdown).not.toContain('<');
  });

  it('creates a non-empty DOCX package from headings and paragraphs', async () => {
    const buffer = await htmlToDocx('<h1>Shared plan</h1><p>Decision record</p>');
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.byteLength).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
  });

  it('creates a safe dated export filename', () => {
    expect(
      getExportFilename(
        { id: '1', title: 'A Shared Plan!' },
        'docx',
        { includeDate: true }
      )
    ).toMatch(/^a-shared-plan-\d{4}-\d{2}-\d{2}\.docx$/);
  });
});
