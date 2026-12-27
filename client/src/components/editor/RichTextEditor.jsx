import React, { useEffect, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Link2,
  Unlink,
  Heading2,
  Undo2,
  Redo2,
  RemoveFormatting,
  Minus,
  Sparkles,
} from 'lucide-react';
import { cn } from '../../lib/format';
import { Button, Input, Modal } from '../ui';

const VARIABLES = [
  { key: 'name', token: '{{name}}', label: 'Name' },
  { key: 'email', token: '{{email}}', label: 'Email' },
  { key: 'company', token: '{{company}}', label: 'Company' },
];

function ToolbarButton({ active, onClick, title, disabled, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-200/70 hover:text-navy-900 disabled:pointer-events-none disabled:opacity-40',
        active && 'bg-brand-100 text-brand-700 hover:bg-brand-100 hover:text-brand-800',
      )}
    >
      {children}
    </button>
  );
}

export function RichTextEditor({ value, onChange, extraVariables = [] }) {
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
        },
      }),
      Placeholder.configure({
        placeholder:
          'Write your message here... Use {{name}}, {{company}}, or {{email}} to personalize each email.',
      }),
    ],
    content: value || '',
    onUpdate: ({ editor: e }) => {
      onChange?.(e.getHTML());
    },
  });

  // Keep external updates (like loading a draft campaign) in sync
  useEffect(() => {
    if (editor && value !== undefined && value !== editor.getHTML()) {
      editor.commands.setContent(value || '', false);
    }
  }, [value, editor]);

  if (!editor) return null;

  const insertToken = (token) => {
    editor.chain().focus().insertContent(token).run();
  };

  const openLinkModal = () => {
    const previousUrl = editor.getAttributes('link').href || 'https://';
    setLinkUrl(previousUrl);
    setLinkModalOpen(true);
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const safe = /^https?:\/\/|^mailto:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange('link').setLink({ href: safe }).run();
    }
    setLinkModalOpen(false);
    setLinkUrl('');
  };

  const allVars = [
    ...VARIABLES,
    ...extraVariables
      .filter((v) => !['name', 'email', 'company'].includes(v.toLowerCase()))
      .slice(0, 6)
      .map((v) => ({ key: v, token: `{{${v}}}`, label: v })),
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/15">
      {/* Formatting Toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-100 bg-slate-50/80 px-2.5 py-2">
        <ToolbarButton
          active={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="Bold"
        >
          <Bold className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title="Italic"
        >
          <Italic className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('underline')}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          title="Underline"
        >
          <UnderlineIcon className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('strike')}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          title="Strikethrough"
        >
          <Strikethrough className="h-4 w-4" />
        </ToolbarButton>

        <span className="mx-1 h-5 w-px bg-slate-200" />

        <ToolbarButton
          active={editor.isActive('heading', { level: 2 })}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title="Heading"
        >
          <Heading2 className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="Bullet list"
        >
          <List className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('orderedList')}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          title="Numbered list"
        >
          <ListOrdered className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          active={editor.isActive('blockquote')}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          title="Quote"
        >
          <Quote className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          title="Divider"
        >
          <Minus className="h-4 w-4" />
        </ToolbarButton>

        <span className="mx-1 h-5 w-px bg-slate-200" />

        <ToolbarButton active={editor.isActive('link')} onClick={openLinkModal} title="Add link">
          <Link2 className="h-4 w-4" />
        </ToolbarButton>
        {editor.isActive('link') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().unsetLink().run()}
            title="Remove link"
          >
            <Unlink className="h-4 w-4" />
          </ToolbarButton>
        )}

        <span className="mx-1 h-5 w-px bg-slate-200" />

        <ToolbarButton
          onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
          title="Clear formatting"
        >
          <RemoveFormatting className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          title="Undo"
        >
          <Undo2 className="h-4 w-4" />
        </ToolbarButton>
        <ToolbarButton
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          title="Redo"
        >
          <Redo2 className="h-4 w-4" />
        </ToolbarButton>
      </div>

      {/* Personalization Variable Pills */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-white px-3 py-2">
        <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-medium text-slate-500">
          <Sparkles className="h-3.5 w-3.5 text-brand-500" />
          Insert variable:
        </span>
        {allVars.map((v) => (
          <button
            key={v.key}
            type="button"
            onClick={() => insertToken(v.token)}
            className="rounded-lg border border-brand-200/80 bg-brand-50 px-2 py-0.5 font-mono text-[11px] font-medium text-brand-700 transition hover:bg-brand-100"
          >
            {v.token}
          </button>
        ))}
      </div>

      {/* Editable Surface */}
      <div className="tiptap-editor">
        <EditorContent editor={editor} />
      </div>

      <Modal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title="Insert hyperlink"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLinkModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={applyLink}>Apply Link</Button>
          </>
        }
      >
        <Input
          label="Destination URL"
          value={linkUrl}
          onChange={(e) => setLinkUrl(e.target.value)}
          placeholder="https://example.com"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyLink();
            }
          }}
        />
      </Modal>
    </div>
  );
}
