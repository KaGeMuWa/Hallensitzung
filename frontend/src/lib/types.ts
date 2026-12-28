export interface Event {
  id: string
  name: string
  event_date: string | null
  description: string
  created_by: string
  created_at: string
  updated_at: string
}

export interface FloorPlan {
  id: string
  event_id: string
  layout: FloorPlanLayout
  /** The plan the tables were copied from, if it still exists */
  seating_plan: Pick<SeatingPlan, "id" | "name"> | null
  version: number
  updated_at: string
}

export interface FloorPlanLayout {
  tables: FloorPlanTable[]
  shapes?: FloorPlanShape[]
  /** Area reserved for the music */
  music?: FloorPlanRect | null
  width: number
  height: number
}

/** Basic settings. Lengths are in centimetres; a null count is not recorded. */
export interface Settings {
  hall_length: number
  hall_width: number
  table_length: number
  table_width: number
  table_count: number | null
  chair_length: number
  chair_width: number
  chair_count: number | null
  /** Stairs in the middle of the stage front. */
  stairs_width: number
  stairs_depth: number
  stairs_steps: number
  /** How the two physical tables of one logical table stand. */
  table_arrangement: "end_to_end" | "side_by_side"
  updated_at: string
}

/** Reusable table arrangement that events copy into their floor plan. */
export interface SeatingPlan {
  id: string
  name: string
  layout: Pick<FloorPlanLayout, "tables" | "music">
  version: number
  created_at: string
  updated_at: string
}

// ── Edge-based table model ──────────────────────────────────

export type EdgeId = "top" | "right" | "bottom" | "left"

export interface EdgeConfig {
  seatCount: number
}

/** Rectangle given by its center, rotated in degrees. */
export interface FloorPlanRect {
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

export interface FloorPlanTable extends FloorPlanRect {
  id: string
  label: string
  edges: Record<EdgeId, EdgeConfig>
}

/** Computed at runtime from table geometry + edge config. Never persisted. */
export interface ComputedSeat {
  id: string        // globally unique: "tableId-edge-index"
  tableId: string
  edge: EdgeId
  index: number
  seatRef: string   // "edge-index" — stored in persons.seat_ref
  x: number         // world position (after rotation)
  y: number
  label: string     // seat number shown to people
}

// ── Decorative shapes (Phase 2 stub) ────────────────────────

export interface FloorPlanShape {
  id: string
  type: "rectangle" | "circle" | "line" | "polygon"
  x: number
  y: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  opacity: number
  width?: number
  height?: number
  radius?: number
  points?: number[]
}

// ── Legacy types (for migration) ────────────────────────────

export interface LegacyFloorPlanTable {
  id: string
  label: string
  x: number
  y: number
  shape: "round" | "rectangle"
  seats: LegacyFloorPlanSeat[]
  rotation?: number
  width?: number
  height?: number
  radius?: number
}

export interface LegacyFloorPlanSeat {
  id: string
  label: string
  angle?: number
  offsetX?: number
  offsetY?: number
}

// ── Person ──────────────────────────────────────────────────

export interface Person {
  id: string
  event_id: string
  name: string
  table_ref: string | null
  seat_ref: string | null
  booked_table: string | null
  /** Guest of honor: has a fixed seat and only swaps it with other guests of honor */
  honorary: boolean
  parked: boolean
  created_at: string
  updated_at: string
}

export interface User {
  id: string
  name: string
  email: string
  role: string
  email_verified: boolean
  created_at: string
  updated_at: string
}
