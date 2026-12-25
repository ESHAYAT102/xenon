import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"
import {
  decodeEditableFile,
  decodeViewableFile,
  encodeFileEdit,
} from "../lib/github/file-text"

function contents(bytes: Buffer) {
  return {
    content: bytes.toString("base64"),
    encoding: "base64",
    sha: createHash("sha1")
      .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
      .digest("hex"),
    size: bytes.length,
  }
}

test("only complete, losslessly editable content is decoded", () => {
  assert.equal(decodeEditableFile(contents(Buffer.from([0x61, 0xff, 0x62]))), null)
  assert.equal(decodeEditableFile(contents(Buffer.from([0x61, 0x00, 0x62]))), null)
  assert.equal(decodeEditableFile({ ...contents(Buffer.from("abc")), size: 4 }), null)
  assert.equal(decodeEditableFile({ content: "!!!!", encoding: "base64", size: 0 }), null)
  assert.equal(decodeEditableFile({ content: "", encoding: "none", size: 100 }), null)
  assert.equal(decodeEditableFile(contents(Buffer.alloc(0))), "")

  const original = "\uFEFFlíne 1\r\nlíne 2\r\n"
  assert.equal(decodeEditableFile(contents(Buffer.from(original))), original)
  assert.equal(decodeEditableFile(contents(Buffer.from("line 1\r\nline 2\n"))), null)
  assert.equal(
    encodeFileEdit(original, "\uFEFFlíne 1\nchanged\n"),
    Buffer.from("\uFEFFlíne 1\r\nchanged\r\n").toString("base64")
  )
  assert.equal(encodeFileEdit("text", "\uD800"), null)
})

test("symlinks and LFS pointers are not editable", () => {
  const file = contents(Buffer.from("target text\n"))
  assert.equal(decodeEditableFile(file), "target text\n")
  assert.equal(decodeEditableFile({ ...file, sha: "5509e1136ea0d51de46f81e1d13ad24f9a4a0a1c" }), null)
  const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 1\n"
  assert.equal(decodeEditableFile(contents(Buffer.from(pointer))), null)
})

test("text that cannot be edited safely is still viewable", () => {
  assert.equal(decodeViewableFile(contents(Buffer.from("a\r\nb\n"))), "a\r\nb\n")
  assert.equal(decodeViewableFile(contents(Buffer.from([0x61, 0xff]))), "a\uFFFD")
  assert.equal(decodeViewableFile(contents(Buffer.from([0x61, 0x00]))), null)
  assert.equal(decodeViewableFile({ content: "", encoding: "none", size: 100 }), null)
})
