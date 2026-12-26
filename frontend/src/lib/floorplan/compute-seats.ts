import type { FloorPlanTable, ComputedSeat, EdgeId } from "@/lib/types"
import { SEAT_OFFSET } from "./constants"
import { rotatePoint } from "./geometry"

const EDGE_ORDER: EdgeId[] = ["top", "right", "bottom", "left"]

/**
 * Compute seat positions for a single table.
 * Seats are distributed evenly along each edge, then rotated.
 * The result is ordered by seat number, see seatNumber.
 * seatOffset is the distance between the table edge and the seat center.
 */
export function computeSeatsForTable(
  table: FloorPlanTable,
  seatOffset: number = SEAT_OFFSET
): ComputedSeat[] {
  return EDGE_ORDER.flatMap((edge) => computeEdgeSeats(table, edge, seatOffset)).sort(
    (a, b) => Number(a.label) - Number(b.label)
  )
}

/**
 * Seats are numbered from right to left, seen with the table not rotated:
 * odd numbers at the top, even numbers at the bottom. Seats at the short ends
 * follow after the highest of these numbers, first right, then left.
 */
function seatNumber(table: FloorPlanTable, edge: EdgeId, index: number): number {
  const top = table.edges.top.seatCount
  const bottom = table.edges.bottom.seatCount
  // The index runs clockwise: left to right at the top, right to left at the bottom
  if (edge === "top") return 2 * (top - 1 - index) + 1
  if (edge === "bottom") return 2 * (index + 1)

  const highest = Math.max(2 * top - 1, 2 * bottom, 0)
  if (edge === "right") return highest + 1 + index
  return highest + table.edges.right.seatCount + 1 + index
}

function computeEdgeSeats(
  table: FloorPlanTable,
  edge: EdgeId,
  seatOffset: number
): ComputedSeat[] {
  const { id: tableId, x: cx, y: cy, width: w, height: h, rotation } = table
  const count = table.edges[edge].seatCount
  const seats: ComputedSeat[] = []

  for (let i = 0; i < count; i++) {
    // Compute local position (before rotation) relative to table center
    const { lx, ly } = getLocalSeatPosition(edge, i, count, w, h, seatOffset)

    // Apply table rotation
    const rotated = rotatePoint(cx + lx, cy + ly, cx, cy, rotation)

    seats.push({
      id: `${tableId}-${edge}-${i}`,
      tableId,
      edge,
      index: i,
      seatRef: `${edge}-${i}`,
      x: rotated.x,
      y: rotated.y,
      label: String(seatNumber(table, edge, i)),
    })
  }

  return seats
}

function getLocalSeatPosition(
  edge: EdgeId,
  index: number,
  count: number,
  width: number,
  height: number,
  seatOffset: number
): { lx: number; ly: number } {
  switch (edge) {
    case "top": {
      // Seats above the table, distributed left-to-right
      const spacing = width / count
      return {
        lx: -width / 2 + spacing * (index + 0.5),
        ly: -height / 2 - seatOffset,
      }
    }
    case "bottom": {
      // Seats below the table, distributed right-to-left (clockwise)
      const spacing = width / count
      return {
        lx: width / 2 - spacing * (index + 0.5),
        ly: height / 2 + seatOffset,
      }
    }
    case "right": {
      // Seats to the right, distributed top-to-bottom
      const spacing = height / count
      return {
        lx: width / 2 + seatOffset,
        ly: -height / 2 + spacing * (index + 0.5),
      }
    }
    case "left": {
      // Seats to the left, distributed bottom-to-top (clockwise)
      const spacing = height / count
      return {
        lx: -width / 2 - seatOffset,
        ly: height / 2 - spacing * (index + 0.5),
      }
    }
  }
}

/** Get the total seat count for a table across all edges. */
export function getTotalSeatCount(table: FloorPlanTable): number {
  return EDGE_ORDER.reduce((sum, edge) => sum + table.edges[edge].seatCount, 0)
}
