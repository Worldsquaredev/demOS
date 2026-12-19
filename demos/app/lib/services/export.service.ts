import { SubmissionExportOptions } from '@/types/submission';
import { promises as fs } from 'fs';
import path from 'path';
import { compile } from 'handlebars';
import { JSDOM } from 'jsdom';
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';

export class PdfExportUnavailableError extends Error {
  constructor() {
    super('PDF export requires the optional playwright dependency which is not installed');
    this.name = 'PdfExportUnavailableError';
  }
}

// Helper to convert HTML to PDF using Playwright.
// Loaded lazily at runtime — playwright is an optional, server-only dependency
// and must not be bundled by webpack.
async function htmlToPdf(html: string, options: { format?: 'A4' | 'Letter' } = {}) {
  const { chromium } = await import(/* webpackIgnore: true */ 'playwright').catch((error) => {
    if (error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_MODULE_NOT_FOUND') {
      throw new PdfExportUnavailableError();
    }
    throw error;
  });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.setContent(html, { waitUntil: 'networkidle' });
    return page.pdf({
      format: options.format || 'A4',
      printBackground: true,
      margin: { top: '1cm', right: '1cm', bottom: '1cm', left: '1cm' },
    });
  } finally {
    await browser.close();
  }
}

function markdownFor(node: Node, listIndex?: number): string {
  if (node.nodeType === 3) return node.textContent?.replace(/\s+/g, ' ') ?? '';
  if (node.nodeType !== 1) return '';

  const element = node as HTMLElement;
  const children = () => Array.from(element.childNodes).map((child) => markdownFor(child)).join('');
  const block = (value: string) => `${value.trim()}\n\n`;
  const tag = element.tagName.toLowerCase();

  switch (tag) {
    case 'script':
    case 'style':
      return '';
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return block(`${'#'.repeat(Number(tag[1]))} ${children()}`);
    case 'p':
      return block(children());
    case 'strong':
    case 'b':
      return `**${children().trim()}**`;
    case 'em':
    case 'i':
      return `*${children().trim()}*`;
    case 'a': {
      const text = children().trim();
      const href = element.getAttribute('href');
      return href ? `[${text || href}](${href})` : text;
    }
    case 'br':
      return '  \n';
    case 'code':
      return `\`${children().trim()}\``;
    case 'pre':
      return `\n\`\`\`\n${element.textContent?.trim() ?? ''}\n\`\`\`\n\n`;
    case 'blockquote':
      return block(
        children()
          .trim()
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n')
      );
    case 'ul':
      return `${Array.from(element.children)
        .map((item) => `- ${markdownFor(item).trim()}`)
        .join('\n')}\n\n`;
    case 'ol':
      return `${Array.from(element.children)
        .map((item, index) => `${index + 1}. ${markdownFor(item, index).trim()}`)
        .join('\n')}\n\n`;
    case 'li':
      return children();
    default:
      return children();
  }
}

export function htmlToMarkdown(html: string): string {
  const body = new JSDOM(html).window.document.body;
  return Array.from(body.childNodes)
    .map((node) =>
      node.nodeType === 3 && !node.textContent?.trim() ? '' : markdownFor(node)
    )
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .concat('\n');
}

// Helper to convert HTML to DOCX
export async function htmlToDocx(html: string) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  
  const children: any[] = [];
  
  // Convert HTML elements to docx elements
  document.body.childNodes.forEach((node) => {
    if (node.nodeType === 3) { // Text node
      if (node.textContent?.trim()) {
        children.push(new Paragraph({
          children: [new TextRun(node.textContent.trim())],
        }));
      }
    } else if (node.nodeType === 1) { // Element node
      const element = node as HTMLElement;
      
      switch (element.tagName.toLowerCase()) {
        case 'h1':
          children.push(new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun(element.textContent || '')],
          }));
          break;
        case 'h2':
          children.push(new Paragraph({
            heading: HeadingLevel.HEADING_2,
            children: [new TextRun(element.textContent || '')],
          }));
          break;
        case 'p':
          children.push(new Paragraph({
            children: [new TextRun(element.textContent || '')],
          }));
          break;
        // Add more element types as needed
      }
    }
  });
  
  // Create document
  const doc = new Document({
    sections: [{
      properties: {},
      children,
    }],
  });
  
  // Generate buffer
  return Packer.toBuffer(doc);
}

// Export document to various formats
export async function exportDocument(
  document: any,
  options: SubmissionExportOptions
): Promise<Buffer> {
  try {
    // Get the appropriate template based on document type
    const templatePath = path.join(process.cwd(), 'templates', `${document.type}.hbs`);
    let templateContent: string;
    
    try {
      templateContent = await fs.readFile(templatePath, 'utf-8');
    } catch (error) {
      // Fallback to default template if specific template not found
      templateContent = await fs.readFile(
        path.join(process.cwd(), 'templates', 'default.hbs'),
        'utf-8'
      );
    }
    
    // Compile template with Handlebars
    const template = compile(templateContent);
    const html = template({
      ...document,
      exportDate: new Date().toISOString(),
      watermark: options.watermark,
    });
    
    // Convert to requested format
    switch (options.format) {
      case 'pdf':
        return await htmlToPdf(html, { format: 'A4' });
        
      case 'docx':
        return htmlToDocx(html);
        
      case 'markdown':
        return Buffer.from(htmlToMarkdown(html), 'utf-8');
        
      case 'html':
      default:
        return Buffer.from(html, 'utf-8');
    }
  } catch (error) {
    if (error instanceof PdfExportUnavailableError) throw error;
    console.error('Export failed:', error);
    throw new Error('Failed to export document');
  }
}

// Helper to add watermark to PDF
async function addWatermarkToPdf(
  pdfBuffer: Buffer,
  watermark: { text: string; opacity?: number; fontSize?: number; color?: string }
): Promise<Buffer> {
  // This is a simplified example - in a real app, you'd use a PDF library like pdf-lib
  // or a service to add watermarks
  console.warn('Watermark functionality not implemented');
  return pdfBuffer;
}

// Helper to generate export filename
export function getExportFilename(
  document: { title?: string; id: string },
  format: string,
  options: { includeDate?: boolean } = {}
): string {
  const title = (document.title || 'document').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  
  const date = options.includeDate ? `-${new Date().toISOString().split('T')[0]}` : '';
  
  return `${title}${date}.${format}`;
}
