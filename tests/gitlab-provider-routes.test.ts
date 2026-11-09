import { beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthenticatedUser, gitlabRequest } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  gitlabRequest: vi.fn(),
}))
vi.mock("@/lib/session", () => ({ getAuthenticatedUser }))
vi.mock("@/lib/gitlab", () => ({
  gitlabRequest,
  isGitLabSession: (user: { provider?: string; expiresAt?: number }) => user?.provider === "gitlab" && (user.expiresAt ?? 0) > Date.now(),
}))

import { GET as search } from "@/app/api/search/route"
import { GET as repositories } from "@/app/api/user/repos/route"

const project = {
  id: 12, name: "Xenon", path_with_namespace: "alice/xenon",
  description: null, visibility: "private", web_url: "https://gitlab.com/alice/xenon",
  http_url_to_repo: "https://gitlab.com/alice/xenon.git", star_count: 3,
  forks_count: 1, default_branch: "main", created_at: "2026-01-01",
  last_activity_at: "2026-02-01", archived: false,
  namespace: { path: "alice", avatar_url: null },
}

describe("GitLab routes", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", login: "alice", accessToken: "test-token", expiresAt: Date.now() + 60_000 })
  })

  it("loads the signed-in user's projects", async () => {
    gitlabRequest.mockResolvedValue(Response.json([project]))
    const result = await repositories(new Request("https://xenon.test/api/user/repos?per_page=30"))
    expect((await result.json()).repositories[0]).toMatchObject({ id: 12, fullName: "alice/xenon", private: true })
    expect(gitlabRequest).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("projects?membership=true"))
  })

  it("searches GitLab projects and users", async () => {
    gitlabRequest.mockImplementation(async (_user, path: string) => Response.json(path.startsWith("projects?") ? [project] : [{ username: "alice", avatar_url: null, web_url: "https://gitlab.com/alice" }]))
    const result = await search(new Request("https://xenon.test/api/search?query=xenon"))
    expect(await result.json()).toMatchObject({ repositories: [{ id: 12, fullName: "alice/xenon" }], users: [{ login: "alice" }] })
    expect(gitlabRequest).toHaveBeenCalledTimes(2)
  })

  it("does not send an expired GitLab token to GitHub", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", login: "alice", accessToken: "expired", expiresAt: 1 })
    expect((await search(new Request("https://xenon.test/api/search?query=x"))).status).toBe(401)
    expect((await repositories(new Request("https://xenon.test/api/user/repos"))).status).toBe(401)
    expect(gitlabRequest).not.toHaveBeenCalled()
  })
})
