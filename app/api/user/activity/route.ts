import { NextResponse } from "next/server"

import { getGitHubActivity } from "@/lib/github"
import { getGitLabActivity, isGitLabSession } from "@/lib/gitlab"
import { getAuthenticatedUser } from "@/lib/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const sessionUser = await getAuthenticatedUser()
  if (!sessionUser?.login) {
    return NextResponse.json({ activity: [] })
  }

  if (sessionUser.provider === "gitlab" && !isGitLabSession(sessionUser)) {
    return NextResponse.json({ error: "GitLab session expired", activity: [] }, { status: 401 })
  }

  try {
    const activity = isGitLabSession(sessionUser)
      ? await getGitLabActivity(sessionUser)
      : await getGitHubActivity(sessionUser.login, sessionUser)

    return NextResponse.json({ activity })
  } catch {
    return NextResponse.json({ activity: [] })
  }
}
