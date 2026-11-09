import { NextResponse } from "next/server"

import { getTrendingFeedPage, getGitLabPopularFeedPage } from "@/lib/trending-feed"
import { getAuthenticatedUser } from "@/lib/session"
import { isGitLabSession } from "@/lib/gitlab"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const page = Number.parseInt(searchParams.get("cursor") ?? "1", 10)
  const limit = Number.parseInt(searchParams.get("limit") ?? "5", 10)
  const sessionUser = await getAuthenticatedUser()

  if (sessionUser?.provider === "gitlab") {
    if (!isGitLabSession(sessionUser)) {
      return NextResponse.json({ error: "GitLab session expired" }, { status: 401 })
    }
    try {
      const feed = await getGitLabPopularFeedPage({
        page: Number.isFinite(page) && page > 0 ? page : 1,
        perPage: Number.isFinite(limit) && limit > 0 ? limit : 5,
        randomizeStart: !Number.isFinite(page) || page <= 1,
      })
      return NextResponse.json(feed, { headers: { "Cache-Control": "private, no-store" } })
    } catch {
      return NextResponse.json({ error: "GitLab projects unavailable" }, { status: 502 })
    }
  }

  const feed = await getTrendingFeedPage(sessionUser, {
    page: Number.isFinite(page) && page > 0 ? page : 1,
    perPage: Number.isFinite(limit) && limit > 0 ? limit : 5,
  })

  return NextResponse.json(feed)
}
