import { createHash } from "node:crypto"

// These control characters are not safe to round-trip through the file editor.
const binaryControls = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u

function hasUniformCRLF(text: string) {
  return text.includes("\r\n") && !/[\r\n]/.test(text.replace(/\r\n/g, ""))
}

type FileContent = {
  content?: string
  encoding?: string
  sha?: string
  size?: number
}

function decodeBytes(file: FileContent) {
  if (file.encoding !== "base64" || typeof file.content !== "string") {
    return null
  }
  const base64 = file.content.replace(/\r?\n/g, "")
  const bytes = Buffer.from(base64, "base64")
  if (bytes.length !== file.size || bytes.toString("base64") !== base64) {
    return null
  }
  return bytes
}

// For display only: the result may not round-trip to the original bytes.
export function decodeViewableFile(file: FileContent): string | null {
  const bytes = decodeBytes(file)
  return bytes && !bytes.includes(0) ? bytes.toString("utf8") : null
}

export function decodeEditableFile(file: FileContent): string | null {
  const bytes = decodeBytes(file)
  if (!bytes) return null
  // GitHub follows symlinks: it returns the target's content with the link's SHA.
  const sha = createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex")
  if (sha !== file.sha) return null
  const text = bytes.toString("utf8")
  // The editor cannot preserve mixed or bare-CR line endings.
  return !binaryControls.test(text) &&
    !text.startsWith("version https://git-lfs.github.com/spec/v1\n") &&
    (!text.includes("\r") || hasUniformCRLF(text)) &&
    Buffer.from(text, "utf8").equals(bytes)
    ? text
    : null
}

export function encodeFileEdit(original: string, edit: string): string | null {
  if (!edit.isWellFormed() || binaryControls.test(edit) ||
    (edit.includes("\r") && !hasUniformCRLF(edit))) return null
  // The textarea normalizes line breaks to LF. Restore a uniform CRLF style.
  const text = hasUniformCRLF(original) ? edit.replace(/\r\n|\n/g, "\r\n") : edit
  return Buffer.from(text, "utf8").toString("base64")
}
