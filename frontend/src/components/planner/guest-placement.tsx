"use client"

import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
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
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  type DragStartEvent,
  type Modifier,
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
import { HonoraryStar } from "@/components/honorary-star"
import { EventStats } from "@/components/event-stats"
import { SeatingPlanPicker } from "@/components/floorplan/seating-plan-picker"
import type {
  Person,
  FloorPlan,
  FloorPlanTable,
  FloorPlanLayout,
  ComputedSeat,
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

/** The pointer decides: the dragged guest can be wider than several seats. */
const seatBelowPointer: CollisionDetection = (args) => {
  const below = pointerWithin(args)
  return below.length > 0 ? below : rectIntersection(args)
}

/** Moves the corner of the dragged guest to the pointer, wherever the guest was picked up. */
const attachToPointer: Modifier = ({ activatorEvent, activeNodeRect, transform }) => {
  if (!activatorEvent || !activeNodeRect) return transform
  const point =
    "touches" in activatorEvent
      ? (activatorEvent as TouchEvent).touches[0]
      : (activatorEvent as MouseEvent)
  if (!point) return transform
  return {
    ...transform,
    x: transform.x + point.clientX - activeNodeRect.left,
    y: transform.y + point.clientY - activeNodeRect.top,
  }
}

// ── GuestPlacement ────────────────────────────────────────────

/** What a view needs to show the tables with their guests. */
export interface PlacementBoard {
  layout: FloorPlanLayout
  /** Guests without a seat by the id of the table they booked */
  waiting: Map<string, Person[]>
  /** Seated guests by "tableId:seatRef" */
  seatPersonMap: Map<string, Person>
  isDragging: boolean
  /** Droppable id of the seat below the dragged guest */
  overSeatId: string | null
  onSeatClick: (table: FloorPlanTable, seat: ComputedSeat) => void
}

interface GuestPlacementProps {
  /** "cards" scrolls with the page, "hall" fills the space between the bars. */
  view: "cards" | "hall"
  children: (board: PlacementBoard) => ReactNode
}

/**
 * Loads the guests and tables of the event and lets users place the guests:
 * by dragging, by choosing a seat, or all at once. The view draws the tables.
 */
export function GuestPlacement({ view, children }: GuestPlacementProps) {
  const params = useParams<{ id: string }>()
  const tg = useTranslations("guests")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const tp = useTranslations("planner")

  const [persons, setPersons] = useState<Person[]>([])
  const [layout, setLayout] = useState<FloorPlanLayout | null>(null)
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

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  )

  const loadBoard = useCallback(() => {
    return Promise.all([
      apiFetch<Person[]>(`/events/${params.id}/persons`),
      apiFetch<FloorPlan>(`/events/${params.id}/floorplan`).catch(() => null),
    ])
      .then(([p, fp]) => {
        setPersons(sortPersons(p ?? []))
        if (fp?.layout) {
          const layout = migrateLayout(fp.layout as any)
          setLayout({ ...layout, tables: sortTables(layout.tables) })
        }
      })
      .catch(() => toast.error(te("loadFailed")))
  }, [params.id, te])

  const fetchData = useCallback(() => {
    setLoading(true)
    loadBoard().finally(() => setLoading(false))
  }, [loadBoard])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // The seating plan or the guests may have been changed in another tab or by someone else
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") loadBoard()
    }
    document.addEventListener("visibilitychange", refresh)
    return () => document.removeEventListener("visibilitychange", refresh)
  }, [loadBoard])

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

  // Seats of guests of honor are chosen by hand, see autoPlace
  const placeable = unassigned.filter((p) => !p.honorary)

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

  const chairCount = tables.reduce((n, table) => n + getTotalSeatCount(table), 0)
  const hasEmptySeat = chairCount > seatPersonMap.size

  // ── DnD handlers ────────────────────────────────────────────

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragData
    setActiveDrag(data)
  }

  /** Guests of honor keep their seats and only swap them among each other. */
  function canDrop(drag: DragData, occupant: Person | undefined) {
    if (drag.type === "person") return !occupant
    if (drag.person.honorary) return !!occupant?.honorary
    return !occupant?.honorary
  }

  function occupantOf(dropId: string | undefined) {
    return dropId?.startsWith("seat:") ? seatPersonMap.get(dropId.slice("seat:".length)) : undefined
  }

  function handleDragOver(event: DragOverEvent) {
    const overId = event.over?.id as string | undefined
    // Highlight only seats that accept the guest
    const accepted = overId && activeDrag && canDrop(activeDrag, occupantOf(overId))
    setOverSeatId(accepted ? overId : null)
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

    if (existingPerson?.id === dragData.person.id) return
    if (!canDrop(dragData, existingPerson)) {
      if (existingPerson?.honorary) {
        toast.info(tp("honorarySeatTaken", { name: existingPerson.name }))
      } else if (dragData.type === "seated-person") {
        toast.info(tp("honoraryFixed", { name: dragData.person.name }))
      }
      return
    }

    if (dragData.type === "person") {
      // Dragging unassigned person to a free seat
      await assignPerson(dragData.person.id, targetTableId, targetSeatRef)
    } else if (dragData.type === "seated-person") {
      if (existingPerson) {
        // Ask what should happen to the guest on that seat
        setConflict({ person: dragData.person, occupant: existingPerson })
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
    const left = placeable.length - assignments.length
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
      const honorary = unassigned.length - placeable.length
      if (honorary > 0) toast.info(tp("honoraryWaiting", { count: honorary }))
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

  if (!layout || tables.length === 0) {
    return (
      <div className="mx-auto w-full max-w-sm px-4 pt-6">
        <SeatingPlanPicker eventId={params.id} onApplied={fetchData} />
      </div>
    )
  }

  const inHall = view === "hall"

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={seatBelowPointer}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      {/* In the hall view: the screen without the top bar and the bottom navigation, which is
          57px high. The event layout keeps 72px free for it, hence the negative margin. */}
      <div
        className={
          inHall
            ? "-mb-[15px] flex h-[calc(100dvh-var(--top-bar-height)-57px)] flex-col pb-[env(safe-area-inset-bottom)]"
            : undefined
        }
      >
        {/* Stays visible below the top bar while the tables scroll */}
        <div className={inHall ? "shrink-0" : "sticky top-(--top-bar-height) z-20"}>
          <EventStats persons={persons} chairs={chairCount}>
            {placeable.length > 0 && hasEmptySeat && (
              <Button
                className="min-h-11 shrink-0"
                aria-label={tp("placeAll")}
                onClick={handleAutoPlace}
                disabled={autoPlacing}
              >
                {autoPlacing ? (
                  <Loader2Icon className="size-4 animate-spin" />
                ) : (
                  <WandSparklesIcon className="size-4" />
                )}
                <span className="sm:hidden">{tp("placeAllShort")}</span>
                <span className="hidden sm:inline">{tp("placeAll")}</span>
              </Button>
            )}
          </EventStats>
        </div>

        <div
          className={inHall ? "min-h-0 flex-1" : "p-4"}
          style={
            inHall
              ? undefined
              : { paddingBottom: waiting.others.length === 0 ? 16 : panelOpen ? 200 : 80 }
          }
        >
          {children({
            layout,
            waiting: waiting.byTable,
            seatPersonMap,
            isDragging: !!activeDrag,
            overSeatId,
            onSeatClick: handleSeatClick,
          })}
        </div>

        {/* Guests who are not waiting at a table */}
        {waiting.others.length > 0 && (
          <div
            className={`bg-card border-t border-border safe-area-bottom ${
              inHall ? "shrink-0" : "fixed bottom-[72px] inset-x-0 z-30"
            }`}
          >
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
      </div>

      {/* Drag overlay */}
      <DragOverlay dropAnimation={null} modifiers={[attachToPointer]}>
        {activeDrag && inHall && (
          // Above the pointer, so that the seat below stays visible
          <div
            className={`pointer-events-none w-max -translate-x-1/2 -translate-y-[130%] rounded-lg px-3 py-2 text-sm font-medium text-white shadow-lg ${
              activeDrag.person.honorary ? "bg-honorary" : "bg-primary"
            }`}
          >
            {activeDrag.person.name}
          </div>
        )}
        {activeDrag && !inHall && (
          <div
            className={`flex -translate-1/2 items-center justify-center rounded-lg text-white w-[44px] h-[44px] text-[11px] font-medium shadow-lg pointer-events-none ${
              activeDrag.person.honorary ? "bg-honorary" : "bg-primary"
            }`}
          >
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
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <span className="truncate">{person.name}</span>
                        {person.honorary && <HonoraryStar />}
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
                  {tp(conflict.occupant.honorary ? "conflictHonorary" : "conflictDescription", {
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
                {!conflict.occupant.honorary && (
                  <Button
                    variant="outline"
                    className="h-auto min-h-11 whitespace-normal"
                    disabled={resolving}
                    onClick={() => resolveConflict("replace")}
                  >
                    <UserMinusIcon />
                    {tp("conflictReplace", { occupant: conflict.occupant.name })}
                  </Button>
                )}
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
            <DialogTitle className="flex items-center gap-1.5">
              {unseatPerson?.name}
              {unseatPerson?.honorary && <HonoraryStar />}
            </DialogTitle>
            <DialogDescription>
              {unseatPerson?.honorary && <>{tp("honoraryUnseat")} </>}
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
export function SeatName({ name }: { name: string }) {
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

export function DraggableGuest({ person, showTable = true }: { person: Person; showTable?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useWaitingGuest(person)

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`
        flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium
        cursor-grab active:cursor-grabbing select-none touch-manipulation min-h-11
        ${isDragging ? "opacity-30" : ""}
        ${person.honorary ? "bg-honorary/20 border-honorary" : "bg-background border-border"}
      `}
    >
      {person.honorary && <HonoraryStar />}
      <span className="truncate max-w-[180px]">{person.name}</span>
      {showTable && person.booked_table && (
        <span className="text-[10px] text-muted-foreground">
          {formatTableName(person.booked_table)}
        </span>
      )}
    </div>
  )
}

// ── Seat ──────────────────────────────────────────────────────

/** Makes an element a seat: guests can be dropped on it, and the guest sitting there can be dragged. */
export function useSeat(tableId: string, seat: ComputedSeat, person: Person | undefined) {
  const droppable = useDroppable({ id: `seat:${tableId}:${seat.seatRef}` })
  const draggable = useDraggable({
    id: `seated:${tableId}:${seat.seatRef}`,
    data: person
      ? ({
          type: "seated-person",
          person,
          fromTableId: tableId,
          fromSeatRef: seat.seatRef,
        } satisfies DragDataSeat)
      : undefined,
    disabled: !person,
  })

  return {
    setNodeRef: (el: HTMLElement | null) => {
      droppable.setNodeRef(el)
      draggable.setNodeRef(el)
    },
    dragProps: person ? { ...draggable.listeners, ...draggable.attributes } : {},
    isSeatDragging: draggable.isDragging,
  }
}

/** Lets users drag a guest without a seat. */
export function useWaitingGuest(person: Person) {
  return useDraggable({
    id: `person:${person.id}`,
    data: { type: "person", person } satisfies DragDataPerson,
  })
}
