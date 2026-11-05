import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getAuthenticatedUser } from "@/lib/session"
import {
  gitlabRequest,
  readGitLabFile,
  isGitLabSession,
  type GitLabProject,
} from "@/lib/gitlab"

type Entry = { id: string; name: string; path: string; type: string }

export default async function GitLabRepository({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ path?: string; file?: string; page?: string }>
}) {
  const user = await getAuthenticatedUser()
  if (!isGitLabSession(user)) redirect("/api/auth/gitlab/login")
  const { projectId } = await params
  if (!/^\d+$/.test(projectId)) notFound()
  const query = await searchParams
  let project: GitLabProject | null = null
  let entries: Entry[] = []
  let content: string | null = null
  let error = ""
  let nextPage = ""
  const path = query.path ?? ""
  const page = Math.floor(Math.max(1, Math.min(10000, Number(query.page) || 1)))
  const href = (values: Record<string, string>) =>
    `/gitlab/${projectId}?${new URLSearchParams(values)}`
  try {
    project = await (await gitlabRequest(user, `projects/${projectId}`)).json()
    if (project?.default_branch) {
      if (query.file) {
        const response = await gitlabRequest(
          user,
          `projects/${projectId}/repository/files/${encodeURIComponent(query.file)}/raw?ref=${encodeURIComponent(project.default_branch)}`
        )
        content = await readGitLabFile(response)
      } else {
        const response = await gitlabRequest(
          user,
          `projects/${projectId}/repository/tree?${new URLSearchParams({ ref: project.default_branch, path, per_page: "100", page: String(page) })}`
        )
        entries = await response.json()
        nextPage = response.headers.get("x-next-page") ?? ""
      }
    }
  } catch (cause) {
    error =
      cause instanceof Error
        ? cause.message
        : "GitLab is unavailable. Try again."
  }
  const parent = (query.file ?? path).split("/").slice(0, -1).join("/")
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <nav className="flex gap-4">
        <Link href="/gitlab">Your projects</Link>
        <Link href="/api/auth/signout" prefetch={false}>
          Sign out
        </Link>
      </nav>
      <h1 className="text-3xl font-semibold">
        {project?.path_with_namespace ?? "GitLab project"}
      </h1>
      {project && (
        <a
          className="underline"
          href={`https://gitlab.com/${project.path_with_namespace.split("/").map(encodeURIComponent).join("/")}`}
        >
          Open in GitLab
        </a>
      )}
      {project?.description && <p>{project.description}</p>}
      {(path || query.file) && (
        <Link className="underline" href={href({ path: parent })}>
          Parent directory
        </Link>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : content !== null ? (
        <>
          <h2 className="text-xl font-semibold">{query.file}</h2>
          <pre className="overflow-auto rounded-lg border p-4 text-sm">
            <code>{content}</code>
          </pre>
        </>
      ) : (
        <>
          <p>
            Branch: {project?.default_branch ?? "No commits yet"}
            {path ? ` / ${path}` : ""}
          </p>
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li key={entry.id + entry.path}>
                <Link
                  className="underline"
                  href={href(
                    entry.type === "tree"
                      ? { path: entry.path }
                      : { file: entry.path }
                  )}
                >
                  {entry.name}
                  {entry.type === "tree" ? "/" : ""}
                </Link>
              </li>
            ))}
          </ul>
          {page > 1 && (
            <Link href={href({ path, page: String(page - 1) })}>Previous</Link>
          )}
          {/^[1-9]\d*$/.test(nextPage) && (
            <Link href={href({ path, page: nextPage })}>Next</Link>
          )}
        </>
      )}
    </main>
  )
}
