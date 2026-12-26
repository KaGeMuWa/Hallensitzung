import type { FloorPlanTable, Person } from "@/lib/types"

/**
 * Bring a table name into the form "Tisch 5" if it is just a number in some
 * notation, such as "5", "tisch5" or "Tisch Nr. 05". Other names stay as they are.
 * Keep in sync with formatTableName in backend/internal/handler/tablename.go.
 */
export function formatTableName(name: string): string {
  const trimmed = name.trim()
  const match = trimmed.match(/^(?:tisch|table|t)?\.?\s*(?:nr\.?|no\.?|#)?\s*0*(\d{1,4})\.?$/i)
  return match ? `Tisch ${match[1]}` : trimmed
}

/** Key to compare table names regardless of notation and case. */
function tableKey(name: string): string {
  return formatTableName(name).toLowerCase()
}

const collator = new Intl.Collator("de", { numeric: true })

/** Tables in ascending order of their number. */
export function sortTables(tables: FloorPlanTable[]): FloorPlanTable[] {
  return [...tables].sort((a, b) =>
    collator.compare(formatTableName(a.label), formatTableName(b.label))
  )
}

/** Split guests by the table they booked. Guests without a table of the plan end up in `others`. */
export function groupByBookedTable(persons: Person[], tables: FloorPlanTable[]) {
  const tableIds = new Map<string, string>()
  for (const table of tables) {
    const key = tableKey(table.label)
    if (!tableIds.has(key)) tableIds.set(key, table.id)
  }

  const byTable = new Map<string, Person[]>()
  const others: Person[] = []
  for (const person of persons) {
    const tableId = person.booked_table ? tableIds.get(tableKey(person.booked_table)) : undefined
    if (tableId === undefined) others.push(person)
    else byTable.set(tableId, [...(byTable.get(tableId) ?? []), person])
  }
  return { byTable, others }
}

/** Guests by name, with "Müller 2" before "Müller 10". */
export function sortPersons(persons: Person[]): Person[] {
  return [...persons].sort((a, b) => collator.compare(a.name, b.name))
}
