import { afterEach, describe, expect, it, vi } from "vitest"
import { getGitLabRandomFeedPage } from "@/lib/trending-feed"

describe("GitLab random feed", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("shuffles projects with at least 50 stars without repeating across pages", async () => {
    const project = (number: number, stars: number) => ({
      id: number + 1,
      path: `project-${number}`,
      path_with_namespace: `group/subgroup/project-${number}`,
      description: "A project",
      http_url_to_repo: "https://gitlab.com/group/subgroup/project.git",
      star_count: stars,
      forks_count: 3,
      last_activity_at: "2026-01-01T00:00:00Z",
      namespace: {
        name: "Subgroup",
        full_path: "group/subgroup",
        avatar_url: "/uploads/avatar.png",
      },
    })
    const projects = [
      ...Array.from({ length: 9 }, (_, i) => project(i, 100)),
      project(9, 50),
      { ...project(10, 50), description: "   " },
      { ...project(11, 50), description: null },
      project(12, 49),
    ]
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      const query = new URL(url).searchParams
      expect(query.get("visibility")).toBe("public")
      expect(query.get("order_by")).toBe("star_count")
      expect(query.get("per_page")).toBe("100")
      return Response.json(query.get("page") === "1" ? projects : [])
    })
    vi.stubGlobal("fetch", fetchMock)
    const first = await getGitLabRandomFeedPage({ perPage: 5 })
    const next = await getGitLabRandomFeedPage({
      cursor: first.nextCursor!,
      perPage: 5,
    })
    const items = [...first.items, ...next.items]
    expect(items).toHaveLength(10)
    expect(new Set(items.map((item) => item.repoUrl)).size).toBe(10)
    // GitLab projects open inside Xenon, not on gitlab.com.
    expect(items.every((item) => item.repoUrl.startsWith("/"))).toBe(true)
    expect(items.every((item) => item.author.profileUrl.startsWith("/"))).toBe(true)
    expect(items.every((item) => item.starCount >= 50)).toBe(true)
    expect(
      items.every(
        (item) =>
          item.summary.trim() !== "" &&
          item.summary !== "No description provided."
      )
    ).toBe(true)
    expect(items.some((item) => item.starCount === 50)).toBe(true)
    expect(items[0]).toMatchObject({
      provider: "gitlab",
      author: { avatarUrl: "https://gitlab.com/uploads/avatar.png" },
    })
    expect(next.hasMore).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })

  it("rejects invalid cursors and upstream errors", async () => {
    await expect(
      getGitLabRandomFeedPage({ cursor: "r:2:0:5" })
    ).rejects.toThrow("Invalid GitLab feed cursor")
    vi.resetModules()
    const { getGitLabRandomFeedPage: loadFresh } =
      await import("@/lib/trending-feed")
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async () => new Response(null, { status: 503 }))
    )
    await expect(loadFresh()).rejects.toThrow("GitLab projects unavailable")
  })
})
