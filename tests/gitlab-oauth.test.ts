import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET as login } from "@/app/api/auth/gitlab/login/route"
import { GET as callback } from "@/app/api/auth/gitlab/callback/route"
import { decodeSessionCookie, SESSION_COOKIE_NAME } from "@/lib/session"
import {
  GITLAB_STATE_COOKIE,
  gitlabRequest,
  isGitLabSession,
} from "@/lib/gitlab"

beforeEach(() => {
  vi.stubEnv("NEXTAUTH_SECRET", "test-secret")
  vi.stubEnv("GITLAB_CLIENT_ID", "client")
  vi.stubEnv("GITLAB_CLIENT_SECRET", "secret")
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function begin(writeAccess = false) {
  const response = await login(
    new NextRequest(
      `http://localhost:3000/api/auth/gitlab/login${writeAccess ? "?access=write" : ""}`
    )
  )
  return {
    url: new URL(response.headers.get("location")!),
    cookie: response.cookies.get(GITLAB_STATE_COOKIE)!.value,
  }
}

describe("GitLab.com OAuth", () => {
  it("uses PKCE and encrypted temporary credentials", async () => {
    const { url, cookie } = await begin()
    expect(url.origin).toBe("https://gitlab.com")
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    expect(url.searchParams.get("scope")).toBe("read_api")
    expect(cookie).toMatch(/^v2\./)
    expect(url.searchParams.has("client_secret")).toBe(false)
  })

  it("requests write access only when explicitly requested", async () => {
    const { url, cookie } = await begin(true)
    expect(url.searchParams.get("scope")).toBe("api")
    expect(decodeSessionCookie(cookie)?.gitlabWriteAccess).toBe(true)
  })

  it("rejects incorrect state without contacting GitLab", async () => {
    const { cookie } = await begin()
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const result = await callback(
      new NextRequest(
        "http://localhost:3000/api/auth/gitlab/callback?code=test&state=wrong",
        {
          headers: { cookie: `${GITLAB_STATE_COOKIE}=${cookie}` },
        }
      )
    )
    expect(result.headers.get("location")).toContain("invalid_gitlab_state")
    expect(fetch).not.toHaveBeenCalled()
    expect(result.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined()
  })

  it("creates a provider-specific encrypted session", async () => {
    const { url, cookie } = await begin(true)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ access_token: "gitlab-token", expires_in: 7200 })
      )
      .mockResolvedValueOnce(
        Response.json({ id: 12, username: "tester", name: "Tester" })
      )
    vi.stubGlobal("fetch", fetch)
    const result = await callback(
      new NextRequest(
        `http://localhost:3000/api/auth/gitlab/callback?code=test&state=${url.searchParams.get("state")}`,
        {
          headers: { cookie: `${GITLAB_STATE_COOKIE}=${cookie}` },
        }
      )
    )
    const user = decodeSessionCookie(
      result.cookies.get(SESSION_COOKIE_NAME)?.value
    )
    expect(user).toMatchObject({
      provider: "gitlab",
      providerUserId: 12,
      gitlabWriteAccess: true,
      accessToken: "gitlab-token",
    })
    expect(isGitLabSession(user)).toBe(true)
    expect(result.headers.get("location")).toBe("http://localhost:3000/")
    expect(fetch.mock.calls[0][1].body.get("code_verifier")).toBe(
      decodeSessionCookie(cookie)?.accessToken
    )
  })

  it("rejects GitHub and expired credentials before making API requests", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const user = {
      accessToken: "github",
      login: "test",
      email: null,
      name: null,
      image: null,
    }
    await expect(gitlabRequest(user, "projects")).rejects.toThrow("expired")
    await expect(
      gitlabRequest({ ...user, provider: "gitlab", expiresAt: 1 }, "projects")
    ).rejects.toThrow("expired")
    expect(fetch).not.toHaveBeenCalled()
  })
})

it("keeps GitLab sessions out of existing GitHub handlers", async () => {
  const { encodeSessionCookie, getSessionUser, getAuthenticatedUser } =
    await import("@/lib/session")
  const { cookies } = await import("next/headers")
  const user = {
    provider: "gitlab" as const,
    accessToken: "gitlab-secret",
    login: "test",
    email: null,
    name: null,
    image: null,
  }
  vi.mocked(cookies).mockResolvedValue({
    get: () => ({ value: encodeSessionCookie(user) }),
  } as never)
  expect(await getSessionUser()).toBeNull()
  expect(await getAuthenticatedUser()).toMatchObject({ provider: "gitlab" })
})

vi.mock("next/headers", () => ({ cookies: vi.fn() }))

it("previews text and rejects oversized or binary content", async () => {
  const { readGitLabFile } = await import("@/lib/gitlab")
  expect(await readGitLabFile(new Response("# README"))).toBe("# README")
  expect(await readGitLabFile(new Response(new Uint8Array([0])))).toContain(
    "binary"
  )
  expect(await readGitLabFile(new Response("a".repeat(1_000_001)))).toContain(
    "too large"
  )
})
