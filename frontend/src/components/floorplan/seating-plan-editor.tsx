"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  ArrowLeftIcon,
  CopyIcon,
  Loader2Icon,
  MinusIcon,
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
import { HallPlan } from "@/components/floorplan/hall-plan"
import { TableShape } from "@/components/floorplan/table-shape"
import { apiFetch } from "@/lib/api"
import { generateId, getTotalSeatCount } from "@/lib/floorplan"
import { buildHall } from "@/lib/floorplan/hall"
import {
  chairsPerSide,
  createRows,
  createTable,
  findFreeSpot,
  findProblems,
  snapTable,
  withTableSize,
  type RowOptions,
} from "@/lib/floorplan/plan"
import { toast } from "sonner"
import type { EdgeId, FloorPlanTable, SeatingPlan, Settings } from "@/lib/types"

const EDGES: EdgeId[] = ["top", "right", "bottom", "left"]
const MAX_ZOOM = 6
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-5, 0],
  ArrowRight: [5, 0],
  ArrowUp: [0, -5],
  ArrowDown: [0, 5],
}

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
  const ts = useTranslations("settings")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const router = useRouter()

  const [name, setName] = useState(plan.name)
  const [tables, setTables] = useState(() => withTableSize(plan.layout.tables, settings))
  const [version, setVersion] = useState(plan.version)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [rowsOpen, setRowsOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  // Offset between the pointer and the center of the dragged table
  const drag = useRef<{ id: string; dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(null)

  const hall = useMemo(() => buildHall(settings.hall_length, settings.hall_width), [settings])
  const problems = useMemo(() => findProblems(tables, hall, settings), [tables, hall, settings])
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

  function handlePointerDown(e: React.PointerEvent<SVGGElement>, table: FloorPlanTable) {
    if (e.button !== 0) return
    const point = toPlan(e)
    if (!point) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: table.id,
      dx: point.x - table.x,
      dy: point.y - table.y,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    }
    setSelectedId(table.id)
  }

  function handlePointerMove(e: React.PointerEvent<SVGGElement>, table: FloorPlanTable) {
    const d = drag.current
    if (d?.id !== table.id) return
    // A tap selects the table and must not move it
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return
    d.moved = true
    const point = toPlan(e)
    if (!point) return
    const moved = { ...table, x: point.x - d.dx, y: point.y - d.dy }
    const position = snapTable(moved, tables.filter((other) => other.id !== table.id))
    changeTable(table.id, () => position)
  }

  function handleKeyDown(e: React.KeyboardEvent, table: FloorPlanTable) {
    if (e.key in ARROWS) {
      const [dx, dy] = ARROWS[e.key]
      changeTable(table.id, (tb) => ({ x: tb.x + dx, y: tb.y + dy }))
    } else if (e.key === "Delete" || e.key === "Backspace") {
      removeTable(table.id)
    } else if (e.key === "Enter" || e.key === " ") {
      setSelectedId(table.id)
    } else {
      return
    }
    e.preventDefault()
  }

  // ── Saving ──────────────────────────────────────────────────

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const saved = await apiFetch<SeatingPlan>(`/seating-plans/${plan.id}`, {
        method: "PUT",
        body: JSON.stringify({ name, layout: { tables }, version }),
      })
      setName(saved.name)
      setVersion(saved.version)
      setDirty(false)
      toast.success(t("saved"))
    } catch (err) {
      const conflict = (err as { status?: number }).status === 409
      toast.error(conflict ? t("conflict") : te("saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const stock = [
    { label: t("tables"), used: tables.length, available: settings.table_count },
    { label: t("chairs"), used: chairCount, available: settings.chair_count },
  ]

  // Inert while saving, so that no edit is mistaken for a saved one
  return (
    <div className="space-y-4 p-4 md:p-6" inert={saving}>
      <form onSubmit={handleSave} className="flex items-end gap-2">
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
              createTable(settings, nextLabel(), findFreeSpot(tables, hall, settings), chairsPerSide(settings))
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

      {problems.size > 0 && (
        <p role="status" className="text-sm text-destructive">
          {t("problems", { count: problems.size })}{" "}
          {[...new Set(problems.values())].map((problem) => t(problem === "chairs" ? "blockedChairs" : problem)).join(", ")}
        </p>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="max-h-[75vh] overflow-auto rounded-xl border bg-background">
            <div style={{ width: `${zoom * 100}%` }}>
              <HallPlan hall={hall} className="block w-full select-none">
                {tables.map((table) => (
                  <g
                    key={table.id}
                    role="button"
                    tabIndex={0}
                    aria-label={table.label}
                    aria-pressed={table.id === selectedId}
                    className="cursor-move outline-none focus-visible:opacity-70"
                    style={{ touchAction: "none" }}
                    onPointerDown={(e) => handlePointerDown(e, table)}
                    onPointerMove={(e) => handlePointerMove(e, table)}
                    onPointerUp={() => (drag.current = null)}
                    onPointerCancel={() => (drag.current = null)}
                    onKeyDown={(e) => handleKeyDown(e, table)}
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

        {selected && (
          <TablePanel
            key={selected.id}
            table={selected}
            onChange={(change) => changeTable(selected.id, () => change)}
            onDuplicate={() =>
              addTable({
                ...selected,
                ...findFreeSpot(tables, hall, settings),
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
    { name: "tablesPerRow", label: t("tablesPerRow"), min: 1, max: 25, value: 8 },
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
