import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { getAuthenticatedUser } = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
}))
vi.mock("@/lib/session", () => ({ getAuthenticatedUser }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/github", () => ({
  forkGitHubRepository: vi.fn(),
  starGitHubRepository: vi.fn(),
  unstarGitHubRepository: vi.fn(),
}))
import { GET, POST } from "@/app/api/repository-actions/route"

const user = {
  provider: "gitlab",
  providerUserId: 12,
  login: "alice",
  accessToken: "gitlab-token",
  expiresAt: Date.now() + 60_000,
  gitlabWriteAccess: true,
}
const request = (body: object, origin = "https://xenon.example") =>
  new Request("https://xenon.example/api/repository-actions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  })

describe("GitLab repository actions", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://xenon.example")
    getAuthenticatedUser.mockResolvedValue(user)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it("loads the current user's star state without caching it publicly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json([{ user: { id: 12 } }]))
    vi.stubGlobal("fetch", fetchMock)
    const response = await GET(
      new Request("https://xenon.example/api/repository-actions?projectId=99")
    )
    expect(await response.json()).toEqual({ starred: true })
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(fetchMock.mock.calls[0][0]).toContain("/projects/99/starrers?")
  })

  it("asks old read-only sessions to reauthorize before writing", async () => {
    getAuthenticatedUser.mockResolvedValue({
      ...user,
      gitlabWriteAccess: false,
    })
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const response = await POST(request({ action: "star", projectId: 99 }))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: "reauthorize_gitlab" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(["star", "unstar", "fork"] as const)(
    "sends %s only to the selected GitLab project",
    async (action) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(Response.json({ star_count: 55 }))
      vi.stubGlobal("fetch", fetchMock)
      const response = await POST(
        request({ action, projectId: 99, forkName: "my fork" })
      )
      expect(response.status).toBe(200)
      expect(fetchMock.mock.calls[0][0]).toBe(
        `https://gitlab.com/api/v4/projects/99/${action}`
      )
      expect(fetchMock.mock.calls[0][1].method).toBe("POST")
      if (action === "fork")
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
          name: "my fork",
        })
    }
  )

  it("rejects cross-origin writes and invalid project IDs", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(
      (
        await POST(
          request({ action: "star", projectId: 99 }, "https://other.example")
        )
      ).status
    ).toBe(403)
    expect(
      (await POST(request({ action: "star", projectId: "99/../../user" })))
        .status
    ).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
