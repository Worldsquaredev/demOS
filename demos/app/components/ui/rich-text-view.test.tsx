import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RichTextView, richTextToPlain } from './rich-text-view';

describe('RichTextView', () => {
  it('renders stored editor HTML as formatted text, not literal tags', async () => {
    const { container } = render(<RichTextView content="<p>Hello <strong>world</strong></p>" />);
    await waitFor(() => expect(container.querySelector('strong')).toHaveTextContent('world'));
    expect(container.textContent).not.toContain('<p>');
  });

  it('drops scripts and event handlers', async () => {
    const { container } = render(
      <RichTextView content={'<p>safe</p><script>window.pwned=1</script><img src="x.png" onerror="window.pwned=1">'} />
    );
    await waitFor(() => expect(container).toHaveTextContent('safe'));
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
  });

  it('keeps plain-text content and its line breaks', () => {
    render(<RichTextView content={'line one\nline two'} />);
    expect(screen.getByText(/line one/)).toHaveClass('whitespace-pre-wrap');
  });

  it('flattens HTML for previews', () => {
    expect(richTextToPlain('<p>A &amp; B</p><p>next</p>')).toBe('A & B next');
    expect(richTextToPlain('plain')).toBe('plain');
  });
});
