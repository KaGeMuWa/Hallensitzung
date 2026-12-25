import type { Settings } from "@/lib/types"

/**
 * Geometry of the hall, digitized from the scanned architect's plan (1:100).
 *
 * All values are centimetres. The origin is the inner corner between the
 * window front (y = 0) and the kitchen wall (x = 0); the stage is at the far
 * right. Positions were measured in the scan and are accurate to about 5-10 cm.
 * buildHall() fits this plan to the hall size entered in the settings.
 */

export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  width: number
  height: number
}

export type OpeningKind = "exit" | "door" | "gate" | "window"

export interface HallOpening {
  id: string
  kind: OpeningKind
  /** Wall of the hall that contains the opening. */
  side: "top" | "bottom" | "left"
  /** Start and end along the wall. */
  from: number
  to: number
}

export interface Hall {
  /** Inner size of the hall, excluding the stage behind the proscenium. */
  width: number
  height: number
  walls: Rect[]
  columns: Rect[]
  openings: HallOpening[]
  /** Outline of the stage including the apron that reaches into the hall. */
  stage: Point[]
  /** Fixed stairs at the side of the stage */
  stageStairs: Rect & { steps: number }
}

/** The hall as it is furnished, with the stairs from the settings. */
export interface FurnishedHall extends Hall {
  /** Stairs in the middle of the hall, leading from the floor onto the stage */
  centerStairs: Rect & { steps: number }
}

const WIDTH = 2412
const HEIGHT = 1523
const STAGE_BACK = 3127

const PLAN: Hall = {
  width: WIDTH,
  height: HEIGHT,
  walls: [
    // Kitchen side
    { x: -30, y: -30, width: 30, height: 584 },
    { x: -30, y: 703, width: 30, height: 710 },
    // Storage side
    { x: -30, y: HEIGHT, width: 346, height: 30 },
    { x: 626, y: HEIGHT, width: 71, height: 30 },
    { x: 2062, y: HEIGHT, width: 32, height: 30 },
    { x: 2193, y: HEIGHT, width: 95, height: 30 },
    { x: 2401, y: HEIGHT, width: STAGE_BACK + 30 - 2401, height: 30 },
    // Stage
    { x: WIDTH, y: -30, width: STAGE_BACK + 30 - WIDTH, height: 30 },
    { x: STAGE_BACK, y: 0, width: 30, height: HEIGHT },
    { x: WIDTH, y: 0, width: 18, height: 255 },
    { x: WIDTH, y: 1287, width: 18, height: HEIGHT - 1287 },
  ],
  columns: [
    { x: 325, y: -30, width: 24, height: 30 },
    { x: 669, y: -30, width: 24, height: 30 },
    { x: 1025, y: -30, width: 24, height: 30 },
    { x: 1365, y: -30, width: 24, height: 30 },
    { x: 1711, y: -30, width: 24, height: 30 },
    { x: 2061, y: -30, width: 24, height: 30 },
    { x: 1015, y: HEIGHT, width: 30, height: 30 },
    { x: 1366, y: HEIGHT, width: 30, height: 30 },
    { x: 1716, y: HEIGHT, width: 30, height: 30 },
  ],
  openings: [
    { id: "window-1", kind: "window", side: "top", from: 0, to: 325 },
    { id: "exit-window-left", kind: "exit", side: "top", from: 415, to: 608 },
    { id: "window-2", kind: "window", side: "top", from: 693, to: 1025 },
    { id: "window-3", kind: "window", side: "top", from: 1049, to: 1365 },
    { id: "window-4", kind: "window", side: "top", from: 1389, to: 1711 },
    { id: "exit-window-right", kind: "exit", side: "top", from: 1799, to: 1997 },
    { id: "window-5", kind: "window", side: "top", from: 2085, to: WIDTH },
    // Fixed panels next to the exit doors
    { id: "panel-exit-left-a", kind: "window", side: "top", from: 349, to: 415 },
    { id: "panel-exit-left-b", kind: "window", side: "top", from: 608, to: 669 },
    { id: "panel-exit-right-a", kind: "window", side: "top", from: 1735, to: 1799 },
    { id: "panel-exit-right-b", kind: "window", side: "top", from: 1997, to: 2061 },
    { id: "panel-foyer-a", kind: "window", side: "bottom", from: 316, to: 371 },
    { id: "panel-foyer-b", kind: "window", side: "bottom", from: 573, to: 626 },
    { id: "door-kitchen", kind: "door", side: "left", from: 554, to: 703 },
    { id: "door-staircase", kind: "door", side: "left", from: 1413, to: HEIGHT },
    { id: "exit-foyer", kind: "exit", side: "bottom", from: 371, to: 573 },
    { id: "gate-1", kind: "gate", side: "bottom", from: 697, to: 1015 },
    { id: "gate-2", kind: "gate", side: "bottom", from: 1045, to: 1366 },
    { id: "gate-3", kind: "gate", side: "bottom", from: 1396, to: 1716 },
    { id: "gate-4", kind: "gate", side: "bottom", from: 1746, to: 2062 },
    { id: "window-control", kind: "window", side: "bottom", from: 2094, to: 2193 },
    { id: "exit-stage", kind: "exit", side: "bottom", from: 2288, to: 2401 },
  ],
  stage: [
    { x: 2298, y: 117 },
    { x: 2332, y: 117 },
    { x: 2332, y: 246 },
    { x: WIDTH, y: 246 },
    { x: WIDTH, y: 255 },
    { x: WIDTH + 18, y: 255 },
    { x: WIDTH + 18, y: 0 },
    { x: STAGE_BACK, y: 0 },
    { x: STAGE_BACK, y: HEIGHT },
    { x: WIDTH + 18, y: HEIGHT },
    { x: WIDTH + 18, y: 1287 },
    { x: 2298, y: 1287 },
  ],
  stageStairs: { x: 2332, y: 133, width: 80, height: 113, steps: 5 },
}

/**
 * Fit the plan to the measured size of the hall. Doors and columns move
 * proportionally along their wall; wall thickness and stage depth are kept.
 */
export function buildHall(settings: Settings): FurnishedHall {
  const { hall_length: length, hall_width: width } = settings
  const fit = (v: number, planSize: number, size: number) => {
    if (v <= 0) return v
    if (v >= planSize) return v + size - planSize
    return Math.round((v * size) / planSize)
  }
  const fitX = (x: number) => fit(x, WIDTH, length)
  const fitY = (y: number) => fit(y, HEIGHT, width)
  // The stage and its apron move with the far wall
  const shiftX = (x: number) => x + length - WIDTH

  const fitRect = (r: Rect): Rect => {
    const x = fitX(r.x)
    const y = fitY(r.y)
    return { x, y, width: fitX(r.x + r.width) - x, height: fitY(r.y + r.height) - y }
  }

  const stairs = PLAN.stageStairs
  const stairsTop = fitY(stairs.y)
  const stage = PLAN.stage.map((p) => ({ x: shiftX(p.x), y: fitY(p.y) }))
  return {
    width: length,
    height: width,
    walls: PLAN.walls.map(fitRect),
    columns: PLAN.columns.map(fitRect),
    openings: PLAN.openings.map((o) => {
      const along = o.side === "left" ? fitY : fitX
      return { ...o, from: along(o.from), to: along(o.to) }
    }),
    stage,
    centerStairs: {
      x: Math.min(...stage.map((p) => p.x)) - settings.stairs_depth,
      y: (width - settings.stairs_width) / 2,
      width: settings.stairs_depth,
      height: settings.stairs_width,
      steps: settings.stairs_steps,
    },
    stageStairs: {
      ...stairs,
      x: shiftX(stairs.x),
      y: stairsTop,
      height: fitY(stairs.y + stairs.height) - stairsTop,
    },
  }
}
