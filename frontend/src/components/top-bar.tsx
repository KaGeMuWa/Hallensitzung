"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import {
  UserIcon,
  LogOutIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react"
import { Logo } from "@/components/logo"
import { apiFetch } from "@/lib/api"
import { useSession, signOut } from "@/lib/auth"
import type { Event } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

/** Name and date of an event, in place of the app name. */
function EventTitle({ eventId }: { eventId: string }) {
  const locale = useLocale()
  const [event, setEvent] = useState<Event | null>(null)

  useEffect(() => {
    let current = true
    apiFetch<Event>(`/events/${eventId}`)
      .then((loaded) => current && setEvent(loaded))
      .catch(() => {}) // the page itself reports loading errors
    return () => {
      current = false
    }
  }, [eventId])

  if (!event) return null
  return (
    <span className="min-w-0">
      <span className="block truncate font-heading font-semibold leading-tight">{event.name}</span>
      {event.event_date && (
        <span className="block truncate text-xs text-muted-foreground">
          {new Date(event.event_date).toLocaleDateString(locale, {
            weekday: "short",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
        </span>
      )}
    </span>
  )
}

export function TopBar() {
  const router = useRouter()
  // The planner shows its event up here and keeps the bar visible while scrolling
  const plannerEventId = usePathname().match(/^\/events\/([^/]+)\/planner/)?.[1]
  const { data: session } = useSession()
  const t = useTranslations("nav")

  const user = session?.user
  const role = (user as { role?: string } | undefined)?.role

  async function handleSignOut() {
    const { clearTokenCache } = await import("@/lib/api")
    clearTokenCache()
    await signOut()
    router.replace("/login")
  }

  return (
    <header
      className={cn(
        "flex h-(--top-bar-height) shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-4",
        plannerEventId && "sticky top-0 z-30"
      )}
    >
      <Link href="/events" className="flex min-h-11 min-w-0 items-center gap-3">
        <Logo className="h-9 shrink-0" />
        {plannerEventId ? (
          <EventTitle key={plannerEventId} eventId={plannerEventId} />
        ) : (
          <span className="truncate font-heading font-semibold">{t("title")}</span>
        )}
      </Link>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon" className="rounded-full" />
          }
        >
          <UserIcon className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {user && (
            <div className="px-2 py-1.5">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push("/profile")}>
            <UserIcon />
            <span>{t("profile")}</span>
          </DropdownMenuItem>
          {role === "admin" && (
            <>
              <DropdownMenuItem onClick={() => router.push("/settings")}>
                <SettingsIcon />
                <span>{t("settings")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push("/admin")}>
                <UsersIcon />
                <span>{t("admin")}</span>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleSignOut}>
            <LogOutIcon />
            <span>{t("signOut")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
