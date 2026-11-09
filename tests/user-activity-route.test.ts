import { beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthenticatedUser, getGitLabActivity, getGitHubActivity } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getGitLabActivity: vi.fn(),
  getGitHubActivity: vi.fn(),
}))

vi.mock("@/lib/session", () => ({ getAuthenticatedUser }))
vi.mock("@/lib/github", () => ({ getGitHubActivity }))
vi.mock("@/lib/gitlab", () => ({
  getGitLabActivity,
  isGitLabSession: (user: { provider?: string }) => user?.provider === "gitlab",
}))

import { GET } from "@/app/api/user/activity/route"

describe("activity endpoint", () => {
  beforeEach(() => vi.resetAllMocks())

  it("loads GitLab activity for a GitLab session", async () => {
    const user = { provider: "gitlab", login: "alice" }
    getAuthenticatedUser.mockResolvedValue(user)
    getGitLabActivity.mockResolvedValue([{ id: "event" }])
    expect(await (await GET()).json()).toEqual({ activity: [{ id: "event" }] })
    expect(getGitLabActivity).toHaveBeenCalledWith(user)
    expect(getGitHubActivity).not.toHaveBeenCalled()
  })

  it("loads GitHub activity for a GitHub session", async () => {
    const user = { provider: "github", login: "alice" }
    getAuthenticatedUser.mockResolvedValue(user)
    getGitHubActivity.mockResolvedValue([])
    await GET()
    expect(getGitHubActivity).toHaveBeenCalledWith("alice", user)
    expect(getGitLabActivity).not.toHaveBeenCalled()
  })
})
