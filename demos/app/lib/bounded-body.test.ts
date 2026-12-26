/** @jest-environment node */
import { readBoundedText } from './bounded-body';

const streamed = (chunks: Uint8Array[], onCancel: () => void = () => {}) => {
  let i = 0;
  return new Request('http://node.test', {
    method: 'POST',
    body: new ReadableStream({
      pull(c) { if (i < chunks.length) c.enqueue(chunks[i++]); else c.close(); },
      cancel: onCancel,
    }, { highWaterMark: 0 }),
    duplex: 'half',
  } as RequestInit);
};

describe('readBoundedText', () => {
  it('returns a body up to the byte limit', async () => {
    const req = new Request('http://node.test', { method: 'POST', body: 'abcd' });
    expect(await readBoundedText(req, 4)).toBe('abcd');
  });

  it('counts bytes, not characters', async () => {
    const req = new Request('http://node.test', { method: 'POST', body: 'éé' });
    expect(await readBoundedText(req, 3)).toBeNull();
  });

  it('keeps characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('é');
    expect(await readBoundedText(streamed([bytes.slice(0, 1), bytes.slice(1)]), 8)).toBe('é');
  });

  it('stops reading an undeclared oversized stream', async () => {
    const cancel = jest.fn();
    const chunks = Array.from({ length: 100 }, () => new Uint8Array(10));
    expect(await readBoundedText(streamed(chunks, cancel), 25)).toBeNull();
    expect(cancel).toHaveBeenCalled();
  });
});
