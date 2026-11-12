import { describe, expect, it } from "vitest"
import { mapGitLabEvents, type GitLabEvent } from "@/lib/gitlab"

const projects = new Map([
  [
    7,
    {
      id: 7,
      path_with_namespace: "eshayat/xenon",
      web_url: "https://gitlab.com/eshayat/xenon",
    },
  ],
])

function pushEvent(overrides: Partial<GitLabEvent> = {}): GitLabEvent {
  return {
    id: 1,
    project_id: 7,
    action_name: "pushed",
    created_at: "2026-11-09T10:00:00.000Z",
    push_data: {
      commit_count: 1,
      ref: "main",
      commit_to: "abc123",
      commit_title: "Fix the thing",
    },
    ...overrides,
  }
}

describe("mapGitLabEvents", () => {
  it("maps push events to commits linking the pushed SHA", () => {
    const [item] = mapGitLabEvents([pushEvent()], projects)
    expect(item).toMatchObject({
      category: "Commits",
      title: "Fix the thing",
      url: "https://gitlab.com/eshayat/xenon/-/commit/abc123",
      internalUrl: expect.stringMatching(/^\/eshayat\/xenon\?tab=commits/),
      repoName: "eshayat/xenon",
    })
  })

  it("maps bulk pushes without SHAs to the branch commits list", () => {
    const [item] = mapGitLabEvents(
      [
        pushEvent({
          push_data: { commit_count: 0, ref: null, commit_to: null },
        }),
      ],
      projects
    )
    expect(item).toMatchObject({
      category: "Commits",
      title: "Pushed to repository",
      url: "https://gitlab.com/eshayat/xenon/-/commits",
    })
  })

  it("maps issue events with open and closed status", () => {
    const open = mapGitLabEvents(
      [
        pushEvent({
          id: 2,
          action_name: "opened",
          target_type: "Issue",
          target_iid: 12,
          target_title: "Login is broken",
          push_data: null,
        }),
      ],
      projects
    )[0]
    expect(open).toMatchObject({
      category: "Issues",
      status: "open",
      title: "Login is broken",
      url: "https://gitlab.com/eshayat/xenon/-/issues/12",
    })

    const closed = mapGitLabEvents(
      [
        pushEvent({
          id: 3,
          action_name: "closed",
          target_type: "Issue",
          target_iid: 12,
          target_title: "Login is broken",
          push_data: null,
        }),
      ],
      projects
    )[0]
    expect(closed.status).toBe("closed")
  })

  it("maps comments to discussions using the noteable URL", () => {
    const [item] = mapGitLabEvents(
      [
        pushEvent({
          id: 4,
          action_name: "commented on",
          target_type: "Note",
          target_iid: 55,
          target_title: null,
          push_data: null,
          note: {
            body: "Looks good to me",
            noteable_type: "MergeRequest",
            noteable_iid: 31,
          },
        }),
      ],
      projects
    )
    expect(item).toMatchObject({
      category: "Discussions",
      title: "Looks good to me",
      url: "https://gitlab.com/eshayat/xenon/-/merge_requests/31",
    })
  })

  it("maps merge requests with merged status", () => {
    const [item] = mapGitLabEvents(
      [
        pushEvent({
          id: 5,
          action_name: "merged",
          target_type: "MergeRequest",
          target_iid: 31,
          target_title: "Add dashboard",
          push_data: null,
        }),
      ],
      projects
    )
    expect(item).toMatchObject({
      category: "Pull Requests",
      status: "merged",
      title: "Add dashboard",
      url: "https://gitlab.com/eshayat/xenon/-/merge_requests/31",
    })
  })

  it("sorts newest first and skips unmapped events", () => {
    const items = mapGitLabEvents(
      [
        pushEvent({ id: 10, created_at: "2026-11-01T10:00:00.000Z" }),
        pushEvent({
          id: 11,
          created_at: "2026-11-08T10:00:00.000Z",
          action_name: "joined",
          target_type: null,
          push_data: null,
        }),
        pushEvent({ id: 12, created_at: "2026-11-05T10:00:00.000Z" }),
      ],
      projects
    )
    expect(items.map((item) => item.id)).toEqual([
      "gitlab-event-12",
      "gitlab-event-10",
    ])
  })

  it("skips events whose project cannot be resolved", () => {
    expect(mapGitLabEvents([pushEvent({ project_id: 99 })], projects)).toEqual(
      []
    )
  })
})
