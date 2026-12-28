"use client"

import { useTranslations } from "next-intl"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { GuestLabel, boxStyle, readable } from "@/components/planner/seat-drawing"
import { computeSeatsForTable, getTotalSeatCount } from "@/lib/floorplan"
import { relativeRotation } from "@/lib/floorplan/neighbors"
import type { FloorPlanTable, Person } from "@/lib/types"

const SEAT_SIZE = 28
const MAX_WIDTH = 260

export const tableCardId = (tableId: string) => `table-card-${tableId}`

interface NeighborTableProps {
  side: "left" | "right"
  /** The table whose neighbor is shown */
  table: FloorPlanTable
  neighbor: FloorPlanTable
  seatPersonMap: Map<string, Person>
}

function useNeighborLabel({ side, neighbor, seatPersonMap }: Omit<NeighborTableProps, "table">) {
  const t = useTranslations("planner")
  const seats = getTotalSeatCount(neighbor)
  const seated = computeSeatsForTable(neighbor).filter((s) =>
    seatPersonMap.has(`${neighbor.id}:${s.seatRef}`)
  ).length
  return {
    seats,
    seated,
    label: t(side === "left" ? "tableLeft" : "tableRight", { table: neighbor.label, seated, seats }),
  }
}

function showCard(tableId: string) {
  document.getElementById(tableCardId(tableId))?.scrollIntoView({ behavior: "smooth", block: "start" })
}

/** Small picture of the table next to the planned one. It only informs: a click goes to that table. */
export function NeighborTable({ side, table, neighbor, seatPersonMap }: NeighborTableProps) {
  const { seated, seats: seatCount, label } = useNeighborLabel({ side, neighbor, seatPersonMap })

  // Drawn in units of one chair; the table keeps its proportions
  const { edges, width, height } = neighbor
  const chair = Math.min(
    width / Math.max(1, edges.top.seatCount, edges.bottom.seatCount),
    height / Math.max(1, edges.left.seatCount, edges.right.seatCount),
    50
  )
  const turned = { ...neighbor, x: 0, y: 0, rotation: relativeRotation(table, neighbor) }
  const seats = computeSeatsForTable(turned, chair / 2 + 3)
  const top = readable(width, height, turned.rotation)

  // Space that the turned table takes with its chairs
  const angle = (turned.rotation * Math.PI) / 180
  const corner = {
    x: (Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle))) / 2,
    y: (Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))) / 2,
  }
  const reach = seats.reduce(
    (r, s) => ({
      x: Math.max(r.x, Math.abs(s.x) + chair / 2),
      y: Math.max(r.y, Math.abs(s.y) + chair / 2),
    }),
    corner
  )
  const scale = Math.min(SEAT_SIZE / chair, MAX_WIDTH / (2 * reach.x))
  const size = chair * 0.92

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="block shrink-0 cursor-pointer rounded-lg p-1.5 opacity-75 transition-opacity hover:opacity-100 focus-visible:opacity-100"
      onClick={() => showCard(neighbor.id)}
    >
      <span
        className="relative block"
        style={{ width: 2 * reach.x * scale, height: 2 * reach.y * scale }}
      >
        <span className="absolute top-1/2 left-1/2">
          {seats.map((seat) => {
            const person = seatPersonMap.get(`${neighbor.id}:${seat.seatRef}`)
            return (
              <span
                key={seat.id}
                title={person?.name}
                className={`absolute flex items-center justify-center overflow-hidden rounded-[4px] border ${
                  person?.honorary
                    ? "border-honorary/60 bg-honorary/30 font-medium text-foreground"
                    : person
                    ? "border-primary/40 bg-primary/20 font-medium text-foreground"
                    : "border-dashed border-border text-muted-foreground"
                }`}
                style={boxStyle(seat, readable(size, size, turned.rotation), scale)}
              >
                {person ? (
                  <GuestLabel name={person.name} width={size * scale} height={size * scale} />
                ) : (
                  <span className="text-[9px] tabular-nums">{seat.label}</span>
                )}
              </span>
            )
          })}
          <span
            className="absolute flex flex-wrap content-center items-center justify-center gap-x-1 overflow-hidden rounded-[4px] border border-border bg-muted text-[11px] leading-tight text-muted-foreground"
            style={boxStyle({ x: 0, y: 0 }, top, scale)}
          >
            <span className="line-clamp-2 max-w-full text-center font-medium text-foreground">{neighbor.label}</span>
            <span className="tabular-nums">
              {seated}/{seatCount}
            </span>
          </span>
        </span>
      </span>
    </button>
  )
}

/** The neighbor as a line of text, where there is no space for the picture. */
export function NeighborLink({ side, neighbor, seatPersonMap }: Omit<NeighborTableProps, "table">) {
  const { seated, seats, label } = useNeighborLabel({ side, neighbor, seatPersonMap })

  return (
    <button
      type="button"
      aria-label={label}
      className={`flex min-h-11 min-w-0 items-center gap-1 text-xs text-muted-foreground ${
        side === "right" ? "ml-auto" : ""
      }`}
      onClick={() => showCard(neighbor.id)}
    >
      {side === "left" && <ChevronLeftIcon className="size-4 shrink-0" />}
      <span className="truncate">{neighbor.label}</span>
      <span className="tabular-nums">
        {seated}/{seats}
      </span>
      {side === "right" && <ChevronRightIcon className="size-4 shrink-0" />}
    </button>
  )
}
