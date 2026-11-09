import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"

import {
  forkGitHubRepository,
  starGitHubRepository,
  unstarGitHubRepository,
} from "@/lib/github"
import { getAuthenticatedUser } from "@/lib/session"
import { GITLAB_ORIGIN, isGitLabSession } from "@/lib/gitlab"
import { getBaseUrl } from "@/lib/agent-discovery"

export const runtime = "nodejs"

function validProjectId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

export async function GET(request: Request) {
  const user = await getAuthenticatedUser()
  if (!isGitLabSession(user) || !user.providerUserId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }
  const projectId = Number(new URL(request.url).searchParams.get("projectId"))
  if (!validProjectId(projectId))
    return NextResponse.json({ error: "invalid_project" }, { status: 400 })
  try {
    let page = "1"
    for (let i = 0; i < 10; i++) {
      const query = new URLSearchParams({
        search: user.login,
        per_page: "100",
        page,
      })
      const response = await fetch(
        `${GITLAB_ORIGIN}/api/v4/projects/${projectId}/starrers?${query}`,
        {
          headers: { Authorization: `Bearer ${user.accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        }
      )
      if (!response.ok) throw new Error("GitLab star status unavailable")
      const starrers = (await response.json()) as Array<{
        user: { id: number }
      }>
      if (starrers.some((entry) => entry.user?.id === user.providerUserId)) {
        return NextResponse.json(
          { starred: true },
          { headers: { "Cache-Control": "private, no-store" } }
        )
      }
      const next = response.headers.get("x-next-page")
      if (!next)
        return NextResponse.json(
          { starred: false },
          { headers: { "Cache-Control": "private, no-store" } }
        )
      if (!/^\d+$/.test(next)) throw new Error("Invalid GitLab pagination")
      page = next
    }
    throw new Error("GitLab star status unavailable")
  } catch {
    return NextResponse.json({ error: "status_unavailable" }, { status: 502 })
  }
}

export async function POST(request: Request) {
  const sessionUser = await getAuthenticatedUser()

  if (!sessionUser) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  let body: {
    action?: "fork" | "star" | "unstar"
    owner?: string
    repo?: string
    forkName?: string
    projectId?: number
  }
  try {
    const parsed: unknown = await request.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("Invalid body")
    body = parsed as typeof body
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 })
  }

  if (sessionUser.provider === "gitlab") {
    if (!isGitLabSession(sessionUser))
      return NextResponse.json({ error: "unauthorized" }, { status: 401 })
    if (request.headers.get("origin") !== new URL(getBaseUrl(request)).origin) {
      return NextResponse.json({ error: "invalid_origin" }, { status: 403 })
    }
    if (
      !validProjectId(body.projectId) ||
      !["star", "unstar", "fork"].includes(body.action ?? "")
    ) {
      return NextResponse.json({ error: "invalid_params" }, { status: 400 })
    }
    if (
      body.action === "fork" &&
      (typeof body.forkName !== "string" ||
        !body.forkName.trim() ||
        body.forkName.length > 255)
    ) {
      return NextResponse.json({ error: "invalid_fork_name" }, { status: 400 })
    }
    if (!sessionUser.gitlabWriteAccess) {
      return NextResponse.json({ error: "reauthorize_gitlab" }, { status: 403 })
    }
    try {
      const response = await fetch(
        `${GITLAB_ORIGIN}/api/v4/projects/${body.projectId}/${body.action}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sessionUser.accessToken}`,
            "Content-Type": "application/json",
          },
          ...(body.action === "fork"
            ? { body: JSON.stringify({ name: body.forkName!.trim() }) }
            : {}),
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        }
      )
      if (
        response.status === 403 &&
        response.headers.get("www-authenticate")?.includes("insufficient_scope")
      ) {
        return NextResponse.json(
          { error: "reauthorize_gitlab" },
          { status: 403 }
        )
      }
      if (!response.ok && response.status !== 304)
        return NextResponse.json(
          { error: "gitlab_action_failed" },
          {
            status:
              response.status >= 400 && response.status < 500
                ? response.status
                : 502,
          }
        )
      const result = response.status === 304 ? null : await response.json()
      return NextResponse.json({
        ok: true,
        starCount:
          typeof result?.star_count === "number" ? result.star_count : null,
        changed: response.status !== 304,
      })
    } catch {
      return NextResponse.json({ error: "gitlab_unavailable" }, { status: 502 })
    }
  }

  if (
    !body.owner ||
    !body.repo ||
    !["star", "unstar", "fork"].includes(body.action ?? "")
  ) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 })
  }

  const result =
    body.action === "star"
      ? await starGitHubRepository(sessionUser, body.owner, body.repo)
      : body.action === "unstar"
        ? await unstarGitHubRepository(sessionUser, body.owner, body.repo)
        : await forkGitHubRepository(
            sessionUser,
            body.owner,
            body.repo,
            body.forkName
          )

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  revalidatePath(`/${sessionUser.login}`)
  revalidatePath(`/${body.owner}/${body.repo}`)

  return NextResponse.json({ ok: true })
}
