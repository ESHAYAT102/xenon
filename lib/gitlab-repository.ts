import type {
  GitHubBranch,
  GitHubProfile,
  GitHubRepository,
  GitHubRepositoryCommit,
  GitHubRepositoryCommitDiff,
  GitHubRepositoryCommitDiffFile,
  GitHubRepositoryContent,
  GitHubRepositoryIssue,
  GitHubRepositoryLanguages,
  GitHubRepositoryPageData,
  GitHubRepositoryPullRequest,
  GitHubRepositoryRelease,
} from "@/lib/github"
import { GITLAB_ORIGIN, isGitLabSession } from "@/lib/gitlab"
import type { SessionUser } from "@/lib/session"

// Maps GitLab REST data onto the GitHub shapes the repository UI already renders.

export type GitLabRepository = GitHubRepository & {
  gitlab_project_id: number
  http_url_to_repo: string
  ssh_url_to_repo: string
}

export type GitLabRepositoryPageData = Omit<
  GitHubRepositoryPageData,
  "repository"
> & { repository: GitLabRepository }

type GitLabApiProject = {
  id: number
  name: string
  path: string
  path_with_namespace: string
  description: string | null
  default_branch: string | null
  visibility: string
  web_url: string
  http_url_to_repo: string
  ssh_url_to_repo: string
  star_count: number
  forks_count: number
  open_issues_count?: number
  archived: boolean
  created_at: string
  last_activity_at: string
  updated_at?: string
  topics?: string[]
  forked_from_project?: unknown
  issues_enabled?: boolean
  namespace: {
    full_path: string
    path: string
    avatar_url: string | null
  }
  permissions?: {
    project_access?: { access_level: number } | null
    group_access?: { access_level: number } | null
  }
}

type GitLabTreeItem = {
  id: string
  mode: string
  name: string
  path: string
  type: "tree" | "blob" | "commit"
}

const MAX_TEXT_BYTES = 1_000_000

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Joins route segments into a GitLab project path such as `group/sub/project`. */
export function buildGitLabProjectPath(...segments: string[]) {
  return segments
    .map(safeDecode)
    .join("/")
    .split("/")
    .filter(Boolean)
    .join("/")
}

export function encodeGitLabPath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/")
}

export function isImagePath(path: string) {
  return /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(path)
}

export function isVideoPath(path: string) {
  return /\.(mp4|webm|ogg|mov|m4v)$/i.test(path)
}

export function buildGitLabRawUrl(projectPath: string, ref: string, path: string) {
  const query = new URLSearchParams({ project: projectPath, ref, path })
  return `/api/gitlab-raw?${query.toString()}`
}

async function gitlabFetch(user: SessionUser | null, path: string) {
  if (!isGitLabSession(user))
    throw new Error("GitLab session expired. Sign in again.")
  const response = await fetch(`${GITLAB_ORIGIN}/api/v4/${path}`, {
    headers: { Authorization: `Bearer ${user.accessToken}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  })
  if (response.status === 404 || response.status === 403) return null
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "GitLab session expired. Sign in again."
        : "GitLab could not load this content. Try again."
    )
  return response
}

async function gitlabJson<T>(user: SessionUser | null, path: string) {
  const response = await gitlabFetch(user, path)
  return response ? ((await response.json()) as T) : null
}

async function gitlabPaginated<T>(
  user: SessionUser | null,
  path: string,
  maxPages = 5
) {
  const results: T[] = []
  const separator = path.includes("?") ? "&" : "?"
  for (let page = 1; page <= maxPages; page++) {
    const response = await gitlabFetch(
      user,
      `${path}${separator}per_page=100&page=${page}`
    )
    if (!response) break
    results.push(...((await response.json()) as T[]))
    if (!response.headers.get("x-next-page")) break
  }
  return results
}

function totalFromHeaders(response: Response | null, fallback: number) {
  const total = Number(response?.headers.get("x-total"))
  return Number.isFinite(total) && total >= 0 && response?.headers.has("x-total")
    ? total
    : fallback
}

function projectId(projectPath: string) {
  return encodeURIComponent(projectPath)
}

export function mapGitLabProject(project: GitLabApiProject): GitLabRepository {
  const accessLevel = Math.max(
    project.permissions?.project_access?.access_level ?? 0,
    project.permissions?.group_access?.access_level ?? 0
  )
  return {
    archived: project.archived,
    clone_url: project.http_url_to_repo,
    created_at: project.created_at,
    default_branch: project.default_branch ?? undefined,
    description: project.description,
    fork: Boolean(project.forked_from_project),
    forks_count: project.forks_count,
    full_name: project.path_with_namespace,
    gitlab_project_id: project.id,
    has_discussions: false,
    has_downloads: true,
    has_wiki: false,
    homepage: null,
    html_url: project.web_url,
    http_url_to_repo: project.http_url_to_repo,
    id: project.id,
    language: null,
    languages_url: "",
    name: project.path,
    open_issues_count: project.open_issues_count,
    owner: {
      avatar_url: project.namespace.avatar_url
        ? new URL(project.namespace.avatar_url, GITLAB_ORIGIN).href
        : null,
      login: project.namespace.full_path,
    },
    permissions: {
      admin: accessLevel >= 50,
      maintain: accessLevel >= 40,
      push: accessLevel >= 30,
    },
    private: project.visibility !== "public",
    pushed_at: project.last_activity_at,
    ssh_url_to_repo: project.ssh_url_to_repo,
    stargazers_count: project.star_count,
    topics: project.topics,
    updated_at: project.last_activity_at ?? project.updated_at,
    url: project.web_url,
  }
}

function mapTreeItem(
  item: GitLabTreeItem,
  repository: GitLabRepository,
  ref: string
): GitHubRepositoryContent {
  const type =
    item.type === "tree"
      ? "dir"
      : item.type === "commit"
        ? "submodule"
        : item.mode === "120000"
          ? "symlink"
          : "file"
  return {
    download_url:
      type === "file"
        ? buildGitLabRawUrl(repository.full_name!, ref, item.path)
        : null,
    html_url: `${repository.html_url}/-/${type === "dir" ? "tree" : "blob"}/${encodeGitLabPath(ref)}/${encodeGitLabPath(item.path)}`,
    name: item.name,
    path: item.path,
    sha: item.id,
    size: 0,
    type,
  }
}

function sortContents(contents: GitHubRepositoryContent[]) {
  return [...contents].sort((a, b) => {
    if (a.type === b.type) return a.name.localeCompare(b.name)
    if (a.type === "dir") return -1
    if (b.type === "dir") return 1
    return a.name.localeCompare(b.name)
  })
}

export async function getGitLabRepository(
  user: SessionUser | null,
  projectPath: string
) {
  const project = await gitlabJson<GitLabApiProject>(
    user,
    `projects/${projectId(projectPath)}`
  )
  return project ? mapGitLabProject(project) : null
}

async function getTree(
  user: SessionUser | null,
  repository: GitLabRepository,
  ref: string,
  path?: string
) {
  const query = new URLSearchParams({ ref })
  if (path) query.set("path", path)
  const items = await gitlabPaginated<GitLabTreeItem>(
    user,
    `projects/${repository.gitlab_project_id}/repository/tree?${query}`,
    10
  )
  return sortContents(items.map((item) => mapTreeItem(item, repository, ref)))
}

async function readRawFile(
  user: SessionUser | null,
  repository: GitLabRepository,
  ref: string,
  path: string
) {
  const response = await gitlabFetch(
    user,
    `projects/${repository.gitlab_project_id}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`
  )
  if (!response) return null
  const buffer = new Uint8Array(await response.arrayBuffer())
  if (buffer.byteLength > MAX_TEXT_BYTES)
    return "This file is too large to preview."
  if (buffer.includes(0)) return "This binary file cannot be previewed."
  return new TextDecoder().decode(buffer)
}

export async function getGitLabRepositoryContents(
  user: SessionUser | null,
  projectPath: string,
  path?: string,
  ref?: string
) {
  const repository = await getGitLabRepository(user, projectPath)
  if (!repository) return []
  return getTree(user, repository, ref ?? repository.default_branch ?? "main", path)
}

export async function getGitLabRepositoryPageData(
  user: SessionUser | null,
  projectPath: string,
  selectedPath?: string,
  ref?: string
): Promise<GitLabRepositoryPageData | null> {
  const repository = await getGitLabRepository(user, projectPath)
  if (!repository) return null
  const resolvedRef = ref ?? repository.default_branch ?? "main"
  const contents = repository.default_branch
    ? await getTree(user, repository, resolvedRef)
    : []

  const readmeItem = contents.find(
    (item) =>
      item.type === "file" &&
      /^readme(\.(md|markdown|txt|rst))?$/i.test(item.name)
  )

  const [readmeText, selectedText] = await Promise.all([
    readmeItem
      ? readRawFile(user, repository, resolvedRef, readmeItem.path)
      : null,
    selectedPath && !isImagePath(selectedPath) && !isVideoPath(selectedPath)
      ? readRawFile(user, repository, resolvedRef, selectedPath)
      : null,
  ])

  const selectedName = selectedPath?.split("/").pop() ?? ""
  const selectedExists =
    Boolean(selectedPath) &&
    (selectedText !== null ||
      isImagePath(selectedPath!) ||
      isVideoPath(selectedPath!))

  return {
    contents,
    rateLimited: false,
    rateLimitReset: null,
    readme:
      readmeItem && readmeText !== null
        ? {
            htmlUrl: readmeItem.html_url ?? repository.html_url,
            markdown: readmeText,
            name: readmeItem.name,
            path: readmeItem.path,
            sha: readmeItem.sha ?? "",
          }
        : null,
    repository,
    selectedItem:
      selectedPath && selectedExists
        ? {
            downloadUrl: buildGitLabRawUrl(
              repository.full_name!,
              resolvedRef,
              selectedPath
            ),
            htmlUrl: `${repository.html_url}/-/blob/${encodeGitLabPath(resolvedRef)}/${encodeGitLabPath(selectedPath)}`,
            isImage: isImagePath(selectedPath),
            isMarkdown: /\.(md|markdown)$/i.test(selectedName),
            isText: !isImagePath(selectedPath) && !isVideoPath(selectedPath),
            isVideo: isVideoPath(selectedPath),
            name: selectedName,
            path: selectedPath,
            sha: "",
            text: selectedText ?? "",
            type: "file",
          }
        : null,
  }
}

export async function getGitLabRepositoryBranches(
  user: SessionUser | null,
  repository: GitLabRepository
): Promise<GitHubBranch[]> {
  const branches = await gitlabPaginated<{ name: string }>(
    user,
    `projects/${repository.gitlab_project_id}/repository/branches`
  )
  return branches.map((branch) => ({ name: branch.name }))
}

type GitLabApiCommit = {
  id: string
  message: string
  author_name: string
  authored_date: string
  committed_date: string
  web_url: string
}

export async function getGitLabRepositoryCommits(
  user: SessionUser | null,
  repository: GitLabRepository,
  ref: string
): Promise<GitHubRepositoryCommit[]> {
  const commits =
    (await gitlabJson<GitLabApiCommit[]>(
      user,
      `projects/${repository.gitlab_project_id}/repository/commits?ref_name=${encodeURIComponent(ref)}&per_page=20`
    )) ?? []
  return commits.map((commit) => ({
    commit: {
      author: { date: commit.authored_date, name: commit.author_name },
      committer: { date: commit.committed_date },
      message: commit.message,
    },
    html_url: commit.web_url,
    sha: commit.id,
  }))
}

export async function getGitLabRepositoryCommitCount(
  user: SessionUser | null,
  repository: GitLabRepository,
  ref: string
) {
  // The commits API omits X-Total; project statistics hold the default-branch count.
  if (ref === repository.default_branch) {
    const project = await gitlabJson<{ statistics?: { commit_count?: number } }>(
      user,
      `projects/${repository.gitlab_project_id}?statistics=true`
    ).catch(() => null)
    if (typeof project?.statistics?.commit_count === "number")
      return project.statistics.commit_count
  }
  const response = await gitlabFetch(
    user,
    `projects/${repository.gitlab_project_id}/repository/commits?ref_name=${encodeURIComponent(ref)}&per_page=100`
  )
  if (!response) return 0
  const commits = (await response.json()) as unknown[]
  return totalFromHeaders(response, commits.length)
}

type GitLabApiDiff = {
  diff: string
  new_path: string
  old_path: string
  new_file: boolean
  renamed_file: boolean
  deleted_file: boolean
}

export function mapGitLabDiff(diffs: GitLabApiDiff[], sha: string) {
  const files: GitHubRepositoryCommitDiffFile[] = diffs.map((file) => {
    let additions = 0
    let deletions = 0
    for (const line of file.diff.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) additions++
      else if (line.startsWith("-") && !line.startsWith("---")) deletions++
    }
    return {
      additions,
      changes: additions + deletions,
      deletions,
      filename: file.new_path,
      patch: file.diff || null,
      previousFilename: file.renamed_file ? file.old_path : null,
      status: file.new_file
        ? "added"
        : file.deleted_file
          ? "removed"
          : file.renamed_file
            ? "renamed"
            : "modified",
    }
  })

  const patch = files
    .filter((file) => file.patch)
    .map((file) => {
      const previousPath = file.previousFilename ?? file.filename
      return [
        `diff --git a/${previousPath} b/${file.filename}`,
        file.status === "renamed"
          ? `rename from ${previousPath}\nrename to ${file.filename}`
          : null,
        `--- ${file.status === "added" ? "/dev/null" : `a/${previousPath}`}`,
        `+++ ${file.status === "removed" ? "/dev/null" : `b/${file.filename}`}`,
        file.patch!.replace(/\n$/, ""),
      ]
        .filter(Boolean)
        .join("\n")
    })
    .join("\n")

  return { files, patch, sha } satisfies GitHubRepositoryCommitDiff
}

export async function getGitLabRepositoryCommitDiff(
  user: SessionUser | null,
  projectPath: string,
  sha: string
) {
  const diffs = await gitlabPaginated<GitLabApiDiff>(
    user,
    `projects/${projectId(projectPath)}/repository/commits/${encodeURIComponent(sha)}/diff`
  )
  return mapGitLabDiff(diffs, sha)
}

type GitLabApiIssue = {
  iid: number
  title: string
  state: string
  updated_at: string
  web_url: string
  user_notes_count: number
  author: { username: string } | null
}

function mapIssue(issue: GitLabApiIssue) {
  return {
    comments: issue.user_notes_count,
    html_url: issue.web_url,
    number: issue.iid,
    state: issue.state === "opened" ? "open" : issue.state,
    title: issue.title,
    updated_at: issue.updated_at,
    user: issue.author ? { login: issue.author.username } : null,
  }
}

async function getOpenList(
  user: SessionUser | null,
  repository: GitLabRepository,
  kind: "issues" | "merge_requests",
  perPage: number
) {
  const response = await gitlabFetch(
    user,
    `projects/${repository.gitlab_project_id}/${kind}?state=opened&per_page=${perPage}`
  )
  if (!response) return { items: [] as GitLabApiIssue[], total: 0 }
  const items = (await response.json()) as GitLabApiIssue[]
  return { items, total: totalFromHeaders(response, items.length) }
}

export async function getGitLabRepositoryIssues(
  user: SessionUser | null,
  repository: GitLabRepository
): Promise<GitHubRepositoryIssue[]> {
  return (await getOpenList(user, repository, "issues", 20)).items.map(mapIssue)
}

export async function getGitLabRepositoryIssueCount(
  user: SessionUser | null,
  repository: GitLabRepository
) {
  if (typeof repository.open_issues_count === "number")
    return repository.open_issues_count
  return (await getOpenList(user, repository, "issues", 1)).total
}

export async function getGitLabRepositoryMergeRequests(
  user: SessionUser | null,
  repository: GitLabRepository
): Promise<GitHubRepositoryPullRequest[]> {
  return (
    await getOpenList(user, repository, "merge_requests", 20)
  ).items.map(mapIssue)
}

export async function getGitLabRepositoryMergeRequestCount(
  user: SessionUser | null,
  repository: GitLabRepository
) {
  return (await getOpenList(user, repository, "merge_requests", 1)).total
}

export async function getGitLabRepositoryReleases(
  user: SessionUser | null,
  repository: GitLabRepository,
  perPage = 100
): Promise<GitHubRepositoryRelease[]> {
  const releases =
    (await gitlabJson<
      Array<{
        name: string | null
        tag_name: string
        description: string | null
        released_at: string | null
        upcoming_release?: boolean
        _links?: { self?: string }
      }>
    >(
      user,
      `projects/${repository.gitlab_project_id}/releases?per_page=${Math.min(100, perPage)}`
    )) ?? []
  return releases.map((release) => ({
    body: release.description,
    draft: false,
    html_url:
      release._links?.self ??
      `${repository.html_url}/-/releases/${encodeURIComponent(release.tag_name)}`,
    name: release.name,
    prerelease: Boolean(release.upcoming_release),
    published_at: release.released_at,
    tag_name: release.tag_name,
  }))
}

export async function getGitLabRepositoryLanguages(
  user: SessionUser | null,
  repository: GitLabRepository
): Promise<GitHubRepositoryLanguages> {
  return (
    (await gitlabJson<GitHubRepositoryLanguages>(
      user,
      `projects/${repository.gitlab_project_id}/languages`
    )) ?? {}
  )
}

type GitLabApiUser = {
  id: number
  username: string
  name: string
  avatar_url: string | null
  web_url: string
  bio?: string | null
  location?: string | null
  organization?: string | null
  website_url?: string | null
  created_at?: string
  followers?: number
  following?: number
}

type GitLabApiGroup = {
  id: number
  name: string
  full_path: string
  description: string | null
  avatar_url: string | null
  web_url: string
  created_at?: string
}

export type GitLabProfilePageData = {
  profile: GitHubProfile
  repositories: GitHubRepository[]
  starredRepositories: GitHubRepository[]
}

/** Loads a GitLab user or group and its projects for the profile page. */
export async function getGitLabProfilePageData(
  user: SessionUser | null,
  namespace: string
): Promise<GitLabProfilePageData | null> {
  const isNested = namespace.includes("/")
  const users = isNested
    ? []
    : ((await gitlabJson<GitLabApiUser[]>(
        user,
        `users?username=${encodeURIComponent(namespace)}`
      )) ?? [])
  const gitlabUser = users[0]

  if (gitlabUser) {
    const [details, projects, starred] = await Promise.all([
      gitlabJson<GitLabApiUser>(user, `users/${gitlabUser.id}`),
      gitlabJson<GitLabApiProject[]>(
        user,
        `users/${gitlabUser.id}/projects?order_by=last_activity_at&per_page=100`
      ),
      gitlabJson<GitLabApiProject[]>(
        user,
        `users/${gitlabUser.id}/starred_projects?per_page=100`
      ),
    ])
    const profileUser = details ?? gitlabUser
    const repositories = (projects ?? []).map(mapGitLabProject)
    return {
      profile: {
        avatar_url: profileUser.avatar_url,
        bio: profileUser.bio ?? null,
        blog: profileUser.website_url || null,
        company: profileUser.organization || null,
        created_at: profileUser.created_at ?? new Date(0).toISOString(),
        followers: profileUser.followers ?? 0,
        following: profileUser.following ?? 0,
        html_url: profileUser.web_url,
        location: profileUser.location || null,
        login: profileUser.username,
        name: profileUser.name,
        public_repos: repositories.length,
        type: "User",
      },
      repositories,
      starredRepositories: (starred ?? []).map(mapGitLabProject),
    }
  }

  const group = await gitlabJson<GitLabApiGroup>(
    user,
    `groups/${encodeURIComponent(namespace)}?with_projects=false`
  )
  if (!group) return null
  const projects =
    (await gitlabJson<GitLabApiProject[]>(
      user,
      `groups/${group.id}/projects?order_by=last_activity_at&per_page=100`
    )) ?? []
  const repositories = projects.map(mapGitLabProject)
  return {
    profile: {
      avatar_url: group.avatar_url
        ? new URL(group.avatar_url, GITLAB_ORIGIN).href
        : null,
      bio: group.description || null,
      blog: null,
      company: null,
      created_at: group.created_at ?? new Date(0).toISOString(),
      html_url: group.web_url,
      location: null,
      login: group.full_path,
      name: group.name,
      public_repos: repositories.length,
      type: "Organization",
    },
    repositories,
    starredRepositories: [],
  }
}

/** Streams one repository file for previews; callers must set safe headers. */
export async function fetchGitLabRawFile(
  user: SessionUser | null,
  projectPath: string,
  ref: string,
  path: string
) {
  return gitlabFetch(
    user,
    `projects/${projectId(projectPath)}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`
  )
}
