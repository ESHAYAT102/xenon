import { afterEach, describe, expect, it, vi } from "vitest"
import { getGitLabRandomFeedPage } from "@/lib/trending-feed"

describe("GitLab random feed", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it("samples individual public projects and continues without repeating positions", async () => {
    const pages: number[] = []
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const query = new URL(url).searchParams
      expect(query.get("visibility")).toBe("public")
      expect(query.get("order_by")).toBe("id")
      expect(query.get("per_page")).toBe("1")
      const page = Number(query.get("page"))
      pages.push(page)
      return Response.json([{
        path: `project-${page}`, path_with_namespace: `group/subgroup/project-${page}`,
        description: "A project", http_url_to_repo: "https://gitlab.com/group/subgroup/project.git",
        star_count: 12, forks_count: 3, last_activity_at: "2026-01-01T00:00:00Z",
        namespace: { name: "Subgroup", full_path: "group/subgroup", avatar_url: "/uploads/avatar.png" },
      }])
    })
    vi.stubGlobal("fetch", fetchMock)
    vi.spyOn(Math, "random").mockReturnValueOnce(0.12).mockReturnValueOnce(0.77)
    const first = await getGitLabRandomFeedPage({ perPage: 5 })
    const next = await getGitLabRandomFeedPage({ cursor: first.nextCursor!, perPage: 5 })
    expect(first.items).toHaveLength(5)
    expect(next.items).toHaveLength(5)
    expect(new Set(pages).size).toBe(10)
    expect(first.items[0]).toMatchObject({ provider: "gitlab", author: { avatarUrl: "https://gitlab.com/uploads/avatar.png" } })
    expect(first.nextCursor).toMatch(/^r:\d+:\d+:5$/)
  })

  it("rejects invalid cursors and upstream errors", async () => {
    await expect(getGitLabRandomFeedPage({ cursor: "r:2:0:5" })).rejects.toThrow("Invalid GitLab feed cursor")
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(null, { status: 503 })))
    await expect(getGitLabRandomFeedPage()).rejects.toThrow("GitLab projects unavailable")
  })
})
