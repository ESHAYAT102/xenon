import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildGitLabProjectPath,
  getGitLabProfilePageData,
  getGitLabRepositoryPageData,
  mapGitLabDiff,
} from "@/lib/gitlab-repository"

const user = {
  provider: "gitlab" as const,
  login: "alice",
  accessToken: "token",
  expiresAt: Date.now() + 60_000,
  email: null,
  image: null,
  name: null,
}

const project = {
  id: 7,
  name: "Xenon",
  path: "xenon",
  path_with_namespace: "group/sub/xenon",
  description: "Viewer",
  default_branch: "main",
  visibility: "private",
  web_url: "https://gitlab.com/group/sub/xenon",
  http_url_to_repo: "https://gitlab.com/group/sub/xenon.git",
  ssh_url_to_repo: "git@gitlab.com:group/sub/xenon.git",
  star_count: 4,
  forks_count: 2,
  open_issues_count: 3,
  archived: false,
  created_at: "2026-01-01T00:00:00Z",
  last_activity_at: "2026-02-01T00:00:00Z",
  namespace: { full_path: "group/sub", path: "sub", avatar_url: null },
  permissions: { project_access: { access_level: 40 }, group_access: null },
}

function mockGitLab(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    void init
    const path = String(input).replace("https://gitlab.com/api/v4/", "")
    const key = Object.keys(routes).find((route) => path.startsWith(route))
    if (!key) return new Response("not found", { status: 404 })
    const body = routes[key]
    return typeof body === "string"
      ? new Response(body)
      : Response.json(body)
  })
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe("GitLab repository adapter", () => {
  it("joins nested and encoded route segments", () => {
    expect(buildGitLabProjectPath("group/sub", "xenon")).toBe("group/sub/xenon")
    expect(buildGitLabProjectPath("group%2Fsub", "xenon")).toBe("group/sub/xenon")
  })

  it("loads a project into the repository page shape", async () => {
    const fetchMock = mockGitLab({
      "projects/group%2Fsub%2Fxenon": project,
      "projects/7/repository/tree": [
        { id: "a", name: "src", path: "src", type: "tree", mode: "040000" },
        { id: "b", name: "README.md", path: "README.md", type: "blob", mode: "100644" },
      ],
      "projects/7/repository/files/README.md/raw": "# Hello",
      "projects/7/repository/files/src%2Fapp.ts/raw": "export {}",
    })

    const data = await getGitLabRepositoryPageData(user, "group/sub/xenon", "src/app.ts")

    expect(data?.repository).toMatchObject({
      full_name: "group/sub/xenon",
      name: "xenon",
      owner: { login: "group/sub" },
      private: true,
      gitlab_project_id: 7,
      permissions: { maintain: true, admin: false },
    })
    expect(data?.contents.map((item) => [item.name, item.type])).toEqual([
      ["src", "dir"],
      ["README.md", "file"],
    ])
    expect(data?.readme?.markdown).toBe("# Hello")
    expect(data?.selectedItem).toMatchObject({ name: "app.ts", text: "export {}" })
    expect(data?.selectedItem?.downloadUrl).toMatch(/^\/api\/gitlab-raw\?/)
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.headers).toEqual({ Authorization: "Bearer token" })
    }
  })

  it("returns null for a missing project", async () => {
    mockGitLab({})
    expect(await getGitLabRepositoryPageData(user, "nobody/nothing")).toBeNull()
  })

  it("falls back to a group profile", async () => {
    mockGitLab({
      "groups/group%2Fsub": { id: 3, name: "Sub", full_path: "group/sub", description: null, avatar_url: null, web_url: "https://gitlab.com/groups/group/sub" },
      "groups/3/projects": [project],
    })
    const data = await getGitLabProfilePageData(user, "group/sub")
    expect(data?.profile).toMatchObject({ login: "group/sub", type: "Organization" })
    expect(data?.repositories[0].full_name).toBe("group/sub/xenon")
  })

  it("converts GitLab diffs into commit patches", () => {
    const diff = mapGitLabDiff(
      [{ diff: "@@ -1 +1,2 @@\n-a\n+b\n+c\n", new_path: "x.ts", old_path: "x.ts", new_file: false, renamed_file: false, deleted_file: false }],
      "abc"
    )
    expect(diff.files[0]).toMatchObject({ additions: 2, deletions: 1, status: "modified" })
    expect(diff.patch).toContain("--- a/x.ts\n+++ b/x.ts\n@@ -1 +1,2 @@")
  })
})
