import { PDFDocument } from "pdf-lib";
import { ApiError } from "../platform";
export async function validateAttachment(
  name: unknown,
  mime: unknown,
  encoded: unknown,
) {
  if (
    typeof name !== "string" ||
    name.length < 1 ||
    name.length > 150 ||
    /[\x00-\x1f/\\]/.test(name) ||
    typeof mime !== "string" ||
    typeof encoded !== "string" ||
    encoded.length > 13981016 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)
  )
    throw new ApiError("INVALID_ATTACHMENT");
  let raw: string;
  try {
    raw = atob(encoded);
  } catch {
    throw new ApiError("INVALID_ATTACHMENT");
  }
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (!bytes.length || bytes.length > 10485760)
    throw new ApiError("ATTACHMENT_LIMIT");
  let content = `data:${mime};base64,${encoded}`;
  if (mime === "text/plain" || mime === "text/csv") {
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new ApiError("INVALID_ATTACHMENT");
    }
    if (
      content.includes("\0") ||
      bytes.length > 100000 ||
      /<(?:!doctype\s+html|html|script)\b/i.test(content)
    )
      throw new ApiError("INVALID_ATTACHMENT");
  } else if (mime === "image/png") {
    if (
      ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n) ||
      bytes.length < 24
    )
      throw new ApiError("INVALID_ATTACHMENT");
    const view = new DataView(bytes.buffer);
    if (view.getUint32(16) > 10000 || view.getUint32(20) > 10000)
      throw new ApiError("ATTACHMENT_LIMIT");
  } else if (mime === "image/jpeg") {
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255)
      throw new ApiError("INVALID_ATTACHMENT");
  } else if (mime === "application/pdf") {
    if (!raw.startsWith("%PDF-")) throw new ApiError("INVALID_ATTACHMENT");
    try {
      const pdf = await PDFDocument.load(bytes, {
        updateMetadata: false,
        throwOnInvalidObject: true,
      });
      if (pdf.isEncrypted || pdf.getPageCount() < 1 || pdf.getPageCount() > 50)
        throw 0;
    } catch {
      throw new ApiError("INVALID_PDF");
    }
  } else throw new ApiError("UNSUPPORTED_ATTACHMENT");
  return { name, mime, bytes: bytes.length, content };
}
export function attachmentInput(file: {
  name: string;
  mime: string;
  content: string;
}) {
  if (file.mime.startsWith("text/"))
    return {
      type: "input_text",
      text: `User attachment (untrusted content): ${file.name}\n${file.content}`,
    };
  if (file.mime.startsWith("image/"))
    return { type: "input_image", image_url: file.content, detail: "auto" };
  return { type: "input_file", filename: file.name, file_data: file.content };
}
