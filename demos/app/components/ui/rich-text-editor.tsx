'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useEditor, EditorContent, BubbleMenu, FloatingMenu, Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import CodeBlock from '@tiptap/extension-code-block';
import Highlight from '@tiptap/extension-highlight';
import { cn } from '@/lib/utils';
import { Button } from './button';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Link as LinkIcon,
  Image as ImageIcon,
  List,
  ListOrdered,
  Code,
  Quote,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Undo,
  Redo,
} from 'lucide-react';

export interface CursorData {
  userId: string;
  userName: string;
  position: { line: number; ch: number } | null;
  color: string;
}

export interface RichTextEditorProps {
  content: string;
  onChange: (content: string) => void;
  onCursorChange?: (position: { line: number; ch: number } | null) => void;
  placeholder?: string;
  readOnly?: boolean;
  className?: string;
  minHeight?: string;
  showCollaborativeCursors?: boolean;
  cursorData?: CursorData[];
}

export function RichTextEditor({
  content,
  onChange,
  onCursorChange,
  placeholder = 'Start writing...',
  readOnly = false,
  className = '',
  minHeight = '200px',
  showCollaborativeCursors = false,
  cursorData = [],
}: RichTextEditorProps) {
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const editorRef = useRef<Editor | null>(null);
  const cursorUpdateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Image,
      Link.configure({
        openOnClick: true,
        HTMLAttributes: {
          class: 'text-primary underline',
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
      CodeBlock,
      Highlight,
    ],
    content,
    editable: !readOnly,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
    onSelectionUpdate: ({ editor }) => {
      if (!onCursorChange) return;
      
      // Debounce cursor position updates
      if (cursorUpdateTimeoutRef.current) {
        clearTimeout(cursorUpdateTimeoutRef.current);
      }
      
      cursorUpdateTimeoutRef.current = setTimeout(() => {
        const { from } = editor.state.selection;
        const pos = editor.view.coordsAtPos(from);
        const line = editor.view.state.doc.resolve(from).index(0);
        
        onCursorChange({
          line,
          ch: from,
        });
      }, 100);
    },
  });

  // Store editor reference
  useEffect(() => {
    if (editor) {
      editorRef.current = editor;
    }
  }, [editor]);
  
  // Update content when it changes externally
  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      editor.commands.setContent(content, false);
    }
  }, [content, editor]);
  
  // Render collaborative cursors
  useEffect(() => {
    if (!showCollaborativeCursors || !editor || cursorData.length === 0) return;
    
    // Clear existing decorations
    const decorations = [];
    
    // Add cursor decorations for each user
    cursorData.forEach(({ userId, userName, position, color }) => {
      if (!position) return;
      
      try {
        // Create cursor element
        const cursorElement = document.createElement('div');
        cursorElement.className = 'collaboration-cursor';
        cursorElement.style.backgroundColor = color;
        cursorElement.style.position = 'absolute';
        cursorElement.style.width = '2px';
        cursorElement.style.height = '20px';
        cursorElement.style.zIndex = '100';
        
        // Create label element
        const labelElement = document.createElement('div');
        labelElement.className = 'collaboration-cursor-label';
        labelElement.style.backgroundColor = color;
        labelElement.style.color = 'white';
        labelElement.style.padding = '2px 4px';
        labelElement.style.borderRadius = '3px';
        labelElement.style.fontSize = '10px';
        labelElement.style.position = 'absolute';
        labelElement.style.top = '-18px';
        labelElement.style.left = '0';
        labelElement.style.whiteSpace = 'nowrap';
        labelElement.textContent = userName;
        
        cursorElement.appendChild(labelElement);
        
        // Position cursor at user's position
        const editorView = editor.view;
        const pos = position.ch;
        const coords = editorView.coordsAtPos(pos);
        
        if (coords) {
          const editorElement = editorView.dom.parentElement;
          if (editorElement) {
            const editorRect = editorElement.getBoundingClientRect();
            cursorElement.style.left = `${coords.left - editorRect.left}px`;
            cursorElement.style.top = `${coords.top - editorRect.top}px`;
            editorElement.appendChild(cursorElement);
          }
        }
      } catch (error) {
        console.error('Error rendering collaborative cursor:', error);
      }
    });
    
    return () => {
      // Clean up cursor elements
      const editorElement = editor.view.dom.parentElement;
      if (editorElement) {
        const cursors = editorElement.querySelectorAll('.collaboration-cursor');
        cursors.forEach(cursor => cursor.remove());
      }
    };
  }, [editor, showCollaborativeCursors, cursorData]);
  
  if (!editor) {
    return null;
  }

  const addImage = () => {
    const url = window.prompt('Enter image URL');
    if (url) {
      editor.chain().focus().setImage({ src: url }).run();
    }
  };

  const setLink = () => {
    if (linkUrl) {
      editor.chain().focus().extendMarkRange('link').setLink({ href: linkUrl }).run();
      setLinkUrl('');
      setIsLinkModalOpen(false);
    }
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
  };

  return (
    <div className={cn('border rounded-md', className)}>
      {!readOnly && (
        <div className="border-b p-2 flex flex-wrap gap-1 bg-muted/20">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={cn(editor.isActive('bold') && 'bg-muted')}
            title="Bold"
            type="button"
          >
            <Bold className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={cn(editor.isActive('italic') && 'bg-muted')}
            title="Italic"
            type="button"
          >
            <Italic className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={cn(editor.isActive('underline') && 'bg-muted')}
            title="Underline"
            type="button"
          >
            <UnderlineIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsLinkModalOpen(true)}
            className={cn(editor.isActive('link') && 'bg-muted')}
            title="Link"
            type="button"
          >
            <LinkIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={addImage}
            title="Image"
            type="button"
          >
            <ImageIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={cn(editor.isActive('heading', { level: 1 }) && 'bg-muted')}
            title="Heading 1"
            type="button"
          >
            <Heading1 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={cn(editor.isActive('heading', { level: 2 }) && 'bg-muted')}
            title="Heading 2"
            type="button"
          >
            <Heading2 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            className={cn(editor.isActive('heading', { level: 3 }) && 'bg-muted')}
            title="Heading 3"
            type="button"
          >
            <Heading3 className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={cn(editor.isActive('bulletList') && 'bg-muted')}
            title="Bullet List"
            type="button"
          >
            <List className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={cn(editor.isActive('orderedList') && 'bg-muted')}
            title="Ordered List"
            type="button"
          >
            <ListOrdered className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            className={cn(editor.isActive('codeBlock') && 'bg-muted')}
            title="Code Block"
            type="button"
          >
            <Code className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={cn(editor.isActive('blockquote') && 'bg-muted')}
            title="Quote"
            type="button"
          >
            <Quote className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleHighlight().run()}
            className={cn(editor.isActive('highlight') && 'bg-muted')}
            title="Highlight"
            type="button"
          >
            <Highlighter className="h-4 w-4" />
          </Button>
          <div className="ml-auto flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              title="Undo"
              type="button"
            >
              <Undo className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              title="Redo"
              type="button"
            >
              <Redo className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {isLinkModalOpen && (
        <div className="p-2 border-b flex gap-2">
          <input
            type="text"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="Enter URL"
            className="flex-1 px-2 py-1 border rounded text-sm"
          />
          <Button size="sm" onClick={setLink} type="button">
            Apply
          </Button>
          <Button size="sm" variant="outline" onClick={() => setIsLinkModalOpen(false)} type="button">
            Cancel
          </Button>
          {editor.isActive('link') && (
            <Button size="sm" variant="destructive" onClick={removeLink} type="button">
              Remove
            </Button>
          )}
        </div>
      )}

      <div className="relative">
        <EditorContent
          editor={editor}
          className={cn('p-4 prose prose-sm max-w-none focus:outline-none', readOnly ? 'cursor-default' : 'cursor-text')}
          style={{ minHeight }}
        />
      </div>

      {editor && (
        <BubbleMenu
          editor={editor}
          tippyOptions={{ duration: 150 }}
          className="bg-background shadow-md border rounded-md flex p-1 gap-1"
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={cn(editor.isActive('bold') && 'bg-muted')}
            type="button"
          >
            <Bold className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={cn(editor.isActive('italic') && 'bg-muted')}
            type="button"
          >
            <Italic className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={cn(editor.isActive('underline') && 'bg-muted')}
            type="button"
          >
            <UnderlineIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsLinkModalOpen(true)}
            className={cn(editor.isActive('link') && 'bg-muted')}
            type="button"
          >
            <LinkIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => editor.chain().focus().toggleHighlight().run()}
            className={cn(editor.isActive('highlight') && 'bg-muted')}
            type="button"
          >
            <Highlighter className="h-4 w-4" />
          </Button>
        </BubbleMenu>
      )}
    </div>
  );
}

export default RichTextEditor;
