"use client"

import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { Loader2Icon } from "lucide-react"
import { SeatingPlanEditor } from "@/components/floorplan/seating-plan-editor"
import { apiFetch } from "@/lib/api"
import type { SeatingPlan, Settings } from "@/lib/types"

export default function SeatingPlanPage() {
  const { planId } = useParams<{ planId: string }>()
  const t = useTranslations("planEditor")
  const te = useTranslations("errors")
  const [data, setData] = useState<{ plan: SeatingPlan; settings: Settings } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      apiFetch<SeatingPlan>(`/seating-plans/${planId}`),
      apiFetch<Settings>("/settings"),
    ])
      .then(([plan, settings]) => setData({ plan, settings }))
      .catch((err) => setError(err.status === 404 ? t("notFound") : te("loadFailed")))
  }, [planId, t, te])

  if (error) return <p className="p-8 text-center text-muted-foreground">{error}</p>
  if (!data) {
    return (
      <div className="flex justify-center py-24">
        <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  return <SeatingPlanEditor plan={data.plan} settings={data.settings} />
}
