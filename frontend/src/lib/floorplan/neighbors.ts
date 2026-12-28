import type { FloorPlanTable } from "@/lib/types"
import { rotatePoint } from "./geometry"

export interface Neighbors {
  left?: FloorPlanTable
  right?: FloorPlanTable
}

/** Rotation of other as seen from table, from 0 up to 360 degrees. */
export function relativeRotation(table: FloorPlanTable, other: FloorPlanTable): number {
  return (((other.rotation - table.rotation) % 360) + 360) % 360
}

/**
 * The next tables beyond the short ends of a table, in the same row. Left and
 * right are meant with the table not rotated, the way the planner shows it.
 */
export function findNeighbors(table: FloorPlanTable, tables: FloorPlanTable[]): Neighbors {
  const result: Neighbors = {}
  const nearest = { left: Infinity, right: Infinity }

  for (const other of tables) {
    if (other.id === table.id) continue
    const position = rotatePoint(other.x, other.y, table.x, table.y, -table.rotation)
    const dx = position.x - table.x
    const dy = position.y - table.y
    const angle = (relativeRotation(table, other) * Math.PI) / 180
    const width = Math.abs(other.width * Math.cos(angle)) + Math.abs(other.height * Math.sin(angle))
    const height = Math.abs(other.width * Math.sin(angle)) + Math.abs(other.height * Math.cos(angle))

    // In the same row: next to the short end, not merely diagonally behind it
    const overlap = (table.height + height) / 2 - Math.abs(dy)
    if (overlap < Math.min(table.height, height) / 4) continue
    const gap = Math.abs(dx) - (table.width + width) / 2
    // Tables may touch, but not lie on top of each other
    if (gap < -table.width / 4) continue

    const side = dx < 0 ? "left" : "right"
    if (gap < nearest[side]) {
      nearest[side] = gap
      result[side] = other
    }
  }
  return result
}
