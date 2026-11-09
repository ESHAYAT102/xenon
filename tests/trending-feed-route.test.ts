import { beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthenticatedUser, getTrendingFeedPage, getGitLabRandomFeedPage } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(), getTrendingFeedPage: vi.fn(), getGitLabRandomFeedPage: vi.fn(),
}))
vi.mock("@/lib/session", () => ({ getAuthenticatedUser }))
vi.mock("@/lib/trending-feed", () => ({ getTrendingFeedPage, getGitLabRandomFeedPage }))
import { GET } from "@/app/api/trending-feed/route"

describe("trending feed provider selection", () => {
  beforeEach(() => vi.resetAllMocks())

  it("uses GitLab for a GitLab session", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "token", expiresAt: Date.now() + 60_000 })
    getGitLabRandomFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    const response = await GET(new Request("https://xenon.test/api/trending-feed?cursor=r%3A3%3A20%3A5&limit=5"))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(getGitLabRandomFeedPage).toHaveBeenCalledWith({ cursor: "r:3:20:5", perPage: 5 })
    expect(getTrendingFeedPage).not.toHaveBeenCalled()
  })

  it("starts each new GitLab feed at a varied position", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "token", expiresAt: Date.now() + 60_000 })
    getGitLabRandomFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    await GET(new Request("https://xenon.test/api/trending-feed?cursor=1"))
    expect(getGitLabRandomFeedPage).toHaveBeenCalledWith({ cursor: "1", perPage: 5 })
  })

  it("keeps GitHub sessions on the GitHub feed", async () => {
    const user = { provider: "github", accessToken: "token" }
    getAuthenticatedUser.mockResolvedValue(user)
    getTrendingFeedPage.mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    await GET(new Request("https://xenon.test/api/trending-feed"))
    expect(getTrendingFeedPage).toHaveBeenCalledWith(user, { page: 1, perPage: 5 })
    expect(getGitLabRandomFeedPage).not.toHaveBeenCalled()
  })

  it("does not fall back to GitHub when a GitLab session expires", async () => {
    getAuthenticatedUser.mockResolvedValue({ provider: "gitlab", accessToken: "expired", expiresAt: 1 })
    expect((await GET(new Request("https://xenon.test/api/trending-feed"))).status).toBe(401)
    expect(getTrendingFeedPage).not.toHaveBeenCalled()
  })
})
