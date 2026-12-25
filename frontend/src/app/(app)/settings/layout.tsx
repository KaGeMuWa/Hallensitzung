"use client"

import { Loader2Icon } from "lucide-react"
import { useRequireRole } from "@/hooks/use-require-role"

const ROLES = ["admin"]

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { allowed } = useRequireRole(ROLES)

  if (!allowed) {
    return (
      <div className="flex justify-center py-24">
        <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  return children
}
