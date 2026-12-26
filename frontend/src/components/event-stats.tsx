"use client"

import { useTranslations } from "next-intl"
import type { Person } from "@/lib/types"

interface EventStatsProps {
  persons: Person[]
  /** Number of chairs, null if the event has no seating plan yet */
  chairs: number | null
  /** Shown at the end of the row */
  children?: React.ReactNode
}

/** Key figures of an event, for the row below the top bar. */
export function EventStats({ persons, chairs, children }: EventStatsProps) {
  const t = useTranslations("planner")
  const seated = persons.filter((p) => p.table_ref && p.seat_ref).length
  // Guests without a seat still need one, so this is negative if chairs are missing
  const free = chairs === null ? null : chairs - persons.length

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border bg-background px-4 py-2">
      <dl className="flex min-w-0 flex-1 gap-3 sm:gap-8">
        <Stat label={t("guestsTotal")} value={persons.length} />
        <Stat label={t("guestsSeated")} value={seated} />
        <Stat label={t("freeSeats")} value={free} />
      </dl>
      {children}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd
        className={`text-lg font-semibold leading-tight tabular-nums ${value !== null && value < 0 ? "text-destructive" : ""}`}
      >
        {value ?? "–"}
      </dd>
    </div>
  )
}
