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

// No lookbehind here, older iPhones cannot parse it
const TABLE_IN_TEXT =
  /(^|[^\p{L}\d])(?:a[mn]\s+)?(?:tisch|table|t)\.?\s*(?:nr\.?|no\.?|#)?\s*0*(\d{1,4})(?![\p{L}\d])/iu
const NUMBER_IN_TEXT = /(^|[^\p{L}\d])(?:nr\.?\s*|#\s*)?0*(\d{1,4})(?![\p{L}\d])/giu

/**
 * Find a table typed along with a guest's name, as in "Max Mustermann, Tisch 5"
 * or "Max Mustermann 5". Returns null if there is none, if several numbers make
 * it ambiguous, or if no name would be left.
 */
export function splitGuestInput(input: string): { name: string; table: string } | null {
  let match = input.match(TABLE_IN_TEXT)
  if (!match) {
    const numbers = [...input.matchAll(NUMBER_IN_TEXT)]
    if (numbers.length !== 1) return null
    match = numbers[0]
  }

  const start = match.index ?? 0
  const name = `${input.slice(0, start)}${match[1]} ${input.slice(start + match[0].length)}`
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,;])/g, "$1")
    .replace(/^[\s,;:/|–.-]+|[\s,;:/|–-]+$/g, "")
  if (!/\p{L}{2}/u.test(name)) return null
  return { name, table: `Tisch ${match[2]}` }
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
