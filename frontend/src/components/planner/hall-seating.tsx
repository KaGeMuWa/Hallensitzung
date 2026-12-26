"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { ZoomInIcon, ZoomOutIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { HallPlan, hallBounds } from "@/components/floorplan/hall-plan"
import { MusicShape } from "@/components/floorplan/music-shape"
import {
  useSeat,
  useWaitingGuest,
  type PlacementBoard,
} from "@/components/planner/guest-placement"
import { computeSeatsForTable } from "@/lib/floorplan"
import { buildHall, type Point } from "@/lib/floorplan/hall"
import { CHAIR_GAP, withTableSize } from "@/lib/floorplan/plan"
import type { ComputedSeat, FloorPlanTable, Person, Settings } from "@/lib/types"

const ZOOM_STEP = 1.5
/** Width of a chair in pixels at the highest zoom */
const MAX_CHAIR_WIDTH = 64

interface HallSeatingProps {
  board: PlacementBoard
  settings: Settings
}

/** The hall with all tables to scale. Guests without a seat lie on the table they booked. */
export function HallSeating({ board, settings }: HallSeatingProps) {
  const t = useTranslations("hallView")
  const tEditor = useTranslations("planEditor")
  const { layout, waiting, seatPersonMap, isDragging, overSeatId, onSeatClick } = board

  const hall = useMemo(() => buildHall(settings), [settings])
  const tables = useMemo(() => withTableSize(layout.tables, settings), [layout.tables, settings])
  const bounds = hallBounds(hall)

  const frameRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pan = useRef<Point | null>(null)
  const [frame, setFrame] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const observer = new ResizeObserver(() =>
      setFrame({ width: el.clientWidth, height: el.clientHeight })
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Pixels per centimetre. Without zoom the whole hall fits on the screen.
  const fit = Math.min(frame.width / bounds.width, frame.height / bounds.height)
  const maxZoom = fit > 0 ? Math.max(1, MAX_CHAIR_WIDTH / (settings.chair_width * fit)) : 1
  const scale = fit * Math.min(zoom, maxZoom)

  // Zoom around the center of the visible part
  const previousScale = useRef(scale)
  useLayoutEffect(() => {
    const el = scrollRef.current
    const factor = previousScale.current > 0 ? scale / previousScale.current : 1
    previousScale.current = scale
    if (!el || factor === 1) return
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * factor - el.clientWidth / 2
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * factor - el.clientHeight / 2
  }, [scale])

  return (
    <div ref={frameRef} className="relative h-full overflow-hidden">
      <div
        ref={scrollRef}
        className="absolute inset-0 flex overflow-auto"
        // With the mouse, the plan can be moved by its empty parts. Touch screens scroll by themselves.
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || e.button !== 0) return
          if ((e.target as Element).closest("[role=button]")) return
          // A click on the scroll bar
          const box = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX - box.left > e.currentTarget.clientWidth ||
            e.clientY - box.top > e.currentTarget.clientHeight
          ) {
            return
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          pan.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!pan.current) return
          e.currentTarget.scrollLeft -= e.clientX - pan.current.x
          e.currentTarget.scrollTop -= e.clientY - pan.current.y
          pan.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={() => (pan.current = null)}
        onPointerCancel={() => (pan.current = null)}
      >
        {scale > 0 && (
          <div
            className="relative m-auto shrink-0 select-none"
            style={{ width: bounds.width * scale, height: bounds.height * scale }}
          >
            <HallPlan hall={hall} className="block size-full">
              {layout.music && <MusicShape music={layout.music} label={tEditor("music")} />}
            </HallPlan>
            {/* Origin of the hall coordinates */}
            <div className="absolute" style={{ left: -bounds.x * scale, top: -bounds.y * scale }}>
              {tables.map((table) => (
                <HallTable
                  key={table.id}
                  table={table}
                  settings={settings}
                  scale={scale}
                  waiting={waiting.get(table.id) ?? []}
                  seatPersonMap={seatPersonMap}
                  isDragging={isDragging}
                  overSeatId={overSeatId}
                  onSeatClick={(seat) => onSeatClick(table, seat)}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="absolute right-4 bottom-4 flex gap-2">
        <Button
          variant="outline"
          size="icon"
          className="size-11 bg-card shadow-md"
          aria-label={t("zoomOut")}
          disabled={zoom <= 1}
          onClick={() => setZoom(Math.max(1, Math.min(zoom, maxZoom) / ZOOM_STEP))}
        >
          <ZoomOutIcon />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="size-11 bg-card shadow-md"
          aria-label={t("zoomIn")}
          disabled={zoom >= maxZoom}
          onClick={() => setZoom(Math.min(maxZoom, zoom * ZOOM_STEP))}
        >
          <ZoomInIcon />
        </Button>
      </div>
    </div>
  )
}

// ── Boxes ─────────────────────────────────────────────────────

interface Box {
  width: number
  height: number
  angle: number
}

/** Turn a box so that text in it can be read: upright, or tilted by less than 90 degrees. */
function readable(width: number, height: number, rotation: number): Box {
  const angle = ((rotation % 180) + 180) % 180
  if (angle === 90) return { width: height, height: width, angle: 0 }
  return { width, height, angle: angle > 90 ? angle - 180 : angle }
}

function boxStyle(center: Point, box: Box, scale: number): React.CSSProperties {
  return {
    left: (center.x - box.width / 2) * scale,
    top: (center.y - box.height / 2) * scale,
    width: box.width * scale,
    height: box.height * scale,
    transform: box.angle ? `rotate(${box.angle}deg)` : undefined,
  }
}

// ── Table ─────────────────────────────────────────────────────

function HallTable({
  table,
  settings,
  scale,
  waiting,
  seatPersonMap,
  isDragging,
  overSeatId,
  onSeatClick,
}: {
  table: FloorPlanTable
  settings: Settings
  scale: number
  waiting: Person[]
  seatPersonMap: Map<string, Person>
  isDragging: boolean
  overSeatId: string | null
  onSeatClick: (seat: ComputedSeat) => void
}) {
  const { chair_length: chairLength, chair_width: chairWidth } = settings
  const seats = computeSeatsForTable(table, chairLength / 2 + CHAIR_GAP)
  const seated = seats.filter((s) => seatPersonMap.has(`${table.id}:${s.seatRef}`)).length
  const top = readable(table.width, table.height, table.rotation)

  // The name moves to the edge of the table if guests lie on it
  const nameBeside = top.width >= 3 * top.height
  const nameSize = nameBeside ? Math.min(100, top.width / 4) : top.width < 120 ? 56 : 30
  const hasWaiting = waiting.length > 0
  const room = nameBeside
    ? { width: top.width - nameSize, height: top.height }
    : { width: top.width, height: top.height - nameSize }

  return (
    <>
      {seats.map((seat) => {
        const turned = seat.edge === "left" || seat.edge === "right" ? 90 : 0
        const box = readable(chairWidth - 4, chairLength, table.rotation + turned)
        return (
          <HallSeat
            key={seat.id}
            table={table}
            seat={seat}
            person={seatPersonMap.get(`${table.id}:${seat.seatRef}`)}
            style={boxStyle(seat, box, scale)}
            width={box.width * scale}
            height={box.height * scale}
            isDragging={isDragging}
            isOver={overSeatId === `seat:${table.id}:${seat.seatRef}`}
            onClick={() => onSeatClick(seat)}
          />
        )
      })}

      <div
        className={`absolute flex overflow-hidden rounded-[2px] border border-muted-foreground bg-secondary ${
          nameBeside ? "flex-row" : "flex-col"
        }`}
        style={boxStyle(table, top, scale)}
      >
        <div
          className="flex shrink-0 flex-wrap content-center items-center justify-center gap-x-[0.4em] overflow-hidden px-px text-center leading-tight"
          style={{
            fontSize: Math.min(16, Math.min(26, top.width / 3.6) * scale),
            [nameBeside ? "width" : "height"]: hasWaiting ? nameSize * scale : "100%",
          }}
          title={table.label}
        >
          <span className={`max-w-full font-semibold ${hasWaiting ? "line-clamp-2" : "truncate"}`}>
            {table.label}
          </span>
          {/* No space for it next to the guests unless the plan is enlarged */}
          {(!hasWaiting || scale > 0.8) && (
            <span className="text-muted-foreground tabular-nums">
              {seated}/{seats.length}
            </span>
          )}
        </div>
        {hasWaiting && (
          <WaitingGuests guests={waiting} room={room} settings={settings} scale={scale} />
        )}
      </div>
    </>
  )
}

/** Guests lying on the table. They get smaller if there are many. */
function WaitingGuests({
  guests,
  room,
  settings,
  scale,
}: {
  guests: Person[]
  room: { width: number; height: number }
  settings: Settings
  scale: number
}) {
  // At most a little larger than a chair
  const maxWidth = settings.chair_width * 1.3
  const maxHeight = settings.chair_length
  let best = { columns: 1, width: 0, height: 0 }
  for (let columns = 1; columns <= guests.length; columns++) {
    const width = Math.min(maxWidth, room.width / columns)
    const height = Math.min(maxHeight, room.height / Math.ceil(guests.length / columns))
    if (Math.min(width, height * 1.3) > Math.min(best.width, best.height * 1.3)) {
      best = { columns, width, height }
    }
  }
  // The border of the table takes two pixels
  const width = best.width * scale - 2 / best.columns
  const height = best.height * scale - 2 / Math.ceil(guests.length / best.columns)

  return (
    <div
      className="grid min-h-0 min-w-0 flex-1 place-content-center"
      style={{ gridTemplateColumns: `repeat(${best.columns}, ${width}px)` }}
    >
      {guests.map((person) => (
        <WaitingGuest key={person.id} person={person} width={width} height={height} />
      ))}
    </div>
  )
}

function WaitingGuest({ person, width, height }: { person: Person; width: number; height: number }) {
  const { attributes, listeners, setNodeRef, isDragging } = useWaitingGuest(person)
  return (
    <div className={width < 12 ? "p-[0.5px]" : "p-px"} style={{ width, height }}>
      <div
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        aria-label={person.name}
        title={person.name}
        className={`flex size-full cursor-grab touch-manipulation items-center justify-center overflow-hidden rounded-[3px] bg-amber-400 font-medium text-black ${
          isDragging ? "opacity-30" : ""
        }`}
      >
        <GuestLabel name={person.name} width={width} height={height} />
      </div>
    </div>
  )
}

// ── Seat ──────────────────────────────────────────────────────

function HallSeat({
  table,
  seat,
  person,
  style,
  width,
  height,
  isDragging,
  isOver,
  onClick,
}: {
  table: FloorPlanTable
  seat: ComputedSeat
  person: Person | undefined
  style: React.CSSProperties
  width: number
  height: number
  isDragging: boolean
  isOver: boolean
  onClick: () => void
}) {
  const t = useTranslations("hallView")
  const { setNodeRef, dragProps, isSeatDragging } = useSeat(table.id, seat, person)
  const label = t("seat", {
    table: table.label,
    seat: seat.label,
    guest: person?.name ?? t("free"),
  })

  let look = "border-muted-foreground bg-background text-muted-foreground hover:bg-accent"
  if (person) look = "cursor-grab border-primary bg-primary text-primary-foreground"
  else if (isDragging) look = "border-primary bg-background text-muted-foreground"
  if (isOver && !isSeatDragging) {
    look = person
      ? "border-amber-400 bg-amber-400 text-black ring-2 ring-amber-400"
      : "border-primary bg-primary/40 text-foreground ring-2 ring-primary"
  }

  return (
    <div
      ref={setNodeRef}
      {...dragProps}
      role="button"
      tabIndex={0}
      aria-label={label}
      title={label}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onClick()
        }
      }}
      className={`absolute flex cursor-pointer touch-manipulation items-center justify-center overflow-hidden rounded-[3px] border font-medium ${look} ${
        isSeatDragging ? "opacity-30" : ""
      } ${isOver ? "z-10" : ""}`}
      style={style}
    >
      {person ? (
        <GuestLabel name={person.name} width={width} height={height} />
      ) : (
        <span className="tabular-nums" style={{ fontSize: Math.min(14, width * 0.45) }}>
          {seat.label}
        </span>
      )}
    </div>
  )
}

/** First name, or the initials if there is little space. Numbered guests keep their number. */
function GuestLabel({ name, width, height }: { name: string; width: number; height: number }) {
  const words = name.trim().split(/\s+/)
  const last = words.length > 1 ? words[words.length - 1] : ""
  const number = /^\d+$/.test(last) ? last : ""

  if (width >= 34 && height >= 26) {
    return (
      <span
        className="flex max-w-full flex-col items-center px-px leading-tight"
        style={{ fontSize: Math.min(13, Math.max(10, width * 0.24)) }}
      >
        <span className="max-w-full truncate">{words[0]}</span>
        {last && <span className="max-w-full truncate tabular-nums">{last}</span>}
      </span>
    )
  }

  const text = words[0].charAt(0).toUpperCase() + (number || last.charAt(0).toUpperCase())
  return (
    <span
      className="leading-none tabular-nums"
      style={{ fontSize: Math.min(12, height * 0.8, (width * 1.35) / Math.max(2, text.length)) }}
    >
      {text}
    </span>
  )
}
