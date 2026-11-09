import { afterEach, describe, expect, it, vi } from "vitest"
import { getGitLabPopularFeedPage } from "@/lib/trending-feed"

describe("GitLab popular feed", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it("maps public GitLab projects and advances using GitLab's next-page header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      path: "project", path_with_namespace: "group/subgroup/project",
      description: "A GitLab project", http_url_to_repo: "https://gitlab.com/group/subgroup/project.git",
      star_count: 12, forks_count: 3, last_activity_at: "2026-01-01T00:00:00Z",
      namespace: { name: "Subgroup", full_path: "group/subgroup", avatar_url: "/uploads/avatar.png" },
    }]), { status: 200, headers: { "x-next-page": "3" } }))
    vi.stubGlobal("fetch", fetchMock)

    const result = await getGitLabPopularFeedPage({ page: 2, perPage: 5 })
    expect(result).toMatchObject({ hasMore: true, nextCursor: "3", items: [{
      provider: "gitlab", repoUrl: "https://gitlab.com/group/subgroup/project",
      author: { profileUrl: "https://gitlab.com/group/subgroup", avatarUrl: "https://gitlab.com/uploads/avatar.png" },
      starCount: 12, forkCount: 3,
    }] })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toContain("visibility=public")
    expect(url).toContain("order_by=star_count")
    expect(url).toContain("page=2")
    expect(options.headers).toBeUndefined()
  })

  it("reports GitLab errors instead of showing GitHub results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
    await expect(getGitLabPopularFeedPage()).rejects.toThrow("GitLab projects unavailable")
  })

  it("varies new feeds while keeping later page requests on their cursor", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(0.12).mockReturnValueOnce(0.77)
    const fetchMock = vi.fn().mockImplementation(async () => new Response("[]", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await getGitLabPopularFeedPage({ page: 1, randomizeStart: true })
    await getGitLabPopularFeedPage({ page: 1, randomizeStart: true })
    await getGitLabPopularFeedPage({ page: 14 })

    expect(fetchMock.mock.calls[0][0]).toContain("page=13")
    expect(fetchMock.mock.calls[1][0]).toContain("page=78")
    expect(fetchMock.mock.calls[2][0]).toContain("page=14")
    expect(random).toHaveBeenCalledTimes(2)
  })
})
