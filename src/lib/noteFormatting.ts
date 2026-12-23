import type { JSONContent } from "@tiptap/react";
import type { NoteBlock } from "./notes";

export type NoteInline = {
  text: string;
  bold?: true;
  italic?: true;
  highlight?: true;
  href?: string;
};
export type NoteContent = {
  text: string;
  kind: NoteBlock["kind"];
  inline?: NoteInline[];
};
export function safeNoteLink(value: string): boolean {
  if (
    !/^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:[/?#][^\s<>"'\\]*)?$/i.test(
      value,
    ) ||
    /[\s<>"'\\]/.test(value) ||
    value.length > 2048
  )
    return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function contentOf(value: NoteContent): NoteContent {
  return {
    text: value.text,
    kind: value.kind,
    ...(value.inline?.length
      ? {
          inline: value.inline.map((run) => ({
            text: run.text,
            ...(run.bold ? { bold: true as const } : {}),
            ...(run.italic ? { italic: true as const } : {}),
            ...(run.highlight ? { highlight: true as const } : {}),
            ...(run.href ? { href: run.href } : {}),
          })),
        }
      : {}),
  };
}
export function encodeContent(value: NoteContent): string {
  return JSON.stringify(contentOf(value));
}
export function decodeContent(value: string): NoteContent {
  return JSON.parse(value) as NoteContent;
}
export function noteDocument(value: NoteContent): JSONContent {
  const runs = value.inline ?? [{ text: value.text }];
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: runs.flatMap((run) => {
          const marks = [
            ...(run.bold ? [{ type: "bold" }] : []),
            ...(run.italic ? [{ type: "italic" }] : []),
            ...(run.highlight ? [{ type: "highlight" }] : []),
            ...(run.href && safeNoteLink(run.href)
              ? [{ type: "link", attrs: { href: run.href } }]
              : []),
          ];
          return run.text
            .split("\n")
            .flatMap((text, i): JSONContent[] => [
              ...(i ? [{ type: "hardBreak" }] : []),
              ...(text ? [{ type: "text", text, marks }] : []),
            ]);
        }),
      },
    ],
  };
}
export function documentContent(
  doc: JSONContent,
  kind: NoteBlock["kind"],
): NoteContent {
  const inline: NoteInline[] = [];
  const append = (run: NoteInline) => {
    const last = inline.at(-1);
    if (
      last &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      last.highlight === run.highlight &&
      last.href === run.href
    )
      last.text += run.text;
    else inline.push(run);
  };
  for (const [index, paragraph] of (doc.content ?? []).entries()) {
    if (index) append({ text: "\n" });
    for (const node of paragraph.content ?? []) {
      if (node.type === "hardBreak") append({ text: "\n" });
      else if (node.text) {
        const run: NoteInline = { text: node.text };
        for (const mark of node.marks ?? []) {
          if (
            mark.type === "bold" ||
            mark.type === "italic" ||
            mark.type === "highlight"
          )
            run[mark.type] = true;
          if (
            mark.type === "link" &&
            safeNoteLink(String(mark.attrs?.href ?? ""))
          )
            run.href = String(mark.attrs!.href);
        }
        append(run);
      }
    }
  }
  return {
    text: inline.map((run) => run.text).join(""),
    kind,
    ...(inline.some(
      (run) => run.bold || run.italic || run.highlight || run.href,
    )
      ? { inline }
      : {}),
  };
}
export function numberedPosition(blocks: NoteBlock[], index: number): number {
  let number = 1;
  while (index > 0 && blocks[--index].kind === "number") number++;
  return number;
}
