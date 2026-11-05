import Link from "next/link"
import { redirect } from "next/navigation"
import { getAuthenticatedUser } from "@/lib/session"
import {
  gitlabRequest,
  isGitLabSession,
  type GitLabProject,
} from "@/lib/gitlab"
import { Button } from "@/components/ui/button"

export default async function GitLabPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>
}) {
  const user = await getAuthenticatedUser()
  if (!isGitLabSession(user)) redirect("/api/auth/gitlab/login")
  const params = await searchParams
  const page = Math.max(1, Math.min(10000, Number(params.page) || 1))
  let projects: GitLabProject[] = []
  let error = ""
  let nextPage = ""
  try {
    const response = await gitlabRequest(
      user,
      `projects?membership=true&order_by=last_activity_at&per_page=20&page=${Math.floor(page)}`
    )
    projects = await response.json()
    nextPage = response.headers.get("x-next-page") ?? ""
  } catch (cause) {
    error =
      cause instanceof Error
        ? cause.message
        : "GitLab is unavailable. Try again."
  }
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <nav aria-label="Account" className="flex flex-wrap items-center gap-4">
        <Link href="/">Xenon</Link>
        <a href={`https://gitlab.com/${encodeURIComponent(user.login)}`}>
          GitLab profile
        </a>
        <Link href="/api/auth/signout" prefetch={false}>
          Sign out
        </Link>
      </nav>
      <h1 className="text-3xl font-semibold">Your GitLab projects</h1>
      <p>
        Signed in to GitLab.com as @{user.login}. Repository browsing is read
        only.
      </p>
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <Link href="/api/auth/gitlab/login" prefetch={false}>
            Sign in again
          </Link>
        </div>
      ) : projects.length ? (
        <ul className="space-y-4">
          {projects.map((project) => (
            <li key={project.id} className="rounded-lg border p-4">
              <Link
                className="font-semibold underline"
                href={`/gitlab/${project.id}`}
              >
                {project.path_with_namespace}
              </Link>
              {project.description && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {project.description}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>You do not have any GitLab projects yet.</p>
      )}
      <nav className="flex gap-4" aria-label="Project pages">
        {page > 1 && (
          <Button asChild variant="outline">
            <Link href={`/gitlab?page=${Math.floor(page) - 1}`}>Previous</Link>
          </Button>
        )}
        {/^[1-9]\d*$/.test(nextPage) && (
          <Button asChild variant="outline">
            <Link href={`/gitlab?page=${nextPage}`}>Next</Link>
          </Button>
        )}
      </nav>
    </main>
  )
}
