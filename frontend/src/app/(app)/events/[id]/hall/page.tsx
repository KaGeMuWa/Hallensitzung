"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { Loader2Icon, MonitorIcon } from "lucide-react"
import { toast } from "sonner"
import { buttonVariants } from "@/components/ui/button"
import { GuestPlacement } from "@/components/planner/guest-placement"
import { HallSeating } from "@/components/planner/hall-seating"
import { apiFetch } from "@/lib/api"
import type { Settings } from "@/lib/types"

/** The planner drawn as the hall: same functions, but the tables stand where they are in the plan. */
export default function HallPage() {
  const params = useParams<{ id: string }>()
  const t = useTranslations("hallView")
  const te = useTranslations("errors")
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    apiFetch<Settings>("/settings")
      .then(setSettings)
      .catch(() => toast.error(te("loadFailed")))
  }, [te])

  return (
    <>
      <h1 className="sr-only">{t("title")}</h1>

      <div className="flex flex-col items-center gap-4 px-6 py-16 text-center large-screen:hidden">
        <MonitorIcon className="size-10 text-muted-foreground" />
        <p className="max-w-sm text-muted-foreground">{t("tooSmall")}</p>
        <Link href={`/events/${params.id}/planner`} className={buttonVariants({ className: "min-h-11" })}>
          {t("toPlanner")}
        </Link>
      </div>

      <div className="hidden large-screen:block">
        {settings ? (
          <GuestPlacement view="hall">
            {(board) => <HallSeating board={board} settings={settings} />}
          </GuestPlacement>
        ) : (
          <div className="flex justify-center py-24">
            <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
    </>
  )
}
