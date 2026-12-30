import "./rich-editor.css";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  EditorContent,
  useEditor,
  type Editor,
  type JSONContent,
} from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

import { cn } from "@/lib/utils";
import {
  DeliveryCueHighlight,
  DETAILS_KIT,
  ListErgonomics,
} from "./extensions";

const EMPTY_BULLET_DOC: JSONContent = {
  type: "doc",
  content: [
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph" }],
        },
      ],
    },
  ],
};

function cleanMarkdown(editor: Editor): string {
  const plain = editor
    .getText()
    .replace(/\u00a0/g, " ")
    .trim();
  if (!plain) {
    return "";
  }
  return editor
    .getMarkdown()
    .replace(/\u00a0/g, " ")
    .trim();
}

function normalized(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

type FloatingToolbarState = {
  left: number;
  top: number;
  bold: boolean;
  italic: boolean;
  code: boolean;
  bullet: boolean;
  ordered: boolean;
};

function SelectionToolbar({
  editor,
  containerRef,
  allowLists,
}: {
  editor: Editor | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  allowLists: boolean;
}) {
  const [bar, setBar] = useState<FloatingToolbarState | null>(null);

  useEffect(() => {
    if (!editor) {
      return;
    }
    const refresh = () => {
      const container = containerRef.current;
      if (!container || !editor.isFocused) {
        setBar(null);
        return;
      }
      const { from, to, empty } = editor.state.selection;
      if (empty) {
        setBar(null);
        return;
      }
      try {
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(to);
        const box = container.getBoundingClientRect();
        const midX = (start.left + end.right) / 2 - box.left;
        const clampedX = Math.max(84, Math.min(box.width - 84, midX));
        const top = Math.min(start.top, end.top) - box.top - 36;
        setBar({
          left: clampedX,
          top,
          bold: editor.isActive("bold"),
          italic: editor.isActive("italic"),
          code: editor.isActive("code"),
          bullet: editor.isActive("bulletList"),
          ordered: editor.isActive("orderedList"),
        });
      } catch {
        setBar(null);
      }
    };

    const hide = () => setBar(null);
    editor.on("selectionUpdate", refresh);
    editor.on("transaction", refresh);
    editor.on("blur", hide);
    return () => {
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", refresh);
      editor.off("blur", hide);
    };
  }, [editor, containerRef]);

  if (!editor || !bar) {
    return null;
  }

  return (
    <div
      role="toolbar"
      aria-label="Text formatting"
      style={{ left: bar.left, top: bar.top }}
      onMouseDown={(event) => event.preventDefault()}
      className="absolute z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-line bg-raised p-0.5 shadow-popover"
    >
      <FormatButton
        label="Bold"
        active={bar.bold}
        onClick={() => editor.chain().focus().toggleBold().run()}
        className="font-semibold"
      >
        B
      </FormatButton>
      <FormatButton
        label="Italic"
        active={bar.italic}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className="italic"
      >
        I
      </FormatButton>
      <FormatButton
        label="Code"
        active={bar.code}
        onClick={() => editor.chain().focus().toggleCode().run()}
        className="font-mono text-caption"
      >
        {"</>"}
      </FormatButton>
      {allowLists && (
        <>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
          <FormatButton
            label="Bullet list"
            active={bar.bullet}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            •
          </FormatButton>
          <FormatButton
            label="Numbered list"
            active={bar.ordered}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className="font-mono text-caption"
          >
            1.
          </FormatButton>
        </>
      )}
    </div>
  );
}

function FormatButton({
  label,
  active,
  onClick,
  className,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "grid h-6 min-w-6 place-items-center rounded-sm px-1.5 text-label transition-colors",
        active
          ? "bg-accent-soft text-accent-ink"
          : "text-ink-muted hover:bg-hover hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Tiptap Markdown editor tuned for ordered bullet points inside a plan section. */
export function BulletListEditor({
  value,
  placeholder = "Add section details...",
  autoFocus = false,
  onChange,
  className,
}: {
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  onChange: (markdown: string) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(normalized(value));
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const extensions = useMemo(
    () => [
      DETAILS_KIT,
      Markdown.configure({
        indentation: { style: "space", size: 2 },
      }),
      Placeholder.configure({
        placeholder,
        showOnlyWhenEditable: true,
        showOnlyCurrent: true,
        includeChildren: true,
      }),
      ListErgonomics,
    ],
    [placeholder],
  );

  const initialHasText = normalized(value).length > 0;

  const editor = useEditor({
    extensions,
    content: initialHasText ? value : EMPTY_BULLET_DOC,
    contentType: initialHasText ? "markdown" : "json",
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        "aria-label": "Section details",
        spellcheck: "true",
      },
    },
    onUpdate({ editor: current }) {
      const next = cleanMarkdown(current);
      if (normalized(next) !== lastEmitted.current) {
        lastEmitted.current = normalized(next);
        onChangeRef.current(next);
      }
    },
  });

  useEffect(() => {
    if (!editor) {
      return;
    }
    const incoming = normalized(value);
    if (incoming === lastEmitted.current) {
      return;
    }
    lastEmitted.current = incoming;
    if (incoming) {
      editor.commands.setContent(value, {
        contentType: "markdown",
        emitUpdate: false,
      });
    } else {
      editor.commands.setContent(EMPTY_BULLET_DOC, {
        contentType: "json",
        emitUpdate: false,
      });
    }
  }, [editor, value]);

  return (
    <div
      ref={containerRef}
      className={cn("plan-editor plan-editor--bullets", className)}
    >
      <SelectionToolbar
        editor={editor}
        containerRef={containerRef}
        allowLists
      />
      <EditorContent editor={editor} />
    </div>
  );
}

/** Tiptap Markdown editor tuned for voice narration and transcripts, with inline `[cue]` highlights. */
export function NarrationEditor({
  value,
  placeholder = "Write spoken narration or paste transcript...",
  autoFocus = false,
  onChange,
  onBlurEmpty,
  className,
}: {
  value: string;
  placeholder?: string;
  autoFocus?: boolean;
  onChange: (markdown: string) => void;
  onBlurEmpty?: () => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(normalized(value));
  const onChangeRef = useRef(onChange);
  const onBlurEmptyRef = useRef(onBlurEmpty);
  useEffect(() => {
    onChangeRef.current = onChange;
    onBlurEmptyRef.current = onBlurEmpty;
  }, [onChange, onBlurEmpty]);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        horizontalRule: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        link: false,
      }),
      Markdown.configure({
        indentation: { style: "space", size: 2 },
      }),
      Placeholder.configure({
        placeholder,
        showOnlyWhenEditable: true,
        showOnlyCurrent: true,
      }),
      DeliveryCueHighlight,
    ],
    [placeholder],
  );

  const editor = useEditor({
    extensions,
    content: value,
    contentType: "markdown",
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        "aria-label": "Narration transcript",
        spellcheck: "true",
      },
    },
    onUpdate({ editor: current }) {
      const next = cleanMarkdown(current);
      if (normalized(next) !== lastEmitted.current) {
        lastEmitted.current = normalized(next);
        onChangeRef.current(next);
      }
    },
    onBlur({ editor: current }) {
      if (!cleanMarkdown(current)) {
        onBlurEmptyRef.current?.();
      }
    },
  });

  useEffect(() => {
    if (!editor) {
      return;
    }
    const incoming = normalized(value);
    if (incoming === lastEmitted.current) {
      return;
    }
    lastEmitted.current = incoming;
    editor.commands.setContent(value, {
      contentType: "markdown",
      emitUpdate: false,
    });
  }, [editor, value]);

  return (
    <div
      ref={containerRef}
      className={cn(
        "plan-editor plan-editor--narration rounded-md border border-line/70 bg-field/65 px-4 py-3 transition-colors focus-within:border-line-control focus-within:bg-field hover:border-line",
        className,
      )}
    >
      <SelectionToolbar
        editor={editor}
        containerRef={containerRef}
        allowLists={false}
      />
      <EditorContent editor={editor} />
    </div>
  );
}
