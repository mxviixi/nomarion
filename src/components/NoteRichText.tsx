import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import {
  Bold,
  Italic,
  Highlighter,
  List,
  ListOrdered,
  ListChecks,
  Link2,
} from "lucide-react";
import {
  documentContent,
  encodeContent,
  noteDocument,
  safeNoteLink,
  type NoteContent,
} from "../lib/noteFormatting";
import type { NoteBlock } from "../lib/notes";

type Active = {
  editor: Editor;
  kind: NoteBlock["kind"];
  setKind: (kind: NoteBlock["kind"]) => void;
};
const FormattingContext = createContext<{
  activate: (active: Active, fallback?: boolean) => void;
  deactivate: (editor: Editor) => void;
} | null>(null);
export function NoteFormattingProvider({
  children,
  disabled = false,
}: {
  children: ReactNode;
  disabled?: boolean;
}) {
  const [active, setActive] = useState<Active | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState("");
  const toolbar = useRef<HTMLDivElement>(null);
  const editor = active?.editor;
  const unavailable = disabled || !editor || editor.isDestroyed;
  const context = useRef({
    activate: (value: Active, fallback = false) =>
      setActive((old) => (fallback && old ? old : value)),
    deactivate: (value: Editor) =>
      setActive((old) => (old?.editor === value ? null : old)),
  });
  const mark = (type: "bold" | "italic" | "highlight") => {
    if (!unavailable) editor.chain().focus().toggleMark(type).run();
  };
  return (
    <FormattingContext.Provider value={context.current}>
      {!disabled && (
        <div className="note-format-bar" ref={toolbar}>
          <div
            role="toolbar"
            aria-label="Note formatting"
            className="note-format-tools"
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                  event.key,
                ) ||
                event.target instanceof HTMLSelectElement
              )
                return;
              const controls = Array.from(
                toolbar.current!.querySelectorAll<
                  HTMLButtonElement | HTMLSelectElement
                >("button:not(:disabled), select:not(:disabled)"),
              );
              const index = controls.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              controls[
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? controls.length - 1
                    : (index +
                        (event.key === "ArrowLeft" ? -1 : 1) +
                        controls.length) %
                      controls.length
              ]?.focus();
            }}
          >
            <select
              aria-label="Paragraph style"
              disabled={unavailable}
              value={active?.kind.startsWith("heading") ? active.kind : "text"}
              onChange={(event) => {
                active?.setKind(event.target.value as NoteBlock["kind"]);
                editor?.commands.focus();
              }}
            >
              <option value="text">Text</option>
              <option value="heading1">Heading 1</option>
              <option value="heading2">Heading 2</option>
            </select>
            {(
              [
                ["bold", "Bold (⌘/Ctrl+B)", Bold],
                ["italic", "Italic (⌘/Ctrl+I)", Italic],
                ["highlight", "Highlight", Highlighter],
              ] as const
            ).map(([type, label, Icon]) => (
              <button
                key={type}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={editor?.isActive(type) ?? false}
                disabled={unavailable}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => mark(type)}
              >
                <Icon size={17} />
              </button>
            ))}
            {(
              [
                ["bullet", "Bullet list", List],
                ["number", "Numbered list", ListOrdered],
                ["check", "Checklist", ListChecks],
              ] as const
            ).map(([kind, label, Icon]) => (
              <button
                key={kind}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={active?.kind === kind}
                disabled={unavailable}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  active?.setKind(active.kind === kind ? "text" : kind);
                  editor?.commands.focus();
                }}
              >
                <Icon size={17} />
              </button>
            ))}
            <button
              type="button"
              title="Link"
              aria-label="Link"
              aria-pressed={editor?.isActive("link") ?? false}
              disabled={unavailable}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setLink(String(editor?.getAttributes("link").href ?? ""));
                setError("");
              }}
            >
              <Link2 size={17} />
            </button>
          </div>
          {link !== null && (
            <form
              className="note-link-form"
              aria-label="Insert link"
              onSubmit={(event) => {
                event.preventDefault();
                const href = link.trim();
                if (!safeNoteLink(href)) {
                  setError("Enter a full https:// or http:// address.");
                  return;
                }
                if (!unavailable) {
                  const chain = editor.chain().focus().extendMarkRange("link");
                  if (editor.state.selection.empty && !editor.isActive("link"))
                    chain
                      .insertContent({
                        type: "text",
                        text: href,
                        marks: [{ type: "link", attrs: { href } }],
                      })
                      .run();
                  else chain.setLink({ href }).run();
                }
                setLink(null);
              }}
            >
              <label>
                Link address
                <input
                  autoFocus
                  type="url"
                  value={link}
                  placeholder="https://example.com"
                  onChange={(e) => setLink(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setLink(null);
                      editor?.commands.focus();
                    }
                  }}
                />
              </label>
              <button type="submit">Apply</button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  editor
                    ?.chain()
                    .focus()
                    .extendMarkRange("link")
                    .unsetLink()
                    .run();
                  setLink(null);
                }}
              >
                Remove link
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setLink(null);
                  editor?.commands.focus();
                }}
              >
                Cancel
              </button>
              {error && <span role="alert">{error}</span>}
            </form>
          )}
        </div>
      )}
      {children}
    </FormattingContext.Provider>
  );
}

type Props = {
  value: NoteContent;
  onChange: (value: NoteContent) => void;
  onBlur?: () => void;
  onContinue?: () => void;
  label: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  number?: number;
};
export function NoteRichText(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const context = useContext(FormattingContext);
  const [limit, setLimit] = useState(false);
  const activate = (editor: Editor, fallback = false) =>
    context?.activate(
      {
        editor,
        kind: latest.current.value.kind,
        setKind: (kind) => {
          const value = documentContent(editor.getJSON(), kind);
          latest.current.onChange(value);
          context.activate({
            editor,
            kind,
            setKind: (next) => {
              latest.current.onChange(documentContent(editor.getJSON(), next));
            },
          });
        },
      },
      fallback,
    );
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        trailingNode: false,
        link: {
          openOnClick: false,
          protocols: ["http", "https"],
          isAllowedUri: safeNoteLink,
        },
      }),
      Highlight,
    ],
    content: noteDocument(props.value),
    editable: !props.readOnly,
    autofocus: props.autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": props.label,
        "aria-multiline": "true",
        "data-placeholder": "Write something everyone should know…",
      },
      handleKeyDown: (view, event) => {
        if (event.key === "Enter" && !event.isComposing && !view.composing) {
          if (
            !event.shiftKey &&
            ["bullet", "number", "check", "heading1", "heading2"].includes(
              latest.current.value.kind,
            ) &&
            latest.current.onContinue
          )
            latest.current.onContinue();
          else editor?.commands.setHardBreak();
          return true;
        }
        return false;
      },
      // Plain-text paste keeps arbitrary HTML and foreign block structures out of notes.
      handlePaste: (_view, event) => {
        const text = event.clipboardData?.getData("text/plain");
        if (text === undefined) return false;
        editor?.commands.insertContent(
          noteDocument({ text, kind: "text" }).content![0].content ?? [],
        );
        return true;
      },
    },
    onFocus: ({ editor }) => activate(editor),
    onSelectionUpdate: ({ editor }) => activate(editor),
    onTransaction: ({ editor }) => {
      if (editor.isFocused) activate(editor);
    },
    onBlur: ({ event }) => {
      if (!(
        event.relatedTarget instanceof Element &&
        event.relatedTarget.closest(".note-format-bar")
      ))
        latest.current.onBlur?.();
    },
    onUpdate: ({ editor }) => {
      const value = documentContent(
        editor.getJSON(),
        latest.current.value.kind,
      );
      if (value.text.length > 10000 || (value.inline?.length ?? 0) > 2000) {
        setLimit(true);
        editor.commands.setContent(noteDocument(latest.current.value), {
          emitUpdate: false,
        });
        return;
      }
      setLimit(false);
      latest.current.onChange(value);
    },
  });
  const signature = encodeContent(props.value);
  useEffect(() => {
    if (!editor) return;
    if (
      encodeContent(documentContent(editor.getJSON(), props.value.kind)) !==
      encodeContent(props.value)
    )
      editor.commands.setContent(noteDocument(props.value), {
        emitUpdate: false,
      });
    if (editor.isFocused) activate(editor);
  }, [editor, signature]);
  useEffect(() => {
    editor?.setEditable(!props.readOnly, false);
  }, [editor, props.readOnly]);
  useEffect(() => {
    if (editor) activate(editor, true);
    return () => {
      if (editor) context?.deactivate(editor);
    };
  }, [editor]);
  return (
    <div className={`note-rich-wrap note-kind-${props.value.kind}`}>
      {props.number !== undefined && props.value.kind === "number" && (
        <span className="note-number" aria-hidden="true">
          {props.number}.
        </span>
      )}
      <EditorContent editor={editor} />
      {limit && (
        <small role="alert">
          Each paragraph can contain up to 10,000 characters and 2,000
          formatting segments.
        </small>
      )}
    </div>
  );
}

export function NoteFormattedText({ value }: { value: NoteContent }) {
  return (
    <>
      {(value.inline ?? [{ text: value.text }]).map((run, index) => {
        let content: ReactNode = run.text;
        if (run.bold) content = <strong>{content}</strong>;
        if (run.italic) content = <em>{content}</em>;
        if (run.highlight) content = <mark>{content}</mark>;
        if (run.href && safeNoteLink(run.href))
          content = (
            <a href={run.href} target="_blank" rel="noopener noreferrer">
              {content}
            </a>
          );
        return <span key={index}>{content}</span>;
      })}
    </>
  );
}
