"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  ArrowLeftIcon,
  CopyIcon,
  Loader2Icon,
  MinusIcon,
  MusicIcon,
  PlusIcon,
  RotateCwIcon,
  Rows3Icon,
  Trash2Icon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { MusicShape } from "@/components/floorplan/music-shape"
import { HallPlan } from "@/components/floorplan/hall-plan"
import { TableShape } from "@/components/floorplan/table-shape"
import { apiFetch } from "@/lib/api"
import { generateId, getTotalSeatCount } from "@/lib/floorplan"
import { buildHall } from "@/lib/floorplan/hall"
import {
  TABLES_PER_UNIT,
  chairsPerSide,
  createRows,
  createTable,
  findFreeSpot,
  findProblems,
  isMusicMisplaced,
  snapRect,
  unitSizeWithChairs,
  withTableSize,
  type RowOptions,
} from "@/lib/floorplan/plan"
import { toast } from "sonner"
import type { EdgeId, FloorPlanRect, FloorPlanTable, SeatingPlan, Settings } from "@/lib/types"

const EDGES: EdgeId[] = ["top", "right", "bottom", "left"]
const MAX_ZOOM = 6
/** Selection id of the music area, table ids start with "table-" */
const MUSIC_ID = "music"
// Same limits as in the backend
const MUSIC_MIN = 50
const MUSIC_MAX = 2000
const DEFAULT_MUSIC_SIZE = { width: 400, height: 300 }
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-5, 0],
  ArrowRight: [5, 0],
  ArrowUp: [0, -5],
  ArrowDown: [0, 5],
}

const PROBLEM_KEYS = {
  outside: "outside",
  stage: "stage",
  overlap: "overlap",
  crowded: "crowded",
  chairs: "blockedChairs",
  music: "inMusic",
} as const

/** Side of the screen on which an edge appears once the table is rotated. */
function visibleSide(edge: EdgeId, rotation: number): EdgeId {
  return EDGES[(EDGES.indexOf(edge) + Math.round(rotation / 90)) % 4]
}

interface SeatingPlanEditorProps {
  plan: SeatingPlan
  settings: Settings
}

export function SeatingPlanEditor({ plan, settings }: SeatingPlanEditorProps) {
  const t = useTranslations("planEditor")
  const tf = useTranslations("floorplan.setup")
  const ts = useTranslations("settings")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const router = useRouter()

  const [name, setName] = useState(plan.name)
  const [tables, setTables] = useState(() => withTableSize(plan.layout.tables, settings))
  const [music, setMusic] = useState<FloorPlanRect | null>(plan.layout.music ?? null)
  const [version, setVersion] = useState(plan.version)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [rowsOpen, setRowsOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  // Number of guests who would lose their seat by saving
  const [affectedGuests, setAffectedGuests] = useState<number | null>(null)
  // Offset between the pointer and the center of the dragged item
  const drag = useRef<{ id: string; dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(null)

  const hall = useMemo(() => buildHall(settings), [settings])
  const problems = useMemo(
    () => findProblems(tables, hall, settings, music),
    [tables, hall, settings, music]
  )
  const musicMisplaced = music !== null && isMusicMisplaced(music, hall)
  const chairCount = tables.reduce((n, table) => n + getTotalSeatCount(table), 0)
  const selected = tables.find((table) => table.id === selectedId)

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  function changeTables(next: (prev: FloorPlanTable[]) => FloorPlanTable[]) {
    setTables(next)
    setDirty(true)
  }

  function changeTable(id: string, change: (table: FloorPlanTable) => Partial<FloorPlanTable>) {
    changeTables((prev) => prev.map((tb) => (tb.id === id ? { ...tb, ...change(tb) } : tb)))
  }

  function changeMusic(change: Partial<FloorPlanRect>) {
    setMusic((prev) => prev && { ...prev, ...change })
    setDirty(true)
  }

  function addMusic() {
    const spot = findFreeSpot(DEFAULT_MUSIC_SIZE, tables, null, hall, settings)
    setMusic({ ...spot, ...DEFAULT_MUSIC_SIZE, rotation: 0 })
    setSelectedId(MUSIC_ID)
    setDirty(true)
  }

  function removeMusic() {
    setMusic(null)
    setSelectedId(null)
    setDirty(true)
  }

  function moveItem(id: string, change: (item: FloorPlanRect) => { x: number; y: number }) {
    if (id === MUSIC_ID) {
      if (music) changeMusic(change(music))
    } else {
      changeTable(id, change)
    }
  }

  function freeTableSpot() {
    return findFreeSpot(unitSizeWithChairs(settings), tables, music, hall, settings)
  }

  function nextLabel() {
    const used = new Set(tables.map((table) => table.label))
    let number = tables.length + 1
    while (used.has(t("tableLabel", { number }))) number++
    return t("tableLabel", { number })
  }

  function addTable(table: FloorPlanTable) {
    changeTables((prev) => [...prev, table])
    setSelectedId(table.id)
  }

  function removeTable(id: string) {
    changeTables((prev) => prev.filter((table) => table.id !== id))
    setSelectedId(null)
  }

  // ── Dragging ────────────────────────────────────────────────

  function toPlan(e: React.PointerEvent<SVGGElement>) {
    const matrix = e.currentTarget.ownerSVGElement?.getScreenCTM()
    if (!matrix) return null
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  }

  function handlePointerDown(e: React.PointerEvent<SVGGElement>, id: string, item: FloorPlanRect) {
    if (e.button !== 0) return
    const point = toPlan(e)
    if (!point) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id,
      dx: point.x - item.x,
      dy: point.y - item.y,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    }
    setSelectedId(id)
  }

  function handlePointerMove(e: React.PointerEvent<SVGGElement>, id: string, item: FloorPlanRect) {
    const d = drag.current
    if (d?.id !== id) return
    // A tap selects the item and must not move it
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return
    d.moved = true
    const point = toPlan(e)
    if (!point) return
    const moved = { ...item, x: point.x - d.dx, y: point.y - d.dy }
    const others: FloorPlanRect[] = tables.filter((other) => other.id !== id)
    if (music && id !== MUSIC_ID) others.push(music)
    const position = snapRect(moved, others)
    moveItem(id, () => position)
  }

  function handleKeyDown(e: React.KeyboardEvent, id: string) {
    if (e.key in ARROWS) {
      const [dx, dy] = ARROWS[e.key]
      moveItem(id, (item) => ({ x: item.x + dx, y: item.y + dy }))
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (id === MUSIC_ID) removeMusic()
      else removeTable(id)
    } else if (e.key === "Enter" || e.key === " ") {
      setSelectedId(id)
    } else {
      return
    }
    e.preventDefault()
  }

  /** Props that make an SVG group selectable and movable. */
  function itemProps(id: string, item: FloorPlanRect) {
    return {
      role: "button",
      tabIndex: 0,
      "aria-pressed": id === selectedId,
      className: "cursor-move outline-none focus-visible:opacity-70",
      style: { touchAction: "none" },
      onPointerDown: (e: React.PointerEvent<SVGGElement>) => handlePointerDown(e, id, item),
      onPointerMove: (e: React.PointerEvent<SVGGElement>) => handlePointerMove(e, id, item),
      onPointerUp: () => (drag.current = null),
      onPointerCancel: () => (drag.current = null),
      onKeyDown: (e: React.KeyboardEvent) => handleKeyDown(e, id),
    }
  }

  // ── Saving ──────────────────────────────────────────────────

  /** Also changes the events that use the plan. Asks first if guests would lose their seat. */
  async function save(unseatGuests: boolean) {
    setSaving(true)
    try {
      const saved = await apiFetch<SeatingPlan & { updated_events: number; unseated: number }>(
        `/seating-plans/${plan.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            name,
            layout: { tables, music },
            version,
            unseat_guests: unseatGuests,
          }),
        }
      )
      setName(saved.name)
      setVersion(saved.version)
      setDirty(false)
      toast.success(t("saved"), {
        description:
          saved.updated_events > 0 ? t("eventsUpdated", { count: saved.updated_events }) : undefined,
      })
      if (saved.unseated > 0) toast.warning(tf("planUnseated", { count: saved.unseated }))
    } catch (err) {
      const { status, code } = err as { status?: number; code?: string }
      if (code === "GUESTS_AFFECTED") {
        setAffectedGuests((err as { body: { unseated: number } }).body.unseated)
      } else {
        toast.error(status === 409 ? t("conflict") : te("saveFailed"))
      }
    } finally {
      setSaving(false)
    }
  }

  const stock = [
    { label: t("tables"), used: tables.length, available: null },
    {
      label: t("singleTables"),
      used: tables.length * TABLES_PER_UNIT,
      available: settings.table_count,
    },
    { label: t("chairs"), used: chairCount, available: settings.chair_count },
  ]

  // Inert while saving, so that no edit is mistaken for a saved one
  return (
    <div className="space-y-4 p-4 md:p-6" inert={saving}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(false)
        }}
        className="flex items-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={t("back")}
          onClick={() => (dirty ? setDiscardOpen(true) : router.push("/settings"))}
        >
          <ArrowLeftIcon />
        </Button>
        <div className="min-w-0 max-w-md flex-1 space-y-1">
          <Label htmlFor="plan-name">{ts("planName")}</Label>
          <Input
            id="plan-name"
            value={name}
            pattern=".*\S.*"
            maxLength={255}
            required
            className="h-11"
            onChange={(e) => {
              setName(e.target.value)
              setDirty(true)
            }}
          />
        </div>
        <Button type="submit" className="h-11" disabled={!dirty || saving}>
          {saving && <Loader2Icon className="animate-spin" />}
          {tc("save")}
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          className="h-11"
          onClick={() =>
            addTable(
              createTable(settings, nextLabel(), freeTableSpot(), chairsPerSide(settings))
            )
          }
        >
          <PlusIcon />
          {t("addTable")}
        </Button>
        <Button variant="outline" className="h-11" onClick={() => setRowsOpen(true)}>
          <Rows3Icon />
          {t("rows")}
        </Button>
        <Button variant="outline" className="h-11" disabled={music !== null} onClick={addMusic}>
          <MusicIcon />
          {t("addMusic")}
        </Button>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="icon"
            className="size-11"
            aria-label={t("zoomOut")}
            disabled={zoom <= 1}
            onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
          >
            <ZoomOutIcon />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="size-11"
            aria-label={t("zoomIn")}
            disabled={zoom >= MAX_ZOOM}
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 0.5))}
          >
            <ZoomInIcon />
          </Button>
        </div>
        {stock.map(({ label, used, available }) => {
          const over = available !== null && used > available
          return (
            <Badge key={label} variant={over ? "destructive" : "secondary"} className="tabular-nums">
              {label}: {used}
              {available !== null && ` / ${available}`}
              {over && ` – ${t("overStock")}`}
            </Badge>
          )
        })}
      </div>

      {musicMisplaced && (
        <p role="status" className="text-sm text-destructive">
          {t("musicMisplaced")}
        </p>
      )}
      {problems.size > 0 && (
        <p role="status" className="text-sm text-destructive">
          {t("problems", { count: problems.size })}{" "}
          {[...new Set(problems.values())].map((problem) => t(PROBLEM_KEYS[problem])).join(", ")}
        </p>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="max-h-[75vh] overflow-auto rounded-xl border bg-background">
            <div style={{ width: `${zoom * 100}%` }}>
              <HallPlan hall={hall} className="block w-full select-none">
                {music && (
                  <g aria-label={t("music")} {...itemProps(MUSIC_ID, music)}>
                    <MusicShape
                      music={music}
                      label={t("music")}
                      selected={selectedId === MUSIC_ID}
                      problem={musicMisplaced}
                    />
                  </g>
                )}
                {tables.map((table) => (
                  <g
                    key={table.id}
                    aria-label={table.label}
                    {...itemProps(table.id, table)}
                  >
                    <TableShape
                      table={table}
                      settings={settings}
                      selected={table.id === selectedId}
                      problem={problems.has(table.id)}
                    />
                  </g>
                ))}
              </HallPlan>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t("hint")}</p>
        </div>

        {music && selectedId === MUSIC_ID && (
          <MusicPanel music={music} onChange={changeMusic} onDelete={removeMusic} />
        )}
        {selected && (
          <TablePanel
            key={selected.id}
            table={selected}
            onChange={(change) => changeTable(selected.id, () => change)}
            onDuplicate={() =>
              addTable({
                ...selected,
                ...freeTableSpot(),
                id: `table-${generateId()}`,
                label: nextLabel(),
              })
            }
            onDelete={() => removeTable(selected.id)}
          />
        )}
      </div>

      <RowsDialog
        open={rowsOpen}
        onOpenChange={setRowsOpen}
        settings={settings}
        onCreate={(options) => {
          changeTables(() =>
            createRows(options, hall, settings, (number) => t("tableLabel", { number }))
          )
          setSelectedId(null)
          setRowsOpen(false)
        }}
      />

      <AlertDialog
        open={affectedGuests !== null}
        onOpenChange={(open) => !open && setAffectedGuests(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("affectedTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("affectedDescription", { count: affectedGuests ?? 0 })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setAffectedGuests(null)
                save(true)
              }}
            >
              {t("affectedSave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("discardDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("keepEditing")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => router.push("/settings")}>
              {t("discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ── Music area ────────────────────────────────────────────────

function MusicPanel({
  music,
  onChange,
  onDelete,
}: {
  music: FloorPlanRect
  onChange: (change: Partial<FloorPlanRect>) => void
  onDelete: () => void
}) {
  const t = useTranslations("planEditor")
  const ts = useTranslations("settings")

  return (
    <div className="w-full space-y-4 rounded-xl border bg-card p-4 lg:w-72">
      <p className="font-semibold">{t("music")}</p>
      <div className="grid grid-cols-2 gap-3">
        <SizeInput
          id="music-length"
          label={ts("length")}
          value={music.width}
          onChange={(width) => onChange({ width })}
        />
        <SizeInput
          id="music-width"
          label={ts("width")}
          value={music.height}
          onChange={(height) => onChange({ height })}
        />
      </div>
      <div className="grid gap-2">
        <Button
          variant="outline"
          className="h-11"
          onClick={() => onChange({ rotation: (music.rotation + 45) % 360 })}
        >
          <RotateCwIcon />
          {t("rotate")}
        </Button>
        <Button variant="destructive" className="h-11" onClick={onDelete}>
          <Trash2Icon />
          {t("delete")}
        </Button>
      </div>
    </div>
  )
}

/** Applies valid sizes while typing and falls back to the last valid one on blur. */
function SizeInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string
  label: string
  value: number
  onChange: (value: number) => void
}) {
  const [text, setText] = useState(String(value))

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={MUSIC_MIN}
        max={MUSIC_MAX}
        value={text}
        className="h-11 tabular-nums"
        onChange={(e) => {
          setText(e.target.value)
          const size = Math.round(Number(e.target.value))
          if (size >= MUSIC_MIN && size <= MUSIC_MAX) onChange(size)
        }}
        onBlur={() => setText(String(value))}
      />
    </div>
  )
}

// ── Selected table ────────────────────────────────────────────

function TablePanel({
  table,
  onChange,
  onDuplicate,
  onDelete,
}: {
  table: FloorPlanTable
  onChange: (change: Partial<FloorPlanTable>) => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const t = useTranslations("planEditor")
  const tEdge = useTranslations("floorplan.edge")
  const [label, setLabel] = useState(table.label)

  function setSeats(edge: EdgeId, seatCount: number) {
    onChange({ edges: { ...table.edges, [edge]: { seatCount } } })
  }

  return (
    <div className="w-full space-y-4 rounded-xl border bg-card p-4 lg:w-72">
      <div className="space-y-2">
        <Label htmlFor="table-name">{t("tableName")}</Label>
        <Input
          id="table-name"
          value={label}
          maxLength={50}
          className="h-11"
          onChange={(e) => {
            setLabel(e.target.value)
            if (e.target.value.trim()) onChange({ label: e.target.value.trim() })
          }}
          onBlur={() => setLabel(table.label)}
        />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("seats")}</p>
        {EDGES.map((edge) => {
          const side = tEdge(visibleSide(edge, table.rotation))
          const count = table.edges[edge].seatCount
          return (
            <div key={edge} className="flex items-center gap-2">
              <span className="flex-1 text-sm">{side}</span>
              <Button
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={`${side}: ${t("less")}`}
                disabled={count <= 0}
                onClick={() => setSeats(edge, count - 1)}
              >
                <MinusIcon />
              </Button>
              <span className="w-6 text-center font-semibold tabular-nums">{count}</span>
              <Button
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={`${side}: ${t("more")}`}
                disabled={count >= 20}
                onClick={() => setSeats(edge, count + 1)}
              >
                <PlusIcon />
              </Button>
            </div>
          )
        })}
      </div>

      <div className="grid gap-2">
        <Button
          variant="outline"
          className="h-11"
          onClick={() => onChange({ rotation: (table.rotation + 45) % 360 })}
        >
          <RotateCwIcon />
          {t("rotate")}
        </Button>
        <Button variant="outline" className="h-11" onClick={onDuplicate}>
          <CopyIcon />
          {t("duplicate")}
        </Button>
        <Button variant="destructive" className="h-11" onClick={onDelete}>
          <Trash2Icon />
          {t("delete")}
        </Button>
      </div>
    </div>
  )
}

// ── Rows of tables ────────────────────────────────────────────

function RowsDialog({
  open,
  onOpenChange,
  settings,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: Settings
  onCreate: (options: RowOptions) => void
}) {
  const t = useTranslations("planEditor")
  const tc = useTranslations("common")

  const fields = [
    { name: "rows", label: t("rowCount"), min: 1, max: 20, value: 4 },
    { name: "tablesPerRow", label: t("tablesPerRow"), min: 1, max: 25, value: 4 },
    { name: "seatsPerSide", label: t("seatsPerSide"), min: 0, max: 20, value: chairsPerSide(settings) },
    // Chairs back to back plus an aisle
    { name: "gap", label: t("gap"), min: 0, max: 1000, value: 2 * settings.chair_length + 90 },
  ]

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    onCreate({
      rows: Number(form.get("rows")),
      tablesPerRow: Number(form.get("tablesPerRow")),
      seatsPerSide: Number(form.get("seatsPerSide")),
      gap: Number(form.get("gap")),
      direction: form.get("direction") as RowOptions["direction"],
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("rowsTitle")}</DialogTitle>
          <DialogDescription>{t("rowsDescription")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {fields.map((field) => (
            <div key={field.name} className="space-y-2">
              <Label htmlFor={`rows-${field.name}`}>{field.label}</Label>
              <Input
                id={`rows-${field.name}`}
                name={field.name}
                type="number"
                inputMode="numeric"
                min={field.min}
                max={field.max}
                defaultValue={field.value}
                required
                className="h-11 tabular-nums"
              />
            </div>
          ))}
          <fieldset>
            <legend className="text-sm font-medium">{t("direction")}</legend>
            {(["along", "across"] as const).map((direction) => (
              <label key={direction} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="radio"
                  name="direction"
                  value={direction}
                  defaultChecked={direction === "along"}
                  className="size-5 accent-primary"
                />
                {t(direction)}
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" className="h-11">
              {t("createRows")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
