import { createHash, randomBytes } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { getBaseUrl } from "@/lib/agent-discovery"
import { encodeSessionCookie, oauthStateCookieOptions } from "@/lib/session"
import { GITLAB_ORIGIN, GITLAB_STATE_COOKIE } from "@/lib/gitlab"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const clientId = process.env.GITLAB_CLIENT_ID
  if (!clientId || !process.env.GITLAB_CLIENT_SECRET) {
    return NextResponse.redirect(
      new URL("/?authError=missing_gitlab_env", getBaseUrl(request))
    )
  }
  const state = randomBytes(32).toString("base64url")
  const verifier = randomBytes(32).toString("base64url")
  const writeAccess = request.nextUrl.searchParams.get("access") === "write"
  const url = new URL("/oauth/authorize", GITLAB_ORIGIN)
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: new URL("/api/auth/gitlab/callback", getBaseUrl(request))
      .href,
    response_type: "code",
    scope: writeAccess ? "api" : "read_api",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString()
  const response = NextResponse.redirect(url)
  response.cookies.set(
    GITLAB_STATE_COOKIE,
    encodeSessionCookie({
      accessToken: verifier,
      login: state,
      name: null,
      email: null,
      image: null,
      expiresAt: Date.now() + 600000,
      gitlabWriteAccess: writeAccess,
    }),
    oauthStateCookieOptions
  )
  return response
}
