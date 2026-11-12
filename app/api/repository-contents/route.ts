import { NextRequest, NextResponse } from "next/server"

import { getGitHubRepositoryContents } from "@/lib/github"
import { isGitLabSession } from "@/lib/gitlab"
import {
  buildGitLabProjectPath,
  getGitLabRepositoryContents,
} from "@/lib/gitlab-repository"
import { getAuthenticatedUser, getSessionUser } from "@/lib/session"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const branch = request.nextUrl.searchParams.get("branch") || undefined
  const owner = request.nextUrl.searchParams.get("owner")
  const repo = request.nextUrl.searchParams.get("repo")
  const path = request.nextUrl.searchParams.get("path") || undefined

  if (!owner || !repo) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 })
  }

  const authenticatedUser = await getAuthenticatedUser()
  if (isGitLabSession(authenticatedUser)) {
    try {
      const contents = await getGitLabRepositoryContents(
        authenticatedUser,
        buildGitLabProjectPath(owner, repo),
        path,
        branch
      )
      return NextResponse.json({ contents })
    } catch {
      return NextResponse.json({ contents: [] }, { status: 502 })
    }
  }

  const sessionUser = await getSessionUser()
  const contents = await getGitHubRepositoryContents(
    owner,
    repo,
    sessionUser,
    path,
    branch
  )

  return NextResponse.json({ contents })
}
