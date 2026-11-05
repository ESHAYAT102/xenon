import type { SessionUser } from "@/lib/session"

export const GITLAB_ORIGIN = "https://gitlab.com"
export const GITLAB_STATE_COOKIE = "Xenon_gitlab_state"

export function isGitLabSession(user: SessionUser | null): user is SessionUser {
  return (
    user?.provider === "gitlab" &&
    Boolean(user.accessToken) &&
    typeof user.expiresAt === "number" &&
    user.expiresAt > Date.now()
  )
}

export async function gitlabRequest(user: SessionUser, path: string) {
  if (!isGitLabSession(user))
    throw new Error("GitLab session expired. Sign in again.")
  const response = await fetch(`${GITLAB_ORIGIN}/api/v4/${path}`, {
    headers: { Authorization: `Bearer ${user.accessToken}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "GitLab session expired. Sign in again."
        : "GitLab could not load this content. Try again."
    )
  return response
}

export type GitLabProject = {
  id: number
  name: string
  path_with_namespace: string
  description: string | null
  default_branch: string | null
}

export async function readGitLabFile(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ""
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 1_000_000) {
        await reader.cancel()
        return "This file is too large to preview. Open it in GitLab."
      }
      if (value.includes(0)) {
        await reader.cancel()
        return "This binary file cannot be previewed. Open it in GitLab."
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const data = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(data)
}
