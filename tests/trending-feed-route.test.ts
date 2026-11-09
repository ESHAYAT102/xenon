import { beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthenticatedUser, getTrendingFeedPage, getGitLabPopularFeedPage } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(), getTrendingFeedPage: vi.fn(), getGitLabPopularFeedPage: vi.fn(),
}))
vi.mock("@/lib/session", () => ({ getAuthenticatedUser }))
vi.mock("@/lib/trending-feed", () => ({ getTrendingFeedPage, getGitLabPopularFeedPage }))
import { GET } from "@/app/api/trending-feed/route"

describe("trending feed provider selection", () => {
  beforeEach(() => vi.resetAllMocks())

  it("uses GitLab for a GitLab session", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "token", expiresAt: Date.now() + 60_000 })
    getGitLabPopularFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    const response = await GET(new Request("https://xenon.test/api/trending-feed?cursor=2&limit=5"))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(getGitLabPopularFeedPage).toHaveBeenCalledWith({ page: 2, perPage: 5, randomizeStart: false })
    expect(getTrendingFeedPage).not.toHaveBeenCalled()
  })

  it("starts each new GitLab feed at a varied position", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "token", expiresAt: Date.now() + 60_000 })
    getGitLabPopularFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    await GET(new Request("https://xenon.test/api/trending-feed?cursor=1"))
    expect(getGitLabPopularFeedPage).toHaveBeenCalledWith({ page: 1, perPage: 5, randomizeStart: true })
  })

  it("keeps GitHub sessions on the GitHub feed", async () => {
    const user = { provider: "github", accessToken: "token" }
    getAuthenticatedUser.mockResolvedValue(user)
    getTrendingFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    await GET(new Request("https://xenon.test/api/trending-feed"))
    expect(getTrendingFeedPage).toHaveBeenCalledWith(user, { page: 1, perPage: 5 })
    expect(getGitLabPopularFeedPage).not.toHaveBeenCalled()
  })

  it("does not fall back to GitHub when a GitLab session expires", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "expired", expiresAt: 1 })
    expect((await GET(new Request("https://xenon.test/api/trending-feed"))).status).toBe(401)
    expect(getTrendingFeedPage).not.toHaveBeenCalled()
  })
})
