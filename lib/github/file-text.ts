// These control characters are not safe to round-trip through the file editor.
const binaryControls = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/u

function hasUniformCRLF(text: string) {
  return text.includes("\r\n") && !/[\r\n]/.test(text.replace(/\r\n/g, ""))
}

export function decodeEditableFile(file: {
  content?: string
  encoding?: string
  size?: number
}): string | null {
  if (file.encoding !== "base64" || typeof file.content !== "string") {
    return null
  }
  const base64 = file.content.replace(/\r?\n/g, "")
  const bytes = Buffer.from(base64, "base64")
  if (bytes.length !== file.size || bytes.toString("base64") !== base64) {
    return null
  }
  const text = bytes.toString("utf8")
  // The editor cannot preserve mixed or bare-CR line endings.
  return !binaryControls.test(text) &&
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
