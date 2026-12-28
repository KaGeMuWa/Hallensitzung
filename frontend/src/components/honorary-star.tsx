"use client"

import { useTranslations } from "next-intl"
import { StarIcon } from "lucide-react"
import { cn } from "@/lib/utils"

/** Marks a guest of honor next to the name. */
export function HonoraryStar({ className }: { className?: string }) {
  const t = useTranslations("guests")
  return (
    <StarIcon
      role="img"
      aria-label={t("honorary")}
      className={cn("size-3.5 shrink-0 fill-current text-honorary-text", className)}
    />
  )
}
