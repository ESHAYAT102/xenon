import { NextRequest, NextResponse } from "next/server"

import {
  getGitHubRepositoryCommitDiff,
  type GitHubRepositoryCommitDiff,
} from "@/lib/github"
import { isGitLabSession } from "@/lib/gitlab"
import {
  buildGitLabProjectPath,
  getGitLabRepositoryCommitDiff,
} from "@/lib/gitlab-repository"
import { getAuthenticatedUser, getSessionUser } from "@/lib/session"

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams
  const owner = searchParams.get("owner")
  const repo = searchParams.get("repo")
  const sha = searchParams.get("sha")

  if (!owner || !repo || !sha) {
    return NextResponse.json(
      { error: "Missing required parameters: owner, repo, sha" },
      { status: 400 }
    )
  }

  const authenticatedUser = await getAuthenticatedUser()
  if (isGitLabSession(authenticatedUser)) {
    try {
      const diff = await getGitLabRepositoryCommitDiff(
        authenticatedUser,
        buildGitLabProjectPath(owner, repo),
        sha
      )
      return NextResponse.json({ diff })
    } catch {
      return NextResponse.json({ error: "request_failed" }, { status: 502 })
    }
  }

  const sessionUser = await getSessionUser()

  const diff = await getGitHubRepositoryCommitDiff(
    owner,
    repo,
    sessionUser,
    sha
  )

  return NextResponse.json({ diff } as { diff: GitHubRepositoryCommitDiff })
}