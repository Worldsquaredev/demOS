export function richTextToPlain(content: string, multiline = false): string {
  if (!/<\/?[a-z][^<>]*>/i.test(content)) return content;
  const parts: string[] = [];
  let cursor = 0, ignored: string | null = null;
  while (cursor < content.length) {
    const start = content.indexOf('<', cursor);
    if (start < 0) { if (!ignored) parts.push(content.slice(cursor)); break; }
    if (!ignored) parts.push(content.slice(cursor, start));
    if (content.startsWith('<!--', start)) {
      const end = content.indexOf('-->', start + 4); cursor = end < 0 ? content.length : end + 3; continue;
    }
    const end = content.indexOf('>', start + 1);
    if (end < 0) { if (!ignored) parts.push(content.slice(start)); break; }
    const tag = /^<(\/?)([a-z][a-z0-9-]*)\b[^<>]*>$/i.exec(content.slice(start, end + 1));
    cursor = end + 1;
    if (!tag) continue;
    const closing = !!tag[1], name = tag[2].toLowerCase();
    if (ignored) { if (closing && name === ignored) ignored = null; continue; }
    if (!closing && (name === 'script' || name === 'style')) { ignored = name; continue; }
    if (multiline && !closing && name === 'li') parts.push('\n- ');
    if (name === 'br' || (closing && /^(p|div|li|h[1-6]|blockquote)$/.test(name))) parts.push(multiline ? '\n' : ' ');
  }
  const text = parts.join('').replace(/&(#x[0-9a-f]+|#[0-9]+|nbsp|lt|gt|quot|apos|amp);/gi, (match, entity: string) => {
    const names: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    if (!entity.startsWith('#')) return names[entity.toLowerCase()] ?? match;
    const point = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : '\ufffd';
  });
  return (multiline ? text.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n') : text.replace(/\s+/g, ' ')).trim();
}
