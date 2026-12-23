import { describe, expect, it } from "vitest";
import {
  contentOf,
  documentContent,
  encodeContent,
  noteDocument,
  safeNoteLink,
  type NoteContent,
} from "./noteFormatting";
describe("structured note formatting", () => {
  it("round trips plain legacy text, Unicode, hard breaks and supported marks without HTML", () => {
    const value: NoteContent = {
      text: "Lunch 🍎\nWebsite",
      kind: "heading1",
      inline: [
        { text: "Lunch 🍎", bold: true, italic: true, highlight: true },
        { text: "\n" },
        { text: "Website", href: "https://example.com" },
      ],
    };
    expect(documentContent(noteDocument(value), value.kind)).toEqual(value);
    expect(
      documentContent(
        noteDocument({
          text: "<script>alert(1)</script>\nOld note",
          kind: "text",
        }),
        "text",
      ),
    ).toEqual({ text: "<script>alert(1)</script>\nOld note", kind: "text" });
  });
  it("compares database JSON key ordering without inventing conflicts", () => {
    expect(
      encodeContent({
        text: "Text",
        kind: "bullet",
        inline: [{ bold: true, text: "Text" }],
      }),
    ).toBe(
      encodeContent({
        text: "Text",
        kind: "bullet",
        inline: [{ text: "Text", bold: true }],
      }),
    );
    expect(contentOf({ text: "Plain", kind: "text", inline: [] })).toEqual({
      text: "Plain",
      kind: "text",
    });
  });
  it("rejects executable, credential-bearing and malformed links", () => {
    for (const value of [
      "javascript:alert(1)",
      "data:text/html,x",
      "https://a:b@example.com",
      "https://example.com/\\evil",
      "https://example.com/\nx",
      "https://",
      "//example.com",
      "https://example.com:999999",
    ])
      expect(safeNoteLink(value)).toBe(false);
    for (const value of [
      "https://example.com/path?q=one#two",
      "http://localhost:5174/",
      "HTTPS://EXAMPLE.COM",
    ])
      expect(safeNoteLink(value)).toBe(true);
  });
});
