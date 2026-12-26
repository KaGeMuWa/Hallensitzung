"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { ArrowLeftIcon, Loader2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useSeatingPlans } from "@/hooks/use-seating-plans"
import { apiFetch } from "@/lib/api"
import { toast } from "sonner"
import type { Event } from "@/lib/types"

export default function NewEventPage() {
  const router = useRouter()
  const t = useTranslations("events")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const tf = useTranslations("floorplan.setup")
  const [loading, setLoading] = useState(false)
  const { plans, error: plansFailed } = useSeatingPlans()
  const [planId, setPlanId] = useState<string | null>(null)
  const planItems = [
    { value: null, label: tf("planLater") },
    ...(plans ?? []).map((plan) => ({ value: plan.id, label: plan.name })),
  ]

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)

    const form = new FormData(e.currentTarget)

    try {
      const event = await apiFetch<Event>("/events", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"),
          event_date: form.get("date") || "",
          description: form.get("description") || "",
          seating_plan_id: planId,
        }),
      })
      toast.success(t("eventCreated"))
      router.push(`/events/${event.id}`)
    } catch (err: any) {
      toast.error(err.message ?? te("createFailed"))
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" render={<Link href="/events" />}>
          <ArrowLeftIcon />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("newEventTitle")}
          </h1>
          <p className="text-muted-foreground">
            {t("newEventSubtitle")}
          </p>
        </div>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("details")}</CardTitle>
          <CardDescription>
            {t("detailsDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">{t("eventName")}</Label>
              <Input
                id="name"
                name="name"
                placeholder={t("namePlaceholder")}
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">{t("eventDate")}</Label>
              <Input
                id="date"
                name="date"
                type="date"
                required
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">{t("descriptionOptional")}</Label>
              <Textarea
                id="description"
                name="description"
                placeholder={t("descriptionPlaceholder")}
                rows={3}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="seating-plan">{tf("planLabel")}</Label>
              <Select
                items={planItems}
                value={planId}
                onValueChange={setPlanId}
                disabled={loading || !plans?.length}
              >
                <SelectTrigger id="seating-plan" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {planItems.map((item) => (
                    <SelectItem key={item.value ?? "none"} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">
                {plansFailed ? te("loadFailed") : tf(plans?.length === 0 ? "noPlans" : "planHint")}
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <Button type="submit" disabled={loading}>
                {loading && <Loader2Icon className="animate-spin" />}
                {tc("create")}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.back()}
                disabled={loading}
              >
                {tc("cancel")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
