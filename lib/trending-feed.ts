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
  path: string
  path_with_namespace: string
  description: string | null
  http_url_to_repo: string
  star_count: number
  forks_count: number
  last_activity_at: string
  namespace: { name: string; full_path: string; avatar_url: string | null }
}

export async function getGitLabRandomFeedPage(
  options?: { cursor?: string; perPage?: number }
): Promise<TrendingFeedPage> {
  const perPage = Math.min(10, Math.max(1, options?.perPage ?? 5))
  const poolSize = 10000
  let step: number
  let start: number
  let offset: number
  if (!options?.cursor || options.cursor === "1") {
    step = 1 + 2 * Math.floor(Math.random() * (poolSize / 2))
    if (step % 5 === 0) step = (step + 2) % poolSize
    start = Math.floor(Math.random() * poolSize)
    offset = 0
  } else {
    const match = /^r:(\d{1,4}):(\d{1,4}):(\d{1,5})$/.exec(options.cursor)
    if (!match) throw new Error("Invalid GitLab feed cursor")
    ;[, step, start, offset] = match.map(Number)
    if (step < 1 || step >= poolSize || step % 2 === 0 || step % 5 === 0 || start >= poolSize || offset >= poolSize) {
      throw new Error("Invalid GitLab feed cursor")
    }
  }
  const count = Math.min(perPage, poolSize - offset)
  const pages = Array.from({ length: count }, (_, index) =>
    ((start + step * (offset + index)) % poolSize) + 1
  )
  const projects = (await Promise.all(pages.map(async (page) => {
    const query = new URLSearchParams({
      visibility: "public", order_by: "id", sort: "desc",
      page: String(page), per_page: "1",
    })
    const response = await fetch(`https://gitlab.com/api/v4/projects?${query}`, {
      cache: "no-store", signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error("GitLab projects unavailable")
    return await response.json() as GitLabRandomProject[]
  }))).flat()
  const encodeNamespace = (value: string) => value.split("/").map(encodeURIComponent).join("/")
  const items: TrendingFeedItem[] = projects.map((project) => ({
    provider: "gitlab",
    author: {
      avatarUrl: project.namespace.avatar_url
        ? new URL(project.namespace.avatar_url, "https://gitlab.com").href
        : null,
      login: project.namespace.full_path,
      name: project.namespace.name,
      profileUrl: `https://gitlab.com/${encodeNamespace(project.namespace.full_path)}`,
    },
    canFork: false,
    cloneUrl: project.http_url_to_repo,
    forkCount: project.forks_count,
    isStarred: false,
    media: null,
    repoName: project.path,
    repoUrl: `https://gitlab.com/${encodeNamespace(project.path_with_namespace)}`,
    starCount: project.star_count,
    summary: project.description?.trim() || "No description provided.",
    updatedAt: project.last_activity_at,
  }))
  const nextOffset = offset + count
  return { items, hasMore: nextOffset < poolSize, nextCursor: nextOffset < poolSize ? `r:${step}:${start}:${nextOffset}` : null }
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
