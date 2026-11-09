import { NextResponse } from "next/server"

import { getAuthenticatedUser } from "@/lib/session"
import { gitlabRequest, isGitLabSession } from "@/lib/gitlab"

export const runtime = "nodejs"

type GitHubRepository = {
  id: number
  name: string
  full_name: string
  description: string | null
  private: boolean
  fork: boolean
  html_url: string
  language: string | null
  stargazers_count: number
  forks_count: number
  default_branch: string
  pushed_at: string
  updated_at: string
  owner: {
    login: string
    avatar_url: string
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const perPage = searchParams.get("per_page") ?? "30"

  const sessionUser = await getAuthenticatedUser()
  if (!sessionUser?.accessToken) {
    return NextResponse.json({ repositories: [] })
  }

  if (sessionUser.provider === "gitlab" && !isGitLabSession(sessionUser)) {
    return NextResponse.json({ error: "GitLab session expired", repositories: [] }, { status: 401 })
  }

  try {
    if (isGitLabSession(sessionUser)) {
      const response = await gitlabRequest(sessionUser, `projects?membership=true&order_by=last_activity_at&per_page=${Math.min(100, Math.max(1, Number(perPage) || 30))}`)
      const projects = await response.json() as Array<{
        id: number; name: string; path_with_namespace: string; description: string | null
        visibility: string; web_url: string; star_count: number; forks_count: number
        default_branch: string | null; last_activity_at: string
        namespace: { path: string; avatar_url: string | null }
        forked_from_project?: unknown
      }>
      return NextResponse.json({ repositories: projects.map((project) => ({
        id: project.id, name: project.name, fullName: project.path_with_namespace,
        description: project.description, private: project.visibility === "private",
        fork: Boolean(project.forked_from_project), htmlUrl: project.web_url,
        language: null, stars: project.star_count, forksCount: project.forks_count,
        defaultBranch: project.default_branch, pushedAt: project.last_activity_at,
        updatedAt: project.last_activity_at,
        owner: { login: project.namespace.path, avatarUrl: project.namespace.avatar_url },
      })) })
    }
    const response = await fetch(
      `https://api.github.com/user/repos?per_page=${perPage}&sort=updated&affiliation=owner`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${sessionUser.accessToken}`,
        },
      }
    )

    if (!response.ok) {
      return NextResponse.json({ repositories: [] })
    }

    const repos = (await response.json()) as GitHubRepository[]

    return NextResponse.json({
      repositories: repos.map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        description: repo.description,
        private: repo.private,
        fork: repo.fork,
        htmlUrl: repo.html_url,
        language: repo.language,
        stars: repo.stargazers_count,
        forksCount: repo.forks_count,
        defaultBranch: repo.default_branch,
        pushedAt: repo.pushed_at,
        updatedAt: repo.updated_at,
        owner: {
          login: repo.owner.login,
          avatarUrl: repo.owner.avatar_url,
        },
      })),
    })
  } catch {
    return NextResponse.json({ repositories: [] })
  }
}
