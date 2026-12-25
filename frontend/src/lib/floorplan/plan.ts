import type { EdgeId, FloorPlanRect, FloorPlanTable, Settings } from "@/lib/types"
import { generateId } from "./constants"
import { rotatePoint } from "./geometry"
import type { FurnishedHall as Hall, Point } from "./hall"

const SNAP_DISTANCE = 15
const GRID = 5
/** Tables may touch, and scanned positions are not exact to the centimetre. */
const TOLERANCE = 1
/** Space between the table edge and a chair. */
export const CHAIR_GAP = 3

export type TableProblem = "outside" | "stage" | "overlap" | "crowded" | "chairs" | "music"

/** One logical table always consists of two physical tables. */
export const TABLES_PER_UNIT = 2

/** Size of one logical table, i.e. of its two physical tables together. */
export function unitSize(settings: Settings): { width: number; height: number } {
  const { table_length: length, table_width: width } = settings
  return settings.table_arrangement === "end_to_end"
    ? { width: length * TABLES_PER_UNIT, height: width }
    : { width: length, height: width * TABLES_PER_UNIT }
}

/** Plans store no reliable size: the tables always have the size from the settings. */
export function withTableSize(tables: FloorPlanTable[], settings: Settings): FloorPlanTable[] {
  return tables.map((t) => ({ ...t, ...unitSize(settings) }))
}

export function createTable(
  settings: Settings,
  label: string,
  position: Point,
  seatsPerSide: number,
  rotation = 0
): FloorPlanTable {
  return {
    id: `table-${generateId()}`,
    label,
    ...position,
    ...unitSize(settings),
    rotation,
    edges: {
      top: { seatCount: seatsPerSide },
      right: { seatCount: 0 },
      bottom: { seatCount: seatsPerSide },
      left: { seatCount: 0 },
    },
  }
}

/** How many chairs fit along the long side of a table, with nobody sitting at the joint. */
export function chairsPerSide(settings: Settings): number {
  const perTable = Math.floor(settings.table_length / settings.chair_width)
  const tablesPerSide = settings.table_arrangement === "end_to_end" ? TABLES_PER_UNIT : 1
  return Math.min(20, perTable * tablesPerSide)
}

/** Rectangle around the center of t, given in the axes of t, as hall coordinates. */
function rotatedRect(t: FloorPlanRect, x1: number, y1: number, x2: number, y2: number): Point[] {
  return [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ].map(([dx, dy]) => rotatePoint(t.x + dx, t.y + dy, t.x, t.y, t.rotation))
}

function rectCorners(t: FloorPlanRect): Point[] {
  return rotatedRect(t, -t.width / 2, -t.height / 2, t.width / 2, t.height / 2)
}

/** One rectangle for the chairs along each occupied edge. */
function chairAreas(t: FloorPlanTable, settings: Settings): Point[][] {
  const w = t.width / 2
  const h = t.height / 2
  const depth = CHAIR_GAP + settings.chair_length
  // From the first to the last chair, see computeSeatsForTable
  const reach = (count: number, length: number) =>
    ((count - 1) * length) / count / 2 + settings.chair_width / 2

  const areas: Point[][] = []
  const { top, right, bottom, left } = t.edges
  if (top.seatCount) {
    const r = reach(top.seatCount, t.width)
    areas.push(rotatedRect(t, -r, -h - depth, r, -h))
  }
  if (bottom.seatCount) {
    const r = reach(bottom.seatCount, t.width)
    areas.push(rotatedRect(t, -r, h, r, h + depth))
  }
  if (left.seatCount) {
    const r = reach(left.seatCount, t.height)
    areas.push(rotatedRect(t, -w - depth, -r, -w, r))
  }
  if (right.seatCount) {
    const r = reach(right.seatCount, t.height)
    areas.push(rotatedRect(t, w, -r, w + depth, r))
  }
  return areas
}

/** Axis-aligned box around the rotated rectangle. */
function boundingBox(t: FloorPlanRect) {
  const corners = rectCorners(t)
  const xs = corners.map((p) => p.x)
  const ys = corners.map((p) => p.y)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}

/** Separating axis test for convex polygons. */
function polygonsOverlap(a: Point[], b: Point[]): boolean {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i]
      const q = polygon[(i + 1) % polygon.length]
      const length = Math.hypot(q.x - p.x, q.y - p.y)
      const nx = (q.y - p.y) / length
      const ny = (p.x - q.x) / length
      const project = (points: Point[]) => points.map((c) => c.x * nx + c.y * ny)
      const pa = project(a)
      const pb = project(b)
      if (
        Math.max(...pa) - Math.min(...pb) <= TOLERANCE ||
        Math.max(...pb) - Math.min(...pa) <= TOLERANCE
      ) {
        return false
      }
    }
  }
  return true
}

/** What stands in the hall in front of the stage wall: the apron with its side stairs, and the center stairs. */
function stageObstacles(hall: Hall): Point[][] {
  const left = Math.min(...hall.stage.map((p) => p.x))
  const front = hall.stage.filter((p) => p.x === left).map((p) => p.y)
  const box = (x1: number, y1: number, x2: number, y2: number): Point[] => [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ]
  const stairs = hall.centerStairs
  return [
    box(left, Math.min(...front), hall.width, Math.max(...front)),
    box(stairs.x, stairs.y, stairs.x + stairs.width, stairs.y + stairs.height),
  ]
}

/** Find tables that cannot stand where the plan puts them. */
export function findProblems(
  tables: FloorPlanTable[],
  hall: Hall,
  settings: Settings,
  music: FloorPlanRect | null
): Map<string, TableProblem> {
  const problems = new Map<string, TableProblem>()
  const obstacles = stageObstacles(hall)
  const musicCorners = music && rectCorners(music)
  const size = unitSize(settings)
  const shapes = tables.map((table) => ({
    table,
    top: rectCorners(table),
    chairs: chairAreas(table, settings),
  }))
  // Tables farther apart than this cannot touch, not even with their chairs
  const reach =
    Math.hypot(size.width, size.height) +
    2 * (settings.chair_length + settings.chair_width + CHAIR_GAP)

  const isOutside = (polygon: Point[]) => leavesHall(polygon, hall)
  const hitsStage = (polygon: Point[]) => obstacles.some((o) => polygonsOverlap(polygon, o))

  for (const { table, top, chairs } of shapes) {
    const near = shapes.filter(
      (o) => o.table !== table && Math.hypot(o.table.x - table.x, o.table.y - table.y) < reach
    )
    const crowded = (Object.keys(table.edges) as EdgeId[]).some((edge) => {
      const length = edge === "top" || edge === "bottom" ? table.width : table.height
      return table.edges[edge].seatCount * settings.chair_width > length
    })

    if (isOutside(top)) problems.set(table.id, "outside")
    else if (hitsStage(top)) problems.set(table.id, "stage")
    else if (near.some((o) => polygonsOverlap(top, o.top))) problems.set(table.id, "overlap")
    else if (musicCorners && [top, ...chairs].some((s) => polygonsOverlap(s, musicCorners)))
      problems.set(table.id, "music")
    else if (crowded) problems.set(table.id, "crowded")
    else if (
      chairs.some(
        (c) =>
          isOutside(c) ||
          hitsStage(c) ||
          near.some((o) => [o.top, ...o.chairs].some((other) => polygonsOverlap(c, other)))
      )
    )
      problems.set(table.id, "chairs")
  }

  return problems
}

function leavesHall(polygon: Point[], hall: Hall): boolean {
  return polygon.some(
    (p) =>
      p.x < -TOLERANCE ||
      p.y < -TOLERANCE ||
      p.x > hall.width + TOLERANCE ||
      p.y > hall.height + TOLERANCE
  )
}

/** The music may stand on the hall floor or on the stage, but not across the stage front. */
export function isMusicMisplaced(music: FloorPlanRect, hall: Hall): boolean {
  const corners = rectCorners(music)
  const front = Math.min(...hall.stage.map((p) => p.x))
  const back = Math.max(...hall.stage.map((p) => p.x))
  const onStage = corners.every(
    (p) => p.x >= front && p.x <= back && p.y >= 0 && p.y <= hall.height
  )
  if (onStage) return false
  return (
    leavesHall(corners, hall) || stageObstacles(hall).some((o) => polygonsOverlap(corners, o))
  )
}

/** Align a dragged item with the edges and centers of nearby items, else with the grid. */
export function snapRect(item: FloorPlanRect, others: FloorPlanRect[]): Point {
  const box = boundingBox(item)
  const own = {
    x: [box.left, item.x, box.right],
    y: [box.top, item.y, box.bottom],
  }
  let dx: number | null = null
  let dy: number | null = null

  for (const other of others) {
    const o = boundingBox(other)
    for (const target of [o.left, other.x, o.right]) {
      for (const edge of own.x) {
        const d = target - edge
        if (Math.abs(d) <= SNAP_DISTANCE && (dx === null || Math.abs(d) < Math.abs(dx))) dx = d
      }
    }
    for (const target of [o.top, other.y, o.bottom]) {
      for (const edge of own.y) {
        const d = target - edge
        if (Math.abs(d) <= SNAP_DISTANCE && (dy === null || Math.abs(d) < Math.abs(dy))) dy = d
      }
    }
  }

  const toGrid = (v: number) => Math.round(v / GRID) * GRID
  return {
    x: dx === null ? toGrid(item.x) : item.x + dx,
    y: dy === null ? toGrid(item.y) : item.y + dy,
  }
}

/** First spot in the hall where a rectangle of the given size fits. */
export function findFreeSpot(
  size: { width: number; height: number },
  tables: FloorPlanTable[],
  music: FloorPlanRect | null,
  hall: Hall,
  settings: Settings
): Point {
  const occupied = [
    ...tables.flatMap((t) => [rectCorners(t), ...chairAreas(t, settings)]),
    ...stageObstacles(hall),
    ...(music ? [rectCorners(music)] : []),
  ]
  const { width: w, height: h } = size
  for (let y = h / 2 + 50; y <= hall.height - h / 2; y += 50) {
    for (let x = w / 2 + 50; x <= hall.width - w / 2; x += 50) {
      const spot = rectCorners({ x, y, ...size, rotation: 0 })
      if (!occupied.some((o) => polygonsOverlap(spot, o))) return { x, y }
    }
  }
  return { x: hall.width / 2, y: hall.height / 2 }
}

/** Size of an unrotated table including chairs on both long sides. */
export function unitSizeWithChairs(settings: Settings): { width: number; height: number } {
  const { width, height } = unitSize(settings)
  return { width, height: height + 2 * (settings.chair_length + CHAIR_GAP) }
}

export interface RowOptions {
  rows: number
  tablesPerRow: number
  seatsPerSide: number
  /** Distance between the table tops of two neighbouring rows. */
  gap: number
  /** Rows running towards the stage or parallel to it. */
  direction: "along" | "across"
}

/** Fill the hall with even rows of touching tables, centered in front of the stage stairs. */
export function createRows(
  options: RowOptions,
  hall: Hall,
  settings: Settings,
  label: (number: number) => string
): FloorPlanTable[] {
  const { rows, tablesPerRow, seatsPerSide, gap, direction } = options
  const centerX = hall.centerStairs.x / 2
  const centerY = hall.height / 2
  const size = unitSize(settings)
  const pitch = size.height + gap
  const tables: FloorPlanTable[] = []

  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < tablesPerRow; i++) {
      const lengthwise = (i - (tablesPerRow - 1) / 2) * size.width
      const crosswise = (row - (rows - 1) / 2) * pitch
      const position =
        direction === "along"
          ? { x: centerX + lengthwise, y: centerY + crosswise }
          : { x: centerX + crosswise, y: centerY + lengthwise }
      tables.push(
        createTable(
          settings,
          label(tables.length + 1),
          position,
          seatsPerSide,
          direction === "along" ? 0 : 90
        )
      )
    }
  }
  return tables
}
