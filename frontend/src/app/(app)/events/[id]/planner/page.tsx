"use client"

import { useTranslations } from "next-intl"
import { Badge } from "@/components/ui/badge"
import {
  DraggableGuest,
  GuestPlacement,
  SeatName,
  useSeat,
} from "@/components/planner/guest-placement"
import { computeSeatsForTable, getTotalSeatCount } from "@/lib/floorplan"
import type { ComputedSeat, EdgeId, FloorPlanTable, Person } from "@/lib/types"

// ── Page ──────────────────────────────────────────────────────

export default function PlannerPage() {
  return (
    <GuestPlacement view="cards">
      {({ layout, waiting, seatPersonMap, isDragging, overSeatId, onSeatClick }) => (
        <div className="space-y-4">
          {layout.tables.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              waiting={waiting.get(table.id) ?? []}
              seatPersonMap={seatPersonMap}
              isDragging={isDragging}
              overSeatId={overSeatId}
              onSeatClick={(seat) => onSeatClick(table, seat)}
            />
          ))}
        </div>
      )}
    </GuestPlacement>
  )
}

// ── TableCard component ───────────────────────────────────────

function TableCard({
  table,
  waiting,
  seatPersonMap,
  isDragging,
  overSeatId,
  onSeatClick,
}: {
  table: FloorPlanTable
  /** Guests who booked this table but have no seat yet */
  waiting: Person[]
  seatPersonMap: Map<string, Person>
  isDragging: boolean
  overSeatId: string | null
  onSeatClick: (seat: ComputedSeat) => void
}) {
  const tp = useTranslations("planner")
  const seats = computeSeatsForTable({ ...table, rotation: 0 })
  const totalSeats = getTotalSeatCount(table)

  // Left to right and top to bottom; the cards show every table unrotated
  const seatsAt = (edge: EdgeId) =>
    seats.filter((s) => s.edge === edge).sort((a, b) => a.x - b.x || a.y - b.y)
  const topSeats = seatsAt("top")
  const bottomSeats = seatsAt("bottom")
  const leftSeats = seatsAt("left")
  const rightSeats = seatsAt("right")

  const seatedPersons = seats
    .map((s) => ({
      seat: s,
      person: seatPersonMap.get(`${table.id}:${s.seatRef}`),
    }))
    .filter((x) => x.person) as { seat: ComputedSeat; person: Person }[]

  const occupiedCount = seatedPersons.length

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{table.label}</h3>
        <Badge
          variant={occupiedCount === totalSeats ? "default" : "secondary"}
          className="tabular-nums"
        >
          {occupiedCount}/{totalSeats}
        </Badge>
      </div>

      <div className="flex flex-col gap-4 md:flex-row">
        {/* The table is as wide as its longer row of chairs; long rows scroll on small screens */}
        <div className="min-w-0 flex-1 overflow-x-auto p-0.5">
          <div className="mx-auto grid w-max grid-cols-[auto_auto_auto] items-center gap-1.5">
            {topSeats.length > 0 && (
              <div className="col-start-2 row-start-1">
                <SeatRow
                  seats={topSeats}
                  tableId={table.id}
                  seatPersonMap={seatPersonMap}
                  isDragging={isDragging}
                  overSeatId={overSeatId}
                  onSeatClick={onSeatClick}
                />
              </div>
            )}
            {leftSeats.length > 0 && (
              <div className="col-start-1 row-start-2 flex flex-col gap-1.5">
                {leftSeats.map((seat) => (
                  <DroppableSeat
                    key={seat.id}
                    seat={seat}
                    tableId={table.id}
                    seatPersonMap={seatPersonMap}
                    isDragging={isDragging}
                    isOver={overSeatId === `seat:${table.id}:${seat.seatRef}`}
                    onClick={() => onSeatClick(seat)}
                  />
                ))}
              </div>
            )}
            <div className="col-start-2 row-start-2 flex h-10 min-w-[120px] items-center justify-center rounded-lg border border-border bg-muted">
              <span className="text-xs font-medium text-muted-foreground">{table.label}</span>
            </div>
            {rightSeats.length > 0 && (
              <div className="col-start-3 row-start-2 flex flex-col gap-1.5">
                {rightSeats.map((seat) => (
                  <DroppableSeat
                    key={seat.id}
                    seat={seat}
                    tableId={table.id}
                    seatPersonMap={seatPersonMap}
                    isDragging={isDragging}
                    isOver={overSeatId === `seat:${table.id}:${seat.seatRef}`}
                    onClick={() => onSeatClick(seat)}
                  />
                ))}
              </div>
            )}
            {bottomSeats.length > 0 && (
              <div className="col-start-2 row-start-3">
                <SeatRow
                  seats={bottomSeats}
                  tableId={table.id}
                  seatPersonMap={seatPersonMap}
                  isDragging={isDragging}
                  overSeatId={overSeatId}
                  onSeatClick={onSeatClick}
                />
              </div>
            )}
          </div>
        </div>

        {waiting.length > 0 && (
          <div className="space-y-2 rounded-lg border border-dashed p-3 md:w-64 md:shrink-0">
            <p className="text-xs font-medium text-muted-foreground">
              {tp("waiting", { count: waiting.length })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {waiting.map((person) => (
                <DraggableGuest key={person.id} person={person} showTable={false} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Names list: three columns, filled top to bottom with six guests each.
          Only tables with more than 18 guests need longer columns. */}
      {occupiedCount > 0 && (
        <ol
          className="grid grid-flow-col grid-cols-3 gap-x-3 gap-y-0.5 border-t pt-2 sm:gap-x-6"
          style={{
            gridTemplateRows: `repeat(${Math.max(6, Math.ceil(occupiedCount / 3))}, auto)`,
          }}
        >
          {seatedPersons.map(({ seat, person }) => (
            <li key={seat.id} className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
              <span className="w-4 shrink-0 text-right font-medium tabular-nums text-foreground">
                {seat.label}
              </span>
              <span className="min-w-0 break-words">{person.name}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// ── SeatRow ───────────────────────────────────────────────────

function SeatRow({
  seats,
  tableId,
  seatPersonMap,
  isDragging,
  overSeatId,
  onSeatClick,
}: {
  seats: ComputedSeat[]
  tableId: string
  seatPersonMap: Map<string, Person>
  isDragging: boolean
  overSeatId: string | null
  onSeatClick: (seat: ComputedSeat) => void
}) {
  return (
    <div className="flex justify-around gap-1.5">
      {seats.map((seat) => (
        <DroppableSeat
          key={seat.id}
          seat={seat}
          tableId={tableId}
          seatPersonMap={seatPersonMap}
          isDragging={isDragging}
          isOver={overSeatId === `seat:${tableId}:${seat.seatRef}`}
          onClick={() => onSeatClick(seat)}
        />
      ))}
    </div>
  )
}

// ── DroppableSeat ─────────────────────────────────────────────

function DroppableSeat({
  seat,
  tableId,
  seatPersonMap,
  isDragging,
  isOver,
  onClick,
}: {
  seat: ComputedSeat
  tableId: string
  seatPersonMap: Map<string, Person>
  isDragging: boolean
  isOver: boolean
  onClick: () => void
}) {
  const key = `${tableId}:${seat.seatRef}`
  const person = seatPersonMap.get(key)
  const isOccupied = !!person

  const { setNodeRef, dragProps, isSeatDragging } = useSeat(tableId, seat, person)

  const showDropHighlight = isDragging && !isOccupied && isOver
  const showSwapHighlight = isDragging && isOccupied && isOver

  return (
    <div
      ref={setNodeRef}
      {...dragProps}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onClick()
        }
      }}
      className={`
        relative flex items-center justify-center rounded-lg border text-xs font-medium
        transition-all w-[44px] h-[44px] select-none
        ${isOccupied ? "cursor-grab active:cursor-grabbing touch-manipulation" : "cursor-pointer"}
        ${isSeatDragging ? "opacity-30" : ""}
        ${
          showDropHighlight
            ? "bg-primary/20 border-primary border-solid ring-2 ring-primary/30"
            : showSwapHighlight
              ? "bg-amber-400/20 border-amber-400 light:border-amber-600 border-solid ring-2 ring-amber-300/50"
              : isOccupied
                ? "bg-primary/10 border-primary/30 text-foreground"
                : isDragging
                  ? "bg-background border-dashed border-primary/30 text-muted-foreground"
                  : "bg-background border-dashed border-border text-muted-foreground hover:bg-accent hover:border-primary/40"
        }
      `}
      title={person?.name ?? `Platz ${seat.label}`}
    >
      {isOccupied ? (
        <SeatName name={person.name} />
      ) : (
        <span className="text-[11px] text-muted-foreground/60">
          {seat.label}
        </span>
      )}
    </div>
  )
}
