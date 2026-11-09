"use client"

import { useEffect, useState } from "react"
import { Copy, GitFork, Star } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

type RepositoryEngagementActionsProps = {
  canFork?: boolean
  cloneUrl?: string
  compact?: boolean
  initialForkCount: number
  initialIsStarred: boolean
  initialStarCount: number
  owner: string
  projectId?: number
  provider?: "github" | "gitlab"
  repo: string
}

export default function RepositoryEngagementActions({
  canFork = true,
  cloneUrl,
  compact = false,
  initialForkCount,
  initialIsStarred,
  initialStarCount,
  owner,
  projectId,
  provider = "github",
  repo,
}: RepositoryEngagementActionsProps) {
  const [isStarred, setIsStarred] = useState<boolean | null>(
    provider === "gitlab" ? null : initialIsStarred
  )
  const [starCount, setStarCount] = useState(initialStarCount)
  const [forkCount, setForkCount] = useState(initialForkCount)
  const [isTogglingStar, setIsTogglingStar] = useState(false)
  const [isForking, setIsForking] = useState(false)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [forkName, setForkName] = useState(repo)

  useEffect(() => {
    if (provider !== "gitlab" || !projectId) return
    const controller = new AbortController()
    fetch(`/api/repository-actions?projectId=${projectId}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Star status unavailable")
        const result = (await response.json()) as { starred: boolean }
        setIsStarred(result.starred)
      })
      .catch(() => {
        if (!controller.signal.aborted)
          toast.error("Could not load GitLab star status. Reload to retry.")
      })
    return () => controller.abort()
  }, [provider, projectId])

  const showActionError = (error?: string) => {
    if (error === "reauthorize_gitlab") {
      toast.error(
        "Sign in again and grant GitLab API read/write access to star and fork.",
        {
          action: {
            label: "Sign in",
            onClick: () => {
              window.location.href = "/api/auth/gitlab/login?access=write"
            },
          },
          duration: 10000,
        }
      )
    } else toast.error("Could not complete the repository action")
  }

  const handleStarToggle = async () => {
    if (isTogglingStar || isStarred === null) return

    const nextStarred = !isStarred
    setIsTogglingStar(true)
    setIsStarred(nextStarred)
    setStarCount((current) => current + (nextStarred ? 1 : -1))

    try {
      const response = await fetch("/api/repository-actions", {
        body: JSON.stringify({
          action: nextStarred ? "star" : "unstar",
          owner,
          repo,
          projectId,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      })

      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        setIsStarred(!nextStarred)
        setStarCount((current) => current + (nextStarred ? -1 : 1))
        showActionError(result.error)
      } else {
        if (typeof result.starCount === "number") setStarCount(result.starCount)
        else if (result.changed === false)
          setStarCount((current) => current + (nextStarred ? -1 : 1))
        toast.success(
          nextStarred ? "Repository starred" : "Repository unstarred"
        )
      }
    } catch {
      setIsStarred(!nextStarred)
      setStarCount((current) => current + (nextStarred ? -1 : 1))
      showActionError()
    } finally {
      setIsTogglingStar(false)
    }
  }

  const handleFork = () => {
    setForkName(repo)
    setIsDialogOpen(true)
  }

  const handleForkSubmit = async () => {
    if (isForking) return

    setIsForking(true)
    setIsDialogOpen(false)

    try {
      const response = await fetch("/api/repository-actions", {
        body: JSON.stringify({
          action: "fork",
          owner,
          repo,
          forkName,
          projectId,
        }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      })

      if (response.ok) {
        setForkCount((current) => current + 1)
        toast.success(
          `Fork started on ${provider === "gitlab" ? "GitLab" : "GitHub"}`
        )
      } else {
        const result = await response.json().catch(() => ({}))
        showActionError(result.error)
      }
    } catch {
      showActionError()
    } finally {
      setIsForking(false)
    }
  }

  const handleCloneCopy = async () => {
    try {
      const repositoryCloneUrl =
        cloneUrl ?? `${window.location.origin}/${owner}/${repo}.git`
      await navigator.clipboard.writeText(`git clone ${repositoryCloneUrl}`)
      toast.success("Clone command copied")
    } catch {
      toast.error("Could not copy clone command")
    }
  }

  return (
    <>
      {compact ? (
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={[
              "rounded-full px-2 text-sm",
              isStarred ? "text-yellow-500" : "text-muted-foreground",
            ].join(" ")}
            onClick={handleStarToggle}
            disabled={isTogglingStar || isStarred === null}
            aria-label={isStarred ? "Unstar repository" : "Star repository"}
            aria-pressed={isStarred ?? false}
            data-repo-action-star
          >
            <Star className={isStarred ? "fill-current" : undefined} />
            <span className="tabular-nums">{starCount}</span>
          </Button>

          {canFork ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full px-2 text-sm text-muted-foreground"
              disabled={isForking}
              onClick={handleFork}
              aria-label="Fork repository"
              data-repo-action-fork
            >
              <GitFork />
              <span className="tabular-nums">{forkCount}</span>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full px-2 text-sm text-muted-foreground"
            onClick={handleCloneCopy}
            data-repo-action-clone
          >
            <Copy />
          </Button>
        </div>
      ) : (
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <Button
            type="button"
            variant={isStarred ? "secondary" : "outline"}
            className="w-full justify-center rounded-xl border-border sm:w-auto"
            onClick={handleStarToggle}
            disabled={isTogglingStar || isStarred === null}
            aria-label={isStarred ? "Unstar repository" : "Star repository"}
            aria-pressed={isStarred ?? false}
            data-repo-action-star
          >
            <Star className={isStarred ? "fill-current" : undefined} />
            <span className="text-muted-foreground">{starCount}</span>
          </Button>

          {canFork ? (
            <Button
              type="button"
              variant="outline"
              className="hidden rounded-xl sm:inline-flex"
              disabled={isForking}
              onClick={handleFork}
              data-repo-action-fork
            >
              <GitFork />
              <span className="text-muted-foreground">{forkCount}</span>
            </Button>
          ) : null}
        </div>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Fork repository</DialogTitle>
            <DialogDescription>
              Enter a name for the forked repository.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={forkName}
            onChange={(e) => setForkName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                handleForkSubmit()
              }
            }}
            placeholder="Repository name"
            autoFocus
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleForkSubmit} disabled={!forkName.trim()}>
              Fork
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
