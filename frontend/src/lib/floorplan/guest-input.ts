/** Most guests that can be added at once, see maxGroupSize in the backend. */
export const MAX_GROUP_SIZE = 50

const NUMBER_WORDS =
  "ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn zwanzig".split(" ")
const WORD = `(${NUMBER_WORDS.join("|")}|eins|eine)`
const PEOPLE = "(?:person(?:en)?|pers\\.?|leuten?|gast|gästen?|plätzen?|karten?|mal|x)"

// No lookbehind in here, older iPhones cannot parse it
const START = "(^|[^\\p{L}\\d])"
const END = "(?![\\p{L}\\d])"
const TABLE_WORD = "(?:tisch|table|t)\\.?\\s*(?:n(?:umme)?r\\.?|no\\.?|#)?\\s*"

const TABLE = new RegExp(`${START}(?:a[mn]\\s+)?${TABLE_WORD}0*(\\d{1,4})${END}`, "iu")
const COUNT = new RegExp(`${START}(?:(?:mit|für)\\s+)?0*([1-9]\\d{0,3})\\s*${PEOPLE}${END}`, "iu")
const NUMBER = new RegExp(`${START}(?:nr\\.?\\s*|#\\s*)?0*(\\d{1,4})${END}`, "giu")
// Dictation often writes small numbers as words
const TABLE_AS_WORD = new RegExp(`(${START}tisch\\s+(?:n(?:umme)?r\\.?\\s*)?)${WORD}${END}`, "giu")
const COUNT_AS_WORD = new RegExp(`${START}${WORD}(\\s*${PEOPLE}${END})`, "giu")

function wordToNumber(word: string): string {
  const index = NUMBER_WORDS.indexOf(word.toLowerCase())
  return String(index < 0 ? 1 : index + 1) // "eins" and "eine" are not in the list
}

/** Remove a match and tidy up the separators around it. */
function cut(text: string, match: RegExpMatchArray): string {
  const start = match.index ?? 0
  return `${text.slice(0, start)}${match[1]} ${text.slice(start + match[0].length)}`
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,;])/g, "$1")
    .replace(/^[\s,;:/|–.-]+|[\s,;:/|–-]+$/g, "")
}

const hasName = (text: string) => /\p{L}{2}/u.test(text)

export interface GuestInput {
  /** What stays in the name field: the name and the number of people, if given */
  text: string
  name: string
  table: string
  /** How many guests of this name to add */
  count: number
}

/**
 * Read what was typed or dictated for a new guest. A table typed along with the
 * name, as in "Max Mustermann, Tisch 5" or "Max Mustermann 5", is used if the
 * table field is empty. "Müller 4 Personen" stands for four guests.
 * Whatever is ambiguous or would leave no name stays part of the name.
 */
export function parseGuestInput(input: string, tableField: string): GuestInput {
  let text = input
    .trim()
    .replace(TABLE_AS_WORD, (_, before, _start, word) => before + wordToNumber(word))
    .replace(COUNT_AS_WORD, (_, start, word, after) => start + wordToNumber(word) + after)
  let table = tableField.trim()

  if (!table) {
    let match = text.match(TABLE)
    if (!match) {
      const count = text.match(COUNT)
      const from = count?.index ?? 0
      const to = count ? from + count[0].length : 0
      const numbers = [...text.matchAll(NUMBER)].filter(
        (n) => n.index + n[0].length <= from || n.index >= to
      )
      if (numbers.length === 1) match = numbers[0]
    }
    if (match) {
      const rest = cut(text, match)
      const count = rest.match(COUNT)
      if (hasName(count ? cut(rest, count) : rest)) {
        text = rest
        table = `Tisch ${match[2]}`
      }
    }
  }

  const count = text.match(COUNT)
  const name = count ? cut(text, count) : text
  // "5 Personen Tisch 3" has a table, but nobody's name
  const tableInName = name.match(TABLE)
  const onlyTable = tableInName !== null && !hasName(cut(name, tableInName))
  if (!count || onlyTable || !hasName(name)) return { text, name: text, table, count: 1 }
  return { text, name, table, count: Number(count[2]) }
}
