import BrowserContextMenu from "@/components/BrowserContextMenu"
import Navbar from "@/components/Navbar"
import ProfileShowcase from "@/components/ProfileShowcase"
import type { GitLabProfilePageData } from "@/lib/gitlab-repository"

export default function GitLabProfileView({
  data,
}: {
  data: GitLabProfilePageData
}) {
  return (
    <BrowserContextMenu triggerClassName="block min-h-screen w-full">
      <div className="min-h-screen bg-background text-foreground">
        <Navbar initialUnreadNotifications={[]} />
        <main className="mx-auto w-full max-w-480 px-3 pt-24 pb-3 md:px-4 md:pb-4">
          <ProfileShowcase
            contributions={[]}
            profile={data.profile}
            repositories={data.repositories}
            starredRepositories={data.starredRepositories}
            today={new Date().toISOString().slice(0, 10)}
          />
        </main>
      </div>
    </BrowserContextMenu>
  )
}
