"use client"

import type { ReactNode } from "react"
import { useTranslations } from "next-intl"
import type { FurnishedHall, HallOpening } from "@/lib/floorplan/hall"

const MARGIN = 70
const EXIT_COLOR = "var(--plan-exit)"

interface HallPlanProps {
  hall: FurnishedHall
  className?: string
  /** SVG content drawn on top of the hall, in centimetres. */
  children?: ReactNode
}

/** The part of the plane that HallPlan shows, in centimetres. */
export function hallBounds(hall: FurnishedHall) {
  const right = Math.max(...hall.stage.map((p) => p.x))
  return {
    x: -MARGIN,
    y: -MARGIN,
    width: right + 2 * MARGIN,
    height: hall.height + 2 * MARGIN,
  }
}

/** Top-down view of the empty hall. One SVG unit equals one centimetre. */
export function HallPlan({ hall, className, children }: HallPlanProps) {
  const t = useTranslations("floorplan.hall")
  const right = Math.max(...hall.stage.map((p) => p.x))
  const stageLeft = Math.min(...hall.stage.map((p) => p.x))
  const bounds = hallBounds(hall)
  const stairs = hall.stageStairs
  const centerStairs = hall.centerStairs

  return (
    <svg
      viewBox={`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`}
      className={className}
      role="group"
      aria-label={t("title")}
    >
      <rect width={hall.width} height={hall.height} fill="var(--card)" />

      <polygon
        points={hall.stage.map((p) => `${p.x},${p.y}`).join(" ")}
        fill="var(--accent)"
        stroke="var(--muted-foreground)"
        strokeWidth={4}
      />
      <text
        x={(stageLeft + right) / 2}
        y={hall.height / 2}
        fontSize={64}
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--muted-foreground)"
      >
        {t("stage")}
      </text>

      <g stroke="var(--muted-foreground)" strokeWidth={3}>
        <rect x={stairs.x} y={stairs.y} width={stairs.width} height={stairs.height} fill="var(--card)" />
        {Array.from({ length: stairs.steps - 1 }, (_, i) => {
          const y = stairs.y + ((i + 1) * stairs.height) / stairs.steps
          return <line key={i} x1={stairs.x} x2={stairs.x + stairs.width} y1={y} y2={y} />
        })}
        <rect
          x={centerStairs.x}
          y={centerStairs.y}
          width={centerStairs.width}
          height={centerStairs.height}
          fill="var(--accent)"
        />
        {Array.from({ length: centerStairs.steps - 1 }, (_, i) => {
          const x = centerStairs.x + ((i + 1) * centerStairs.width) / centerStairs.steps
          return (
            <line key={i} x1={x} x2={x} y1={centerStairs.y} y2={centerStairs.y + centerStairs.height} />
          )
        })}
      </g>

      {hall.openings.map((o) => (
        <Opening key={o.id} opening={o} hall={hall} exitLabel={t("exit")} />
      ))}

      <g fill="var(--foreground)">
        {[...hall.walls, ...hall.columns].map((r) => (
          <rect key={`${r.x}:${r.y}`} x={r.x} y={r.y} width={r.width} height={r.height} />
        ))}
      </g>

      {children}
    </svg>
  )
}

function Opening({
  opening,
  hall,
  exitLabel,
}: {
  opening: HallOpening
  hall: FurnishedHall
  exitLabel: string
}) {
  const { kind, side, from, to } = opening
  const mid = (from + to) / 2

  if (side === "left") {
    return (
      <line x1={-15} x2={-15} y1={from} y2={to} stroke="var(--muted-foreground)" strokeWidth={6} strokeDasharray="16 12" />
    )
  }

  // Distance from the wall towards the inside of the hall
  const inward = side === "top" ? 1 : -1
  const wall = side === "top" ? 0 : hall.height
  const lineY = wall - inward * 15

  if (kind !== "exit") {
    return (
      <line
        x1={from}
        x2={to}
        y1={lineY}
        y2={lineY}
        stroke="var(--muted-foreground)"
        strokeWidth={kind === "window" ? 10 : 6}
        strokeDasharray={kind === "window" ? undefined : "30 16"}
      />
    )
  }

  const tip = wall + inward * 12
  const base = wall + inward * 48
  // Keep the label clear of the side walls
  const labelX = Math.min(Math.max(mid, 110), hall.width - 110)
  return (
    <g fill={EXIT_COLOR}>
      <rect x={from} y={lineY - 8} width={to - from} height={16} />
      <polygon points={`${mid},${tip} ${mid - 32},${base} ${mid + 32},${base}`} />
      <text x={labelX} y={wall + inward * 78} fontSize={36} textAnchor="middle" dominantBaseline="central">
        {exitLabel}
      </text>
    </g>
  )
}
