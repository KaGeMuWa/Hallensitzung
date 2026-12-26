"use client"

import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react"
import { useParams } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  Loader2Icon,
  SearchIcon,
  UserIcon,
  XIcon,
  UserPlusIcon,
  ChevronUpIcon,
  WandSparklesIcon,
  ArmchairIcon,
  ArrowLeftRightIcon,
  UserMinusIcon,
} from "lucide-react"
import {
  DndContext,
  DragOverlay,
  useSensor,
  useSensors,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useDraggable,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { apiFetch } from "@/lib/api"
import { toast } from "sonner"
import {
  autoPlace,
  computeSeatsForTable,
  formatTableName,
  getTotalSeatCount,
  groupByBookedTable,
  migrateLayout,
  sortPersons,
  sortTables,
} from "@/lib/floorplan"
import { SeatingPlanPicker } from "@/components/floorplan/seating-plan-picker"
import type {
  Person,
  FloorPlan,
  FloorPlanTable,
  FloorPlanLayout,
  ComputedSeat,
  EdgeId,
} from "@/lib/types"

// ── Drag data types ───────────────────────────────────────────

interface DragDataPerson {
  type: "person"
  person: Person
}

interface DragDataSeat {
  type: "seated-person"
  person: Person
  fromTableId: string
  fromSeatRef: string
}

type DragData = DragDataPerson | DragDataSeat

// ── Page ──────────────────────────────────────────────────────

export default function PlannerPage() {
  const params = useParams<{ id: string }>()
  const t = useTranslations("events")
  const tg = useTranslations("guests")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const tf = useTranslations("floorplan.setup")
  const tp = useTranslations("planner")

  const [persons, setPersons] = useState<Person[]>([])
  const [layout, setLayout] = useState<FloorPlanLayout | null>(null)
  const [seatingPlan, setSeatingPlan] = useState<FloorPlan["seating_plan"]>(null)
  const [loading, setLoading] = useState(true)

  // Drag state
  const [activeDrag, setActiveDrag] = useState<DragData | null>(null)
  const [overSeatId, setOverSeatId] = useState<string | null>(null)

  // Unseat dialog
  const [unseatPerson, setUnseatPerson] = useState<Person | null>(null)
  const [unseating, setUnseating] = useState(false)

  // Guest dropped on a taken seat
  const [conflict, setConflict] = useState<{ person: Person; occupant: Person } | null>(null)
  const [resolving, setResolving] = useState(false)

  // Guest panel
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelSearch, setPanelSearch] = useState("")

  // Assign dialog (fallback for tap on empty seat)
  const [assignSeat, setAssignSeat] = useState<{
    table: FloorPlanTable
    seat: ComputedSeat
  } | null>(null)
  const [assignSearch, setAssignSearch] = useState("")
  const [assigning, setAssigning] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  // Auto-place state
  const [autoPlacing, setAutoPlacing] = useState(false)

  // Seating plan picker
  const [planOpen, setPlanOpen] = useState(false)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  )

  const fetchData = useCallback(() => {
    setLoading(true)
    Promise.all([
      apiFetch<Person[]>(`/events/${params.id}/persons`),
      apiFetch<FloorPlan>(`/events/${params.id}/floorplan`).catch(() => null),
    ])
      .then(([p, fp]) => {
        setPersons(sortPersons(p ?? []))
        if (fp) {
          setSeatingPlan(fp.seating_plan)
          if (fp.layout) {
            const layout = migrateLayout(fp.layout as any)
            setLayout({ ...layout, tables: sortTables(layout.tables) })
          }
        }
      })
      .catch(() => toast.error(te("loadFailed")))
      .finally(() => setLoading(false))
  }, [params.id, te])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Build lookup maps
  const seatPersonMap = useMemo(() => {
    const map = new Map<string, Person>()
    for (const p of persons) {
      if (p.table_ref && p.seat_ref) {
        map.set(`${p.table_ref}:${p.seat_ref}`, p)
      }
    }
    return map
  }, [persons])

  const unassigned = useMemo(
    () => persons.filter((p) => !p.table_ref || !p.seat_ref),
    [persons]
  )

  const tables = layout?.tables ?? []

  // Guests who still need a seat wait next to the table they booked
  const waiting = groupByBookedTable(unassigned, tables)

  const matches = (person: Person, search: string) =>
    person.name.toLowerCase().includes(search.trim().toLowerCase())
  const panelGuests = waiting.others.filter((p) => matches(p, panelSearch))
  // Guests who booked the table of the chosen seat come first
  const waitingHere = (assignSeat && waiting.byTable.get(assignSeat.table.id)) ?? []
  const dialogGuests = [
    ...waitingHere,
    ...unassigned.filter((p) => !waitingHere.includes(p)),
  ].filter((p) => matches(p, assignSearch))

  const freeSeatCount =
    tables.reduce((n, table) => n + getTotalSeatCount(table), 0) - seatPersonMap.size

  // ── DnD handlers ────────────────────────────────────────────

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragData
    setActiveDrag(data)
  }

  function handleDragOver(event: DragOverEvent) {
    const overId = event.over?.id as string | null
    setOverSeatId(overId ?? null)
  }

  async function handleDragEnd(event: DragEndEvent) {
    const dragData = activeDrag
    setActiveDrag(null)
    setOverSeatId(null)

    if (!dragData || !event.over) return

    const dropId = event.over.id as string
    // dropId format: "seat:tableId:seatRef"
    if (!dropId.startsWith("seat:")) return

    const [, targetTableId, targetSeatRef] = dropId.split(":")
    const targetKey = `${targetTableId}:${targetSeatRef}`
    const existingPerson = seatPersonMap.get(targetKey)

    if (dragData.type === "person") {
      // Dragging unassigned person to a seat
      if (existingPerson) return // seat occupied, ignore
      await assignPerson(dragData.person.id, targetTableId, targetSeatRef)
    } else if (dragData.type === "seated-person") {
      if (existingPerson) {
        // Ask what should happen to the guest on that seat
        if (existingPerson.id !== dragData.person.id) {
          setConflict({ person: dragData.person, occupant: existingPerson })
        }
      } else {
        // Move seated person to empty seat
        await assignPerson(dragData.person.id, targetTableId, targetSeatRef)
      }
    }
  }

  async function assignPerson(personId: string, tableId: string, seatRef: string) {
    try {
      await apiFetch(`/persons/${personId}/seat`, {
        method: "PUT",
        body: JSON.stringify({ table_ref: tableId, seat_ref: seatRef }),
      })
      setPersons((prev) =>
        prev.map((p) =>
          p.id === personId
            ? { ...p, table_ref: tableId, seat_ref: seatRef, parked: false }
            : p
        )
      )
    } catch (err: any) {
      toast.error(err.message ?? te("placeFailed"))
    }
  }

  /** Move a guest to a taken seat. The other guest gets the old seat or none. */
  async function resolveConflict(action: "swap" | "replace") {
    if (!conflict) return
    setResolving(true)
    try {
      const moved = await apiFetch<Person[]>(`/persons/${action}`, {
        method: "POST",
        body: JSON.stringify({
          person_a_id: conflict.person.id,
          person_b_id: conflict.occupant.id,
        }),
      })
      setPersons((prev) => prev.map((p) => moved.find((m) => m.id === p.id) ?? p))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : te("placeFailed"))
      // Someone else may have changed the seats in the meantime
      fetchData()
    } finally {
      setResolving(false)
      setConflict(null)
    }
  }

  function seatName(person: Person) {
    const table = tables.find((tb) => tb.id === person.table_ref)
    const seat = table && computeSeatsForTable(table).find((s) => s.seatRef === person.seat_ref)
    return tp("seatName", { table: table?.label ?? "?", seat: seat?.label ?? "?" })
  }

  // ── Auto-place all unassigned guests ─────────────────────────

  async function handleAutoPlace() {
    const assignments = autoPlace(unassigned, tables, (tableId, seatRef) =>
      seatPersonMap.has(`${tableId}:${seatRef}`)
    )
    const left = unassigned.length - assignments.length
    if (assignments.length === 0) {
      toast.warning(tp("notPlaced", { count: left }))
      return
    }

    setAutoPlacing(true)
    try {
      await apiFetch("/persons/bulk-assign", {
        method: "POST",
        body: JSON.stringify({ assignments }),
      })
      const seats = new Map(assignments.map((a) => [a.person_id, a]))
      setPersons((prev) =>
        prev.map((p) => {
          const seat = seats.get(p.id)
          return seat
            ? { ...p, table_ref: seat.table_ref, seat_ref: seat.seat_ref, parked: false }
            : p
        })
      )
      toast.success(tp("placed", { count: assignments.length }))
      if (left > 0) toast.warning(tp("notPlaced", { count: left }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : te("placeFailed"))
      // Someone else may have changed the seats in the meantime
      fetchData()
    } finally {
      setAutoPlacing(false)
    }
  }

  // ── Click handlers (fallback for non-drag) ──────────────────

  function handleSeatClick(table: FloorPlanTable, seat: ComputedSeat) {
    if (activeDrag) return // ignore clicks during drag
    const key = `${table.id}:${seat.seatRef}`
    const person = seatPersonMap.get(key)
    if (person) {
      setUnseatPerson(person)
    } else {
      setAssignSeat({ table, seat })
      setAssignSearch("")
      setTimeout(() => searchRef.current?.focus(), 100)
    }
  }

  async function handleDialogAssign(personId: string) {
    if (!assignSeat) return
    setAssigning(true)
    try {
      await assignPerson(personId, assignSeat.table.id, assignSeat.seat.seatRef)
      setAssignSeat(null)
    } catch {
      // error already toasted in assignPerson
    } finally {
      setAssigning(false)
    }
  }

  async function handleUnseat() {
    if (!unseatPerson) return
    setUnseating(true)
    try {
      await apiFetch(`/persons/${unseatPerson.id}/park`, { method: "PUT" })
      setPersons((prev) =>
        prev.map((p) =>
          p.id === unseatPerson.id
            ? { ...p, table_ref: null, seat_ref: null, parked: true }
            : p
        )
      )
      setUnseatPerson(null)
    } catch (err: any) {
      toast.error(err.message ?? te("placeFailed"))
    } finally {
      setUnseating(false)
    }
  }

  // ── Render ──────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (tables.length === 0) {
    return (
      <div className="mx-auto w-full max-w-sm px-4 pt-6">
        <SeatingPlanPicker eventId={params.id} onApplied={fetchData} />
      </div>
    )
  }

  const isDragging = !!activeDrag

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      <div className="p-4 space-y-4" style={{ paddingBottom: waiting.others.length === 0 ? 16 : panelOpen ? 200 : 80 }}>
        {/* Header stats */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{t("seating")}</h2>
            <Badge variant="secondary" className="tabular-nums">
              {persons.length - unassigned.length}/{persons.length}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {unassigned.length > 0 && freeSeatCount > 0 && (
              <Button
                size="sm"
                onClick={handleAutoPlace}
                disabled={autoPlacing}
              >
                {autoPlacing ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : (
                  <WandSparklesIcon className="size-4" />
                )}
                Alle platzieren
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              aria-expanded={planOpen}
              onClick={() => setPlanOpen(!planOpen)}
            >
              <ArmchairIcon className="size-4" />
              {tf("planLabel")}
            </Button>
          </div>
        </div>

        {planOpen && (
          <SeatingPlanPicker
            eventId={params.id}
            currentPlanId={seatingPlan?.id}
            confirm
            onApplied={() => {
              setPlanOpen(false)
              fetchData()
            }}
          />
        )}

        {/* Table cards */}
        <div className="space-y-4">
          {tables.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              waiting={waiting.byTable.get(table.id) ?? []}
              seatPersonMap={seatPersonMap}
              isDragging={isDragging}
              overSeatId={overSeatId}
              onSeatClick={(seat) => handleSeatClick(table, seat)}
            />
          ))}
        </div>
      </div>

      {/* Guests who are not waiting at a table */}
      {waiting.others.length > 0 && (
        <div className="fixed bottom-[72px] inset-x-0 z-30 bg-card border-t border-border safe-area-bottom">
          {/* Panel header */}
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-2.5"
            onClick={() => setPanelOpen(!panelOpen)}
          >
            <span className="text-sm font-semibold">
              {tp("others")} ({waiting.others.length})
            </span>
            <ChevronUpIcon
              className={`size-4 text-muted-foreground transition-transform ${
                panelOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {/* Panel content */}
          {panelOpen && (
            <div className="px-4 pb-3 space-y-2">
              {waiting.others.length > 3 && (
                <div className="relative">
                  <SearchIcon className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder={tg("searchPlaceholder")}
                    value={panelSearch}
                    onChange={(e) => setPanelSearch(e.target.value)}
                    className="pl-8 h-8 text-sm"
                  />
                  {panelSearch && (
                    <button
                      type="button"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2"
                      onClick={() => setPanelSearch("")}
                    >
                      <XIcon className="size-3.5 text-muted-foreground" />
                    </button>
                  )}
                </div>
              )}

              {panelGuests.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-2">
                  {tc("noResults")}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-[100px] overflow-y-auto">
                  {panelGuests.map((person) => (
                    <DraggableGuest key={person.id} person={person} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Drag overlay */}
      <DragOverlay dropAnimation={null}>
        {activeDrag && (
          <div className="flex items-center justify-center rounded-lg bg-primary text-primary-foreground w-[44px] h-[44px] text-[11px] font-medium shadow-lg pointer-events-none">
            <SeatName name={activeDrag.person.name} />
          </div>
        )}
      </DragOverlay>

      {/* Assign guest dialog (tap fallback) */}
      <Dialog
        open={!!assignSeat}
        onOpenChange={(open) => !open && setAssignSeat(null)}
      >
        <DialogContent className="max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {assignSeat
                ? `${tables.find((t) => t.id === assignSeat.table.id)?.label ?? ""} — Platz ${assignSeat.seat.label}`
                : ""}
            </DialogTitle>
            <DialogDescription>
              Wählen Sie einen Gast für diesen Platz
            </DialogDescription>
          </DialogHeader>

          <div className="relative">
            <SearchIcon className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              placeholder={tg("searchPlaceholder")}
              value={assignSearch}
              onChange={(e) => setAssignSearch(e.target.value)}
              className="pl-9"
            />
            {assignSearch && (
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2"
                onClick={() => setAssignSearch("")}
              >
                <XIcon className="size-4 text-muted-foreground" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto -mx-6 px-6 min-h-0">
            {dialogGuests.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {unassigned.length === 0
                  ? "Alle Gäste sind platziert"
                  : tc("noResults")}
              </p>
            ) : (
              <div className="divide-y">
                {dialogGuests.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    disabled={assigning}
                    className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-accent active:bg-accent disabled:opacity-50"
                    onClick={() => handleDialogAssign(person.id)}
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                      <UserIcon className="size-4 text-muted-foreground" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {person.name}
                      </p>
                      {person.booked_table && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-1 py-0"
                        >
                          {formatTableName(person.booked_table)}
                        </Badge>
                      )}
                    </div>
                    <UserPlusIcon className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Seat taken dialog */}
      <Dialog
        open={!!conflict}
        onOpenChange={(open) => !open && !resolving && setConflict(null)}
      >
        <DialogContent>
          {conflict && (
            <>
              <DialogHeader>
                <DialogTitle>{tp("conflictTitle")}</DialogTitle>
                <DialogDescription>
                  {tp("conflictDescription", {
                    occupant: conflict.occupant.name,
                    seat: seatName(conflict.occupant),
                    person: conflict.person.name,
                  })}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-2">
                <Button
                  className="h-auto min-h-11 whitespace-normal"
                  disabled={resolving}
                  onClick={() => resolveConflict("swap")}
                >
                  <ArrowLeftRightIcon />
                  {tp("conflictSwap")}
                </Button>
                <Button
                  variant="outline"
                  className="h-auto min-h-11 whitespace-normal"
                  disabled={resolving}
                  onClick={() => resolveConflict("replace")}
                >
                  <UserMinusIcon />
                  {tp("conflictReplace", { occupant: conflict.occupant.name })}
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-11"
                  disabled={resolving}
                  onClick={() => setConflict(null)}
                >
                  {tc("cancel")}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Unseat confirmation dialog */}
      <Dialog
        open={!!unseatPerson}
        onOpenChange={(open) => !open && setUnseatPerson(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{unseatPerson?.name}</DialogTitle>
            <DialogDescription>
              Platzierung aufheben?
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 justify-end">
            <Button
              variant="outline"
              onClick={() => setUnseatPerson(null)}
            >
              {tc("cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={unseating}
              onClick={handleUnseat}
            >
              {unseating && <Loader2Icon className="animate-spin" />}
              Entfernen
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </DndContext>
  )
}

// ── SeatName ──────────────────────────────────────────────────

/** Short form of a name for a seat: the first word, and the number of numbered guests. */
function SeatName({ name }: { name: string }) {
  const [first, ...rest] = name.split(" ")
  const last = rest.at(-1)
  return (
    <span className="flex max-w-[38px] flex-col items-center text-[11px] leading-tight">
      <span className="max-w-full truncate">{first}</span>
      {last && /^\d+$/.test(last) && <span className="tabular-nums">{last}</span>}
    </span>
  )
}

// ── DraggableGuest chip ───────────────────────────────────────

function DraggableGuest({ person, showTable = true }: { person: Person; showTable?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `person:${person.id}`,
    data: { type: "person", person } satisfies DragDataPerson,
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`
        flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium
        cursor-grab active:cursor-grabbing select-none touch-manipulation min-h-11
        ${isDragging ? "opacity-30" : "bg-background border-border"}
      `}
    >
      <span className="truncate max-w-[180px]">{person.name}</span>
      {showTable && person.booked_table && (
        <span className="text-[10px] text-muted-foreground">
          {formatTableName(person.booked_table)}
        </span>
      )}
    </div>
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

      {/* Names list */}
      {occupiedCount > 0 && (
        <div className="border-t pt-2 space-y-0.5">
          {seatedPersons.map(({ seat, person }) => (
            <div key={seat.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="truncate">{person.name}</span>
              <span className="ml-auto tabular-nums text-[10px] text-muted-foreground/60">{seat.label}</span>
            </div>
          ))}
        </div>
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
  const seatId = `seat:${tableId}:${seat.seatRef}`
  const key = `${tableId}:${seat.seatRef}`
  const person = seatPersonMap.get(key)
  const isOccupied = !!person

  const { setNodeRef: setDropRef, isOver: dndIsOver } = useDroppable({
    id: seatId,
  })

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging: isSeatDragging,
  } = useDraggable({
    id: `seated:${tableId}:${seat.seatRef}`,
    data: {
      type: "seated-person",
      person: person!,
      fromTableId: tableId,
      fromSeatRef: seat.seatRef,
    } satisfies DragDataSeat,
    disabled: !isOccupied,
  })

  const isDropTarget = isOver || dndIsOver
  const showDropHighlight = isDragging && !isOccupied && isDropTarget
  const showSwapHighlight = isDragging && isOccupied && isDropTarget

  return (
    <div
      ref={(node) => {
        setDropRef(node)
        setDragRef(node)
      }}
      {...(isOccupied ? { ...listeners, ...attributes } : {})}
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
              ? "bg-amber-400/20 border-amber-400 border-solid ring-2 ring-amber-300/50"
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
