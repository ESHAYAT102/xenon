import type { ProfileActivityItem } from "@/lib/github"
import type { SessionUser } from "@/lib/session"

export const GITLAB_ORIGIN = "https://gitlab.com"
export const GITLAB_STATE_COOKIE = "Xenon_gitlab_state"

export type GitLabSessionUser = SessionUser & { provider: "gitlab" }

export function isGitLabSession(
  user: SessionUser | null
): user is GitLabSessionUser {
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

type GitLabEventNote = {
  body?: string | null
  noteable_type?: string | null
  noteable_iid?: number | null
}

type GitLabPushData = {
  commit_count?: number
  ref?: string | null
  ref_type?: string | null
  commit_to?: string | null
  commit_title?: string | null
}

export type GitLabEvent = {
  id: number
  project_id?: number | null
  action_name?: string | null
  target_iid?: number | null
  target_type?: string | null
  target_title?: string | null
  created_at: string
  note?: GitLabEventNote | null
  push_data?: GitLabPushData | null
}

type GitLabProjectRef = {
  id: number
  path_with_namespace: string
  web_url: string
}

function truncateTitle(value: string) {
  const singleLine = value.replace(/\s+/g, " ").trim()
  return singleLine.length > 140 ? `${singleLine.slice(0, 137)}…` : singleLine
}

function stripRefPrefix(ref: string | null | undefined) {
  return ref?.replace(/^refs\/(heads|tags)\//, "")
}

export function mapGitLabEvents(
  events: GitLabEvent[],
  projects: Map<number, GitLabProjectRef>
): ProfileActivityItem[] {
  const items: ProfileActivityItem[] = []

  for (const event of events) {
    const project =
      typeof event.project_id === "number"
        ? projects.get(event.project_id)
        : undefined
    const projectUrl = project?.web_url
    const action = event.action_name ?? ""
    const internalBase = project
      ? `/${project.path_with_namespace.split("/").map(encodeURIComponent).join("/")}`
      : undefined
    const base = {
      createdAt: event.created_at,
      id: `gitlab-event-${event.id}`,
      repoName: project?.path_with_namespace ?? "GitLab",
    }
    const internal = (query = "") =>
      internalBase ? { internalUrl: `${internalBase}${query}` } : {}
    const targetUrl = (path: string) =>
      projectUrl ? `${projectUrl}/${path}` : undefined

    if (event.push_data) {
      const push = event.push_data
      const refName = stripRefPrefix(push.ref)
      const commitUrl =
        push.commit_to && projectUrl
          ? `${projectUrl}/-/commit/${push.commit_to}`
          : projectUrl
            ? `${projectUrl}/-/commits/${refName ?? ""}`.replace(/\/$/, "")
            : undefined
      if (commitUrl) {
        items.push({
          ...base,
          category: "Commits",
          title:
            push.commit_title ||
            (push.commit_count && push.commit_count > 1
              ? `Pushed ${push.commit_count} commits`
              : `Pushed to ${refName ?? "repository"}`),
          url: commitUrl,
          ...internal(
            refName && push.ref_type !== "tag" && !push.ref?.startsWith("refs/tags/")
              ? `?tab=commits&branch=${encodeURIComponent(refName)}`
              : "?tab=commits"
          ),
        })
        continue
      }
    }

    if (event.target_type === "Note") {
      const noteable = event.note?.noteable_type
      const iid = event.note?.noteable_iid
      const url =
        (iid
          ? noteable === "Issue"
            ? targetUrl(`-/issues/${iid}`)
            : noteable === "MergeRequest"
              ? targetUrl(`-/merge_requests/${iid}`)
              : undefined
          : undefined) ?? projectUrl
      const title = truncateTitle(
        event.note?.body || event.target_title || "Commented on a discussion"
      )
      if (url) {
        items.push({
          ...base,
          category: "Discussions",
          title,
          url,
          ...internal(
            noteable === "Issue"
              ? "?tab=issues"
              : noteable === "MergeRequest"
                ? "?tab=pulls"
                : ""
          ),
        })
        continue
      }
    }

    if (event.target_type === "Issue" && event.target_iid) {
      const url = targetUrl(`-/issues/${event.target_iid}`) ?? projectUrl
      if (url) {
        items.push({
          ...base,
          category: "Issues",
          status: action === "closed" ? "closed" : "open",
          title: event.target_title || `Issue #${event.target_iid}`,
          url,
          ...internal("?tab=issues"),
        })
        continue
      }
    }

    if (event.target_type === "MergeRequest" && event.target_iid) {
      const url = targetUrl(`-/merge_requests/${event.target_iid}`) ?? projectUrl
      if (url) {
        items.push({
          ...base,
          category: "Pull Requests",
          status:
            action === "merged"
              ? "merged"
              : action === "closed"
                ? "closed"
                : "open",
          title: event.target_title || `Merge request #${event.target_iid}`,
          url,
          ...internal("?tab=pulls"),
        })
        continue
      }
    }

    if (event.target_type === "Project" && projectUrl && event.target_title) {
      items.push({
        ...base,
        category: "Repositories Created",
        title: event.target_title,
        url: projectUrl,
        ...internal(),
      })
    }
  }

  return items.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )
}

export async function getGitLabActivity(
  user: SessionUser
): Promise<ProfileActivityItem[]> {
  const [eventsResponse, projectsResponse] = await Promise.all([
    gitlabRequest(user, "events?per_page=60"),
    gitlabRequest(
      user,
      "projects?membership=true&order_by=last_activity_at&per_page=100"
    ),
  ])
  const events = (await eventsResponse.json()) as GitLabEvent[]
  const memberProjects = (await projectsResponse.json()) as GitLabProjectRef[]
  const projects = new Map(memberProjects.map((project) => [project.id, project]))

  const unknownIds = [
    ...new Set(
      events
        .map((event) => event.project_id)
        .filter((id): id is number => typeof id === "number" && !projects.has(id))
    ),
  ].slice(0, 8)

  await Promise.all(
    unknownIds.map(async (id) => {
      try {
        const response = await gitlabRequest(user, `projects/${id}`)
        const project = (await response.json()) as GitLabProjectRef
        projects.set(project.id, project)
      } catch {
        // The project may be private or deleted; leave it unresolved.
      }
    })
  )

  return mapGitLabEvents(events, projects)
}
