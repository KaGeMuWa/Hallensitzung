export const GRID_SIZE = 20
export const SNAP_THRESHOLD = 25
export const MIN_SCALE = 0.2
export const MAX_SCALE = 5
export const SEAT_RADIUS = 18
export const SEAT_OFFSET = 30
export const EXPAND_BTN_RADIUS = 14

export const GUIDE_COLOR = "rgba(204, 0, 0, 0.6)"

export const TABLE_COLORS = {
  fill: "rgba(204, 0, 0, 0.15)",
  stroke: "rgba(204, 0, 0, 0.5)",
  selectedStroke: "rgba(204, 0, 0, 0.9)",
  seatFill: "rgba(245, 245, 245, 0.08)",
  seatStroke: "rgba(245, 245, 245, 0.2)",
  seatOccupied: "rgba(204, 0, 0, 0.4)",
  seatOccupiedStroke: "rgba(204, 0, 0, 0.7)",
  text: "rgba(245, 245, 245, 0.7)",
  personText: "rgba(245, 245, 245, 0.9)",
  edgeActive: "rgba(204, 0, 0, 0.6)",
  assignHighlight: "rgba(204, 0, 0, 0.3)",
  assignStroke: "rgba(204, 0, 0, 0.8)",
} as const

export const DEFAULT_TABLE_WIDTH = 160
export const DEFAULT_TABLE_HEIGHT = 60

export function generateId(): string {
  return crypto.randomUUID().slice(0, 8)
}
