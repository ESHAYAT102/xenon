import { NextRequest, NextResponse } from "next/server"

import { isGitLabSession } from "@/lib/gitlab"
import { fetchGitLabRawFile } from "@/lib/gitlab-repository"
import { getAuthenticatedUser } from "@/lib/session"

export const runtime = "nodejs"

const CONTENT_TYPES: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  m4v: "video/mp4",
  mov: "video/quicktime",
  mp4: "video/mp4",
  ogg: "video/ogg",
  png: "image/png",
  svg: "image/svg+xml",
  webm: "video/webm",
  webp: "image/webp",
}

function rawContentType(path: string) {
  const extension = path.split(".").pop()?.toLowerCase() ?? ""
  return CONTENT_TYPES[extension] ?? "application/octet-stream"
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const project = params.get("project")
  const ref = params.get("ref")
  const path = params.get("path")
  if (!project || !ref || !path) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 })
  }

  const user = await getAuthenticatedUser()
  if (!isGitLabSession(user)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  try {
    const response = await fetchGitLabRawFile(user, project, ref, path)
    if (!response?.body) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    const contentType = rawContentType(path)
    return new NextResponse(response.body, {
      headers: {
        "Cache-Control": "private, max-age=300",
        // Repository files are untrusted; never let them run as a page on this origin.
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
        "Content-Disposition":
          contentType === "application/octet-stream" ? "attachment" : "inline",
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return NextResponse.json({ error: "request_failed" }, { status: 502 })
  }
}
