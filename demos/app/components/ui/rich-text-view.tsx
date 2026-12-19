'use client';

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import CodeBlock from '@tiptap/extension-code-block';
import Highlight from '@tiptap/extension-highlight';
import { cn } from '@/lib/utils';

const looksLikeHtml = (s: string) => /<\/?[a-z][^<>]*>/i.test(s);

/** Plain text of stored editor HTML, for one-line previews. */
export { richTextToPlain } from '../../../lib/core/rich-text';

/**
 * Read-only display of RichTextEditor output. Content is parsed through the
 * editor's own schema, so only the nodes and marks the editor can produce
 * survive — scripts, handlers and unknown tags are dropped, never rendered.
 * Plain-text content (older records) keeps its line breaks.
 */
export function RichTextView({ content, className }: { content: string; className?: string }) {
  const html = looksLikeHtml(content);
  const editor = useEditor({
    extensions: [StarterKit, Underline, Image, Link.configure({ HTMLAttributes: { class: 'text-primary underline', rel: 'noopener noreferrer nofollow' } }), CodeBlock, Highlight],
    content: html ? content : '',
    editable: false,
    immediatelyRender: false,
  }, [content]);
  if (!html) return <p className={cn('whitespace-pre-wrap', className)}>{content}</p>;
  return <EditorContent editor={editor} className={cn('max-w-none [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_h1]:text-xl [&_h2]:text-lg [&_h1]:font-bold [&_h2]:font-bold [&_blockquote]:border-l-2 [&_blockquote]:pl-3', className)} />;
}
