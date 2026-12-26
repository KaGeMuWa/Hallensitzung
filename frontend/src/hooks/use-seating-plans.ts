"use client"

import { useEffect, useState } from "react"
import { apiFetch } from "@/lib/api"
import type { SeatingPlan } from "@/lib/types"

/** The saved seating plans that events can use, null while loading. Plans without tables are left out. */
export function useSeatingPlans() {
  const [plans, setPlans] = useState<SeatingPlan[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    apiFetch<SeatingPlan[]>("/seating-plans")
      .then((all) => setPlans(all.filter((plan) => plan.layout.tables.length > 0)))
      .catch(() => setError(true))
  }, [])

  return { plans, error }
}
