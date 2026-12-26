"use client"

import { useState } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { ArmchairIcon, Loader2Icon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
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
import { useSession } from "@/lib/auth"
import { getTotalSeatCount } from "@/lib/floorplan"
import { useSeatingPlans } from "@/hooks/use-seating-plans"
import type { SeatingPlan } from "@/lib/types"

interface SeatingPlanPickerProps {
  eventId: string
  /** The plan the event uses now. */
  currentPlanId?: string
  /** Ask before replacing tables that already exist. */
  confirm?: boolean
  onApplied: () => void
}

/** Lets the user choose which saved seating plan the event uses. */
export function SeatingPlanPicker({
  eventId,
  currentPlanId,
  confirm = false,
  onApplied,
}: SeatingPlanPickerProps) {
  const t = useTranslations("floorplan.setup")
  const ts = useTranslations("settings")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === "admin"
  const { plans, error } = useSeatingPlans()
  const [pending, setPending] = useState<SeatingPlan | null>(null)
  const [applying, setApplying] = useState<string | null>(null)

  async function apply(plan: SeatingPlan) {
    setApplying(plan.id)
    try {
      const { unseated } = await apiFetch<{ unseated: number }>(
        `/events/${eventId}/seating-plan`,
        { method: "PUT", body: JSON.stringify({ seating_plan_id: plan.id }) }
      )
      toast.success(t("planApplied", { name: plan.name }))
      if (unseated > 0) toast.warning(t("planUnseated", { count: unseated }))
      onApplied()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : te("saveFailed"))
    } finally {
      setApplying(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("planTitle")}</CardTitle>
        <CardDescription>{t("planDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {error && <p className="text-sm text-destructive">{te("loadFailed")}</p>}
        {!plans && !error && <Loader2Icon className="mx-auto animate-spin text-muted-foreground" />}
        {plans?.length === 0 && (
          <>
            <p className="text-sm text-muted-foreground">
              {t(isAdmin ? "noPlansAdmin" : "noPlans")}
            </p>
            {isAdmin && (
              <Button variant="outline" render={<Link href="/settings" />}>
                {t("openSettings")}
              </Button>
            )}
          </>
        )}
        {plans?.map((plan) => (
          <Button
            key={plan.id}
            variant="outline"
            className="h-auto min-h-14 w-full justify-start gap-3 whitespace-normal text-left"
            disabled={applying !== null}
            onClick={() => (confirm ? setPending(plan) : apply(plan))}
          >
            {applying === plan.id ? <Loader2Icon className="animate-spin" /> : <ArmchairIcon />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{plan.name}</span>
              <span className="block text-xs text-muted-foreground">
                {ts("planSummary", {
                  tables: plan.layout.tables.length,
                  chairs: plan.layout.tables.reduce((n, table) => n + getTotalSeatCount(table), 0),
                })}
              </span>
            </span>
            {plan.id === currentPlanId && <Badge variant="secondary">{t("planCurrent")}</Badge>}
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
