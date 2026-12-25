"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { ArmchairIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
import { toast } from "sonner"
import type { SeatingPlan, Settings } from "@/lib/types"

type SettingsField = Exclude<keyof Settings, "updated_at" | "table_arrangement">

interface FieldConfig {
  name: SettingsField
  label: "length" | "width" | "count" | "depth" | "steps"
  min: number
  max: number
}

const COUNT = { label: "count", min: 0, max: 10000 } as const

// Same limits as in the backend
const SECTIONS: { key: "hall" | "stairs" | "tables" | "chairs"; fields: FieldConfig[] }[] = [
  {
    key: "hall",
    fields: [
      { name: "hall_length", label: "length", min: 500, max: 10000 },
      { name: "hall_width", label: "width", min: 500, max: 10000 },
    ],
  },
  {
    key: "stairs",
    fields: [
      { name: "stairs_width", label: "width", min: 50, max: 1000 },
      { name: "stairs_depth", label: "depth", min: 20, max: 500 },
      { name: "stairs_steps", label: "steps", min: 1, max: 20 },
    ],
  },
  {
    key: "tables",
    fields: [
      { name: "table_length", label: "length", min: 20, max: 500 },
      { name: "table_width", label: "width", min: 20, max: 500 },
      { name: "table_count", ...COUNT },
    ],
  },
  {
    key: "chairs",
    fields: [
      { name: "chair_length", label: "length", min: 20, max: 150 },
      { name: "chair_width", label: "width", min: 20, max: 150 },
      { name: "chair_count", ...COUNT },
    ],
  },
]

export default function SettingsPage() {
  const t = useTranslations("settings")

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <BasicSettingsCard />
      <SeatingPlansCard />
    </div>
  )
}

function BasicSettingsCard() {
  const t = useTranslations("settings")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    apiFetch<Settings>("/settings")
      .then(setSettings)
      .catch(() => toast.error(te("loadFailed")))
  }, [te])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    // Only the counts may be empty, the browser enforces the other fields
    const body: Record<string, unknown> = Object.fromEntries(
      SECTIONS.flatMap((s) => s.fields).map(({ name }) => {
        const value = form.get(name)
        return [name, value === "" ? null : Number(value)]
      })
    )
    body.table_arrangement = form.get("table_arrangement")
    setSaving(true)
    try {
      setSettings(
        await apiFetch<Settings>("/settings", { method: "PUT", body: JSON.stringify(body) })
      )
      toast.success(t("saved"))
    } catch {
      toast.error(te("saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("basics")}</CardTitle>
        <CardDescription>{t("basicsDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        {!settings ? (
          <Loader2Icon className="mx-auto size-6 animate-spin text-muted-foreground" />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {SECTIONS.map((section) => (
              <fieldset key={section.key} className="space-y-3">
                <legend className="font-semibold">{t(section.key)}</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {section.fields.map((field) => (
                    <div key={field.name} className="space-y-2">
                      <Label htmlFor={field.name}>{t(field.label)}</Label>
                      <Input
                        id={field.name}
                        name={field.name}
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={field.min}
                        max={field.max}
                        required={field.label !== "count"}
                        defaultValue={settings[field.name] ?? ""}
                        disabled={saving}
                        className="h-11 tabular-nums"
                      />
                    </div>
                  ))}
                </div>
                {section.key === "hall" && (
                  <p className="text-sm text-muted-foreground">{t("hallHint")}</p>
                )}
                {section.key === "stairs" && (
                  <p className="text-sm text-muted-foreground">{t("stairsHint")}</p>
                )}
                {section.key === "tables" && (
                  <div>
                    <p className="text-sm text-muted-foreground">{t("tablesHint")}</p>
                    {(["end_to_end", "side_by_side"] as const).map((arrangement) => (
                      <label key={arrangement} className="flex min-h-11 items-center gap-3 text-sm">
                        <input
                          type="radio"
                          name="table_arrangement"
                          value={arrangement}
                          defaultChecked={settings.table_arrangement === arrangement}
                          disabled={saving}
                          className="size-5 accent-primary"
                        />
                        {t(arrangement)}
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            <Button type="submit" className="h-11" disabled={saving}>
              {saving && <Loader2Icon className="animate-spin" />}
              {tc("save")}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

function SeatingPlansCard() {
  const t = useTranslations("settings")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const router = useRouter()
  const [plans, setPlans] = useState<SeatingPlan[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<SeatingPlan | null>(null)

  useEffect(() => {
    apiFetch<SeatingPlan[]>("/seating-plans")
      .then(setPlans)
      .catch(() => toast.error(te("loadFailed")))
  }, [te])

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = new FormData(e.currentTarget).get("name")
    setCreating(true)
    try {
      const plan = await apiFetch<SeatingPlan>("/seating-plans", {
        method: "POST",
        body: JSON.stringify({ name }),
      })
      router.push(`/settings/plans/${plan.id}`)
    } catch {
      toast.error(te("createFailed"))
      setCreating(false)
    }
  }

  async function handleDelete(plan: SeatingPlan) {
    setToDelete(null)
    try {
      await apiFetch(`/seating-plans/${plan.id}`, { method: "DELETE" })
      setPlans((prev) => prev?.filter((p) => p.id !== plan.id) ?? null)
      toast.success(t("planDeleted"))
    } catch {
      toast.error(te("deleteFailed"))
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("plans")}</CardTitle>
        <CardDescription>{t("plansDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!plans ? (
          <Loader2Icon className="mx-auto size-6 animate-spin text-muted-foreground" />
        ) : plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noPlans")}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {plans.map((plan) => (
              <li key={plan.id} className="flex items-center gap-2 pr-2">
                <Link
                  href={`/settings/plans/${plan.id}`}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 active:bg-accent"
                >
                  <ArmchairIcon className="size-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{plan.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t("planSummary", {
                        tables: plan.layout.tables.length,
                        chairs: plan.layout.tables.reduce((n, tb) => n + getTotalSeatCount(tb), 0),
                      })}
                    </span>
                  </span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label={`${tc("delete")}: ${plan.name}`}
                  onClick={() => setToDelete(plan)}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-2">
            <Label htmlFor="plan-name">{t("planName")}</Label>
            <Input
              id="plan-name"
              name="name"
              placeholder={t("planNamePlaceholder")}
              pattern=".*\S.*"
              maxLength={255}
              required
              disabled={creating}
              className="h-11"
            />
          </div>
          <Button type="submit" className="h-11" disabled={creating}>
            {creating ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
            {t("createPlan")}
          </Button>
        </form>
      </CardContent>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deletePlan")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deletePlanDescription", { name: toDelete?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => toDelete && handleDelete(toDelete)}
            >
              {tc("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
