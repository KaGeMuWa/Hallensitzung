import type { FloorPlanTable, Person } from "@/lib/types"
import { computeSeatsForTable } from "./compute-seats"
import { groupByBookedTable } from "./table-name"

export interface SeatAssignment {
  person_id: string
  table_ref: string
  seat_ref: string
}

/**
 * Find seats for guests who have none. Guests only get a seat at the table they
 * booked. Those who booked no table fill what is left, in the order of `tables`.
 * Guests whose table is full or not part of the plan are left out, and so are
 * guests of honor: their seats are fixed and have to be chosen by hand.
 */
export function autoPlace(
  unassigned: Person[],
  tables: FloorPlanTable[],
  isTaken: (tableId: string, seatRef: string) => boolean
): SeatAssignment[] {
  const { byTable, others } = groupByBookedTable(
    unassigned.filter((person) => !person.honorary),
    tables
  )
  const withoutBooking = others.filter((person) => !person.booked_table?.trim())

  const assignments: SeatAssignment[] = []
  const free: Omit<SeatAssignment, "person_id">[] = []
  for (const table of tables) {
    const seats = computeSeatsForTable(table)
      .filter((seat) => !isTaken(table.id, seat.seatRef))
      .map((seat) => ({ table_ref: table.id, seat_ref: seat.seatRef }))
    const guests = byTable.get(table.id) ?? []
    seats.forEach((seat, i) => {
      if (i < guests.length) assignments.push({ person_id: guests[i].id, ...seat })
      else free.push(seat)
    })
  }
  withoutBooking.slice(0, free.length).forEach((person, i) => {
    assignments.push({ person_id: person.id, ...free[i] })
  })
  return assignments
}
