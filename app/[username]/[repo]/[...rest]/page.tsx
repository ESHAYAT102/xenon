import type { Metadata } from "next"
import { notFound } from "next/navigation"

import RepositoryPage from "@/app/[username]/[repo]/page"
import { getAuthenticatedUser } from "@/lib/session"

// GitLab projects can live in nested groups: /group/subgroup/project.
type NestedRepositoryPageProps = {
  params: Promise<{ username: string; repo: string; rest: string[] }>
  searchParams: Promise<Record<string, string | undefined>>
}

async function resolveParams(params: NestedRepositoryPageProps["params"]) {
  const { username, repo, rest } = await params
  const segments = [username, repo, ...rest]
  return {
    username: segments.slice(0, -1).join("/"),
    repo: segments[segments.length - 1],
  }
}

export async function generateMetadata({
  params,
}: NestedRepositoryPageProps): Promise<Metadata> {
  const { username, repo } = await resolveParams(params)
  return { title: `${username}/${repo}` }
}

export default async function NestedRepositoryPage({
  params,
  searchParams,
}: NestedRepositoryPageProps) {
  if ((await getAuthenticatedUser())?.provider !== "gitlab") notFound()
  return (
    <RepositoryPage
      params={resolveParams(params)}
      searchParams={searchParams}
    />
  )
}
