"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { ArmchairIcon, Loader2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { apiFetch } from "@/lib/api"
import { getTotalSeatCount } from "@/lib/floorplan"
import type { SeatingPlan } from "@/lib/types"

interface SeatingPlanPickerProps {
  onApply: (plan: SeatingPlan) => Promise<void>
  /** Ask before replacing tables that already exist. */
  confirm?: boolean
}

/** Lists the saved seating plans of the settings. Renders nothing if there are none. */
export function SeatingPlanPicker({ onApply, confirm = false }: SeatingPlanPickerProps) {
  const t = useTranslations("floorplan.setup")
  const ts = useTranslations("settings")
  const tc = useTranslations("common")
  const [plans, setPlans] = useState<SeatingPlan[]>([])
  const [pending, setPending] = useState<SeatingPlan | null>(null)
  const [applying, setApplying] = useState<string | null>(null)

  useEffect(() => {
    apiFetch<SeatingPlan[]>("/seating-plans")
      .then((all) => setPlans(all.filter((p) => p.layout.tables.length > 0)))
      .catch(() => setPlans([]))
  }, [])

  async function apply(plan: SeatingPlan) {
    setApplying(plan.id)
    try {
      await onApply(plan)
    } catch {
      // the page already showed the error
    } finally {
      setApplying(null)
    }
  }

  if (plans.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("planTitle")}</CardTitle>
        <CardDescription>{t("planDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {plans.map((plan) => (
          <Button
            key={plan.id}
            variant="outline"
            className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal text-left"
            disabled={applying !== null}
            onClick={() => (confirm ? setPending(plan) : apply(plan))}
          >
            {applying === plan.id ? <Loader2Icon className="animate-spin" /> : <ArmchairIcon />}
            <span className="min-w-0">
              <span className="block truncate font-medium">{plan.name}</span>
              <span className="block text-xs text-muted-foreground">
                {ts("planSummary", {
                  tables: plan.layout.tables.length,
                  chairs: plan.layout.tables.reduce((n, table) => n + getTotalSeatCount(table), 0),
                })}
              </span>
            </span>
          </Button>
        ))}
      </CardContent>

      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("planConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("planConfirmDescription", { name: pending?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) apply(pending)
                setPending(null)
              }}
            >
              {t("planApply")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
