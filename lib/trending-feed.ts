import type { SessionUser } from "@/lib/session"
import {
  isBoilerplateBlock,
  normalizeSummary,
  stripReadmeMarkup,
} from "@/lib/readme-summary"
import {
  getGitHubProfileSummary,
  getGitHubRepositoryReadme,
  getTrendingRepositoriesPage,
  isGitHubRepositoryStarred,
  type GitHubRepository,
  type GitHubRepositoryReadmeData,
} from "@/lib/github"

export type TrendingFeedItem = {
  provider?: "github" | "gitlab"
  projectId?: number
  author: {
    avatarUrl: string | null
    login: string
    name: string
    profileUrl: string
  }
  canFork: boolean
  cloneUrl: string
  forkCount: number
  isStarred: boolean
  media: {
    alt: string
    type: "image" | "video"
    url: string
  } | null
  repoName: string
  repoUrl: string
  starCount: number
  summary: string
  updatedAt: string
}

export type TrendingFeedPage = {
  hasMore: boolean
  items: TrendingFeedItem[]
  nextCursor: string | null
}

function isAbsoluteUrl(value: string) {
  return /^[a-z][a-z\d+\-.]*:/i.test(value)
}

function isImageUrl(value: string) {
  return /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)(\?.*)?$/i.test(value)
}

function isVideoUrl(value: string) {
  return /\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(value)
}

function isBadgeUrl(value: string) {
  try {
    const url = new URL(value, "https://example.com")
    return /badge|shields\.io|img\.shields|badge\.fury|travis-ci|codecov|coveralls|appveyor|img\.badgesize|ci\.github|codacy|sonarcloud|goreportcard|gitter|discordapp|renovate|david-dm|snyk|depfu|libraries\.io|api\.codeclimate|api\.netlify|opencollective|w3c\.org|validator\.w3|jquery\.com|rubygems|npmjs|packagequality|chrome\.com|addtoany|forthebadge|gitmoji|badgen\.net|static\.badgen/i.test(
      url.host + url.pathname
    )
  } catch {
    return false
  }
}

function normalizePath(path: string) {
  const parts = path.split("/")
  const normalized: string[] = []

  for (const part of parts) {
    if (!part || part === ".") continue
    if (part === "..") {
      normalized.pop()
      continue
    }

    normalized.push(part)
  }

  return normalized.join("/")
}

function encodePath(path: string) {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/")
}

function findReadmeMedia(markdown: string) {
  const mediaPattern =
    /!\[[^\]]*]\(([^)]+)\)|<img[^>]+src=["']([^"']+)["']|<(?:video|source)[^>]+src=["']([^"']+)["']|\[[^\]]*]\(([^)]+)\)/gi

  for (const match of markdown.matchAll(mediaPattern)) {
    const candidate = match[1] ?? match[2] ?? match[3] ?? match[4]
    if (!candidate) continue

    const url = candidate.split(/\s+/)[0]?.trim() ?? ""
    if (!url) continue

    if (isBadgeUrl(url)) continue

    if (match[1] || match[2]) {
      return { type: "image" as const, url }
    }

    if (match[3]) {
      return { type: "video" as const, url }
    }

    if (match[4]) {
      if (isImageUrl(url)) {
        return { type: "image" as const, url }
      }
      if (isVideoUrl(url)) {
        return { type: "video" as const, url }
      }
    }
  }

  return null
}

function resolveRelativeMediaUrl(
  value: string,
  repository: GitHubRepository
) {
  const branch = repository.default_branch ?? "main"
  const [basePath] = value.split("#")
  const [pathWithoutQuery] = basePath.split("?")
  const normalizedPath = normalizePath(
    pathWithoutQuery.startsWith("/") ? pathWithoutQuery.slice(1) : pathWithoutQuery
  )

  if (!normalizedPath) return null

  if (process.env.ADRIAN_DATA_DIR) {
    const query = new URLSearchParams({
      owner: repository.owner.login,
      path: normalizedPath,
      repo: repository.name,
    })
    if (branch) {
      query.set("branch", branch)
    }
    return `/api/repository-media?${query.toString()}`
  }

  return `https://raw.githubusercontent.com/${repository.owner.login}/${repository.name}/${branch}/${encodePath(normalizedPath)}`
}

function buildMedia(
  repository: GitHubRepository,
  readme: GitHubRepositoryReadmeData | null
) {
  if (!readme?.markdown) {
    return null
  }

  const media = findReadmeMedia(readme.markdown)
  if (!media) return null

  const resolvedUrl = isAbsoluteUrl(media.url)
    ? media.url
    : resolveRelativeMediaUrl(media.url, repository)

  if (!resolvedUrl) {
    return null
  }

  return {
    alt: `${repository.owner.login}/${repository.name} README media`,
    type: media.type,
    url: resolvedUrl,
  }
}

export function buildReadmeCaption(
  readme: GitHubRepositoryReadmeData | null
) {
  if (!readme?.markdown) {
    return ""
  }

  const captionLines = stripReadmeMarkup(readme.markdown)
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) => normalizeSummary(line))
    .filter((line) => line.length > 0 && !isBoilerplateBlock(line))

  return captionLines.slice(0, 3).join("\n")
}

const feedCache = new Map<string, { data: TrendingFeedPage; timestamp: number }>()
const FEED_CACHE_TTL = 10 * 60 * 1000

type GitLabRandomProject = {
  id: number
  path: string
  path_with_namespace: string
  description: string | null
  http_url_to_repo: string
  star_count: number
  forks_count: number
  last_activity_at: string
  namespace: { name: string; full_path: string; avatar_url: string | null }
}

const GITLAB_MIN_STARS = 50
const GITLAB_FEED_REFRESH_MS = 10 * 60 * 1000
const GITLAB_SNAPSHOT_TTL_MS = 60 * 60 * 1000
const gitlabSnapshots = new Map<string, { projects: GitLabRandomProject[]; createdAt: number }>()
let latestGitLabSnapshot: string | null = null
let loadingGitLabSnapshot: Promise<string> | null = null

async function getGitLabSnapshot(): Promise<string> {
  const now = Date.now()
  for (const [id, snapshot] of gitlabSnapshots) {
    if (now - snapshot.createdAt > GITLAB_SNAPSHOT_TTL_MS) gitlabSnapshots.delete(id)
  }
  const latest = latestGitLabSnapshot && gitlabSnapshots.get(latestGitLabSnapshot)
  if (latest && now - latest.createdAt < GITLAB_FEED_REFRESH_MS) return latestGitLabSnapshot!
  if (loadingGitLabSnapshot) return loadingGitLabSnapshot

  loadingGitLabSnapshot = (async () => {
    const projects: GitLabRandomProject[] = []
    const seen = new Set<string>()
    // GitLab sorts by stars but does not provide a minimum-star filter.
    for (let first = 1; first <= 100; first += 5) {
      const pages = await Promise.all(Array.from({ length: 5 }, async (_, index) => {
        const query = new URLSearchParams({ visibility: "public", order_by: "star_count", sort: "desc", page: String(first + index), per_page: "100" })
        const response = await fetch(`https://gitlab.com/api/v4/projects?${query}`, { cache: "no-store", signal: AbortSignal.timeout(15000) })
        if (!response.ok) throw new Error("GitLab projects unavailable")
        return await response.json() as GitLabRandomProject[]
      }))
      let complete = false
      for (const page of pages) {
        for (const project of page) {
          if (typeof project.star_count !== "number" || project.star_count < GITLAB_MIN_STARS) { complete = true; break }
          if (project.description?.trim() && !seen.has(project.path_with_namespace)) {
            seen.add(project.path_with_namespace)
            projects.push(project)
          }
        }
        if (page.length < 100) complete = true
        if (complete) break
      }
      if (complete) break
    }
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    gitlabSnapshots.set(id, { projects, createdAt: Date.now() })
    latestGitLabSnapshot = id
    return id
  })()
  try { return await loadingGitLabSnapshot } finally { loadingGitLabSnapshot = null }
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b]
  return a
}

export async function getGitLabRandomFeedPage(
  options?: { cursor?: string; perPage?: number }
): Promise<TrendingFeedPage> {
  const perPage = Math.min(10, Math.max(1, options?.perPage ?? 5))
  let snapshotId: string
  let step: number
  let start: number
  let offset: number
  if (!options?.cursor || options.cursor === "1") {
    snapshotId = await getGitLabSnapshot()
    const poolSize = gitlabSnapshots.get(snapshotId)!.projects.length
    if (!poolSize) return { items: [], hasMore: false, nextCursor: null }
    step = 1 + Math.floor(Math.random() * poolSize)
    while (gcd(step, poolSize) !== 1) step = step % poolSize + 1
    start = Math.floor(Math.random() * poolSize)
    offset = 0
  } else {
    const match = /^s:([a-z0-9]{1,24}):(\d{1,5}):(\d{1,5}):(\d{1,5})$/.exec(options.cursor)
    if (!match) throw new Error("Invalid GitLab feed cursor")
    snapshotId = match[1]
    ;[step, start, offset] = match.slice(2).map(Number)
  }
  const snapshot = gitlabSnapshots.get(snapshotId)
  if (!snapshot || Date.now() - snapshot.createdAt > GITLAB_SNAPSHOT_TTL_MS) throw new Error("GitLab feed expired")
  const poolSize = snapshot.projects.length
  if (step < 1 || step > poolSize || gcd(step, poolSize) !== 1 || start >= poolSize || offset >= poolSize) {
      throw new Error("Invalid GitLab feed cursor")
  }
  const count = Math.min(perPage, poolSize - offset)
  const projects = Array.from({ length: count }, (_, index) =>
    snapshot.projects[(start + step * (offset + index)) % poolSize]
  )
  const encodeNamespace = (value: string) => value.split("/").map(encodeURIComponent).join("/")
  const items: TrendingFeedItem[] = projects.map((project) => ({
    provider: "gitlab",
    projectId: project.id,
    author: {
      avatarUrl: project.namespace.avatar_url
        ? new URL(project.namespace.avatar_url, "https://gitlab.com").href
        : null,
      login: project.namespace.full_path,
      name: project.namespace.name,
      profileUrl: `https://gitlab.com/${encodeNamespace(project.namespace.full_path)}`,
    },
    canFork: true,
    cloneUrl: project.http_url_to_repo,
    forkCount: project.forks_count,
    isStarred: false,
    media: null,
    repoName: project.path,
    repoUrl: `https://gitlab.com/${encodeNamespace(project.path_with_namespace)}`,
    starCount: project.star_count,
    summary: project.description!.trim(),
    updatedAt: project.last_activity_at,
  }))
  const nextOffset = offset + count
  return { items, hasMore: nextOffset < poolSize, nextCursor: nextOffset < poolSize ? `s:${snapshotId}:${step}:${start}:${nextOffset}` : null }
}

export async function getTrendingFeedPage(
  sessionUser: SessionUser | null,
  options?: { page?: number; perPage?: number }
): Promise<TrendingFeedPage> {
  const page = Math.max(1, options?.page ?? 1)
  const perPage = Math.min(10, Math.max(1, options?.perPage ?? 5))
  const cacheKey = `${page}:${perPage}`
  const cached = feedCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < FEED_CACHE_TTL) {
    return cached.data
  }

  const repositories = await getTrendingRepositoriesPage(sessionUser, {
    page,
    perPage,
  })

  if (repositories.length === 0) {
    return { hasMore: false, items: [], nextCursor: null }
  }

  const uniqueOwners = Array.from(
    new Set(repositories.map((repository) => repository.owner.login))
  )

  const [ownerProfilesEntries, readmeEntries, starredEntries] = await Promise.all([
    Promise.all(
      uniqueOwners.map(async (login) => [
        login,
        await getGitHubProfileSummary(login, sessionUser),
      ] as const)
    ),
    Promise.all(
      repositories.map(async (repository) => [
        repository.id,
        await getGitHubRepositoryReadme(
          repository.owner.login,
          repository.name,
          sessionUser,
          repository.default_branch
        ),
      ] as const)
    ),
    Promise.all(
      repositories.map(async (repository) => [
        repository.id,
        await isGitHubRepositoryStarred(
          sessionUser,
          repository.owner.login,
          repository.name
        ),
      ] as const)
    ),
  ])

  const ownerProfiles = new Map(ownerProfilesEntries)
  const readmes = new Map(readmeEntries)
  const starredByRepositoryId = new Map(starredEntries)

  const currentUserLogin = sessionUser?.login?.toLowerCase() ?? null
  const items = repositories.flatMap((repository) => {
    const readme = readmes.get(repository.id) ?? null
    const summary = buildReadmeCaption(readme)
    if (!readme || !summary) {
      return []
    }

    const profile = ownerProfiles.get(repository.owner.login)
    const media = buildMedia(repository, readme)

    return [
      {
        author: {
          avatarUrl:
            profile?.avatar_url ?? repository.owner.avatar_url ?? null,
          login: repository.owner.login,
          name: profile?.name ?? profile?.login ?? repository.owner.login,
          profileUrl: `/${repository.owner.login}`,
        },
        canFork:
          Boolean(sessionUser?.login) &&
          repository.owner.login.toLowerCase() !== currentUserLogin,
        cloneUrl: repository.clone_url ?? `${repository.html_url}.git`,
        forkCount: repository.forks_count,
        isStarred: starredByRepositoryId.get(repository.id) ?? false,
        media: media && media.url ? media : null,
        repoName: repository.name,
        repoUrl: `/${repository.full_name ?? `${repository.owner.login}/${repository.name}`}`,
        starCount: repository.stargazers_count,
        summary,
        updatedAt: repository.updated_at,
      },
    ]
  })

  const hasMore = repositories.length === perPage

  const result: TrendingFeedPage = {
    hasMore,
    items,
    nextCursor: hasMore ? String(page + 1) : null,
  }

  feedCache.set(cacheKey, { data: result, timestamp: Date.now() })

  return result
}
