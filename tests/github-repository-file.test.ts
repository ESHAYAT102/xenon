import { createHash } from "node:crypto"

import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  deleteGitHubRepositoryFile,
  getGitHubRepositoryContents,
  getGitHubRepositoryPageData,
  updateGitHubRepositoryFile,
} from "@/lib/github"

const user = {
  accessToken: "token",
  email: null,
  image: null,
  login: "alice",
  name: null,
}
const fetchMock = vi.fn()

function file(text: string, path = "notes.txt") {
  const bytes = Buffer.from(text)
  return {
    content: bytes.toString("base64"),
    download_url: null,
    encoding: "base64",
    html_url: null,
    name: path.split("/").pop()!,
    path,
    sha: createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex"),
    size: bytes.length,
    type: "file",
  }
}

function save(input: { content: string; path?: string; sha: string }) {
  return updateGitHubRepositoryFile(user, "alice", "repo", {
    branch: "feature/a&b",
    message: "Update",
    path: "notes.txt",
    ...input,
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

it("checks the same branch uncached and keeps CRLF when saving", async () => {
  const original = file("a\r\nb\r\n", "dir/a #1?%.txt")
  fetchMock
    .mockResolvedValueOnce(Response.json(original))
    .mockResolvedValueOnce(Response.json({ content: { sha: "new" } }))
  const result = await save({
    content: "a\nc\n",
    path: original.path,
    sha: original.sha,
  })
  expect(result.error).toBeNull()

  const url =
    "https://api.github.com/repos/alice/repo/contents/dir/a%20%231%3F%25.txt"
  const [read, write] = fetchMock.mock.calls
  expect(read[0]).toBe(`${url}?ref=feature%2Fa%26b`)
  expect(read[1].cache).toBe("no-store")
  expect(write[0]).toBe(url)
  const body = JSON.parse(write[1].body)
  expect(body).toMatchObject({ branch: "feature/a&b", sha: original.sha })
  expect(Buffer.from(body.content, "base64").toString()).toBe("a\r\nc\r\n")
})

it("never writes when the file changed, is a symlink or cannot be read", async () => {
  const original = file("text")
  const link = { ...original, sha: "5509e1136ea0d51de46f81e1d13ad24f9a4a0a1c" }
  for (const [response, sha, error] of [
    [Response.json(file("newer")), original.sha, "conflict"],
    [Response.json(link), link.sha, "unsupported_file"],
    [Response.json({}, { status: 403 }), original.sha, "forbidden"],
    [Response.json({}, { status: 404 }), original.sha, "request_failed"],
  ] as const) {
    fetchMock.mockReset().mockResolvedValueOnce(response)
    expect((await save({ content: "edit", sha })).error).toBe(error)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  }
})

it("encodes paths when deleting files and listing folders", async () => {
  fetchMock.mockImplementation(async () => Response.json([]))
  await deleteGitHubRepositoryFile(user, "alice", "repo", {
    message: "Delete",
    path: "a#b.txt",
    sha: "sha",
  })
  await getGitHubRepositoryContents("alice", "repo", user, "c#/d")
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.github.com/repos/alice/repo/contents/a%23b.txt",
    "https://api.github.com/repos/alice/repo/contents/c%23/d",
  ])
})

it("shows signed-in users the saved file and keeps mixed text viewable", async () => {
  let current = file("old")
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith("/repo")) return Response.json({ name: "repo" })
    if (url.includes("/readme")) return Response.json(file("# Hi\r\nx\n"))
    if (url.includes("/contents/")) return Response.json(current)
    return Response.json([])
  })
  const load = () => getGitHubRepositoryPageData("alice", "repo", user, "notes.txt")
  expect((await load())?.selectedItem).toMatchObject({
    isEditable: true,
    text: "old",
  })
  current = file("new")
  const data = await load()
  expect(data?.selectedItem).toMatchObject({ sha: current.sha, text: "new" })
  expect(data?.readme).toMatchObject({
    isEditable: false,
    isText: true,
    markdown: "# Hi\r\nx\n",
  })
})
