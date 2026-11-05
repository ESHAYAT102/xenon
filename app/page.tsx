import { redirect } from "next/navigation"
import { getAuthenticatedUser } from "@/lib/session"

import BrowserContextMenu from "@/components/BrowserContextMenu"
import Navbar from "@/components/Navbar"
import HomeActivity from "@/components/HomeActivity"
import { LoginForm } from "@/components/login-form"
import TrendingFeed from "@/components/TrendingFeed"
import { getSessionUser } from "@/lib/session"

type HomePageProps = {
  searchParams: Promise<{ tab?: string; authError?: string }>
}

export default async function Page({ searchParams }: HomePageProps) {
  const params = await searchParams
  const account = await getAuthenticatedUser()
  if (account?.provider === "gitlab" && !params.authError) redirect("/gitlab")
  const user = await getSessionUser()

  return (
    <BrowserContextMenu triggerClassName="block min-h-screen w-full">
      <div className="min-h-screen bg-background text-foreground">
        <Navbar initialUnreadNotifications={[]} />
        <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 pt-24 pb-10 md:px-8">
          {user ? (
            <>
              <div className="space-y-6">
                <div className="space-y-2">
                  <h1 className="text-3xl font-semibold tracking-tight">
                    Your activity
                  </h1>
                </div>
                <HomeActivity />
              </div>

              <div className="space-y-6">
                <TrendingFeed />
              </div>
            </>
          ) : (
            <div className="flex min-h-[60vh] items-center justify-center">
              <div className="space-y-4">
                {params.authError && (
                  <p role="alert">
                    Sign in failed. Check the app configuration and try again.
                  </p>
                )}
                <LoginForm />
              </div>
            </div>
          )}
        </main>
      </div>
    </BrowserContextMenu>
  )
}
