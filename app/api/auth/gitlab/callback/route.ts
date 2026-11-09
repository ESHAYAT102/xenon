import { NextRequest, NextResponse } from "next/server"
import { getBaseUrl } from "@/lib/agent-discovery"
import {
  decodeSessionCookie,
  encodeSessionCookie,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  oauthStateCookieOptions,
} from "@/lib/session"
import { GITLAB_ORIGIN, GITLAB_STATE_COOKIE } from "@/lib/gitlab"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const pending = decodeSessionCookie(
    request.cookies.get(GITLAB_STATE_COOKIE)?.value
  )
  const finish = (path: string) => {
    const response = NextResponse.redirect(new URL(path, getBaseUrl(request)))
    response.cookies.set(GITLAB_STATE_COOKIE, "", {
      ...oauthStateCookieOptions,
      maxAge: 0,
    })
    return response
  }
  const code = request.nextUrl.searchParams.get("code")
  if (
    !pending ||
    !pending.expiresAt ||
    pending.expiresAt < Date.now() ||
    pending.login !== request.nextUrl.searchParams.get("state") ||
    !code
  ) {
    return finish("/?authError=invalid_gitlab_state")
  }
  const clientId = process.env.GITLAB_CLIENT_ID
  const clientSecret = process.env.GITLAB_CLIENT_SECRET
  if (!clientId || !clientSecret)
    return finish("/?authError=missing_gitlab_env")
  try {
    const tokenResponse = await fetch(`${GITLAB_ORIGIN}/oauth/token`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        code_verifier: pending.accessToken,
        redirect_uri: new URL("/api/auth/gitlab/callback", getBaseUrl(request))
          .href,
      }),
      cache: "no-store",
    })
    const token = await tokenResponse.json()
    if (
      !tokenResponse.ok ||
      typeof token.access_token !== "string" ||
      !Number.isFinite(token.expires_in) ||
      token.expires_in <= 0
    ) {
      return finish("/?authError=gitlab_token_failed")
    }
    const profileResponse = await fetch(`${GITLAB_ORIGIN}/api/v4/user`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    })
    if (!profileResponse.ok) return finish("/?authError=gitlab_profile_failed")
    const profile = await profileResponse.json()
    if (
      typeof profile.id !== "number" ||
      typeof profile.username !== "string"
    ) {
      return finish("/?authError=gitlab_profile_failed")
    }
    const response = finish("/")
    response.cookies.set(
      SESSION_COOKIE_NAME,
      encodeSessionCookie({
        provider: "gitlab",
        providerUserId: profile.id,
        gitlabWriteAccess: pending.gitlabWriteAccess === true,
        login: profile.username,
        name: profile.name ?? null,
        email: profile.email ?? null,
        image: profile.avatar_url ?? null,
        accessToken: token.access_token,
        expiresAt: Date.now() + token.expires_in * 1000,
      }),
      {
        ...sessionCookieOptions,
        maxAge: Math.min(token.expires_in, sessionCookieOptions.maxAge),
      }
    )
    return response
  } catch {
    return finish("/?authError=gitlab_unavailable")
  }
}
