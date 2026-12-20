const ISO_LENGTH = 10 // 2026-12-20

/**
 * The text of an ISO date being typed, one character at a time: a digit in each digit place and a dash in the two dash places.
 * Returns the longer text, or null when the character does not belong at the next place.
 */
export function acceptIsoChar(typed: string, char: string): string | null {
    if (typed.length >= ISO_LENGTH) return null
    const isDashPlace = typed.length === 4 || typed.length === 7
    const fits = isDashPlace ? char === '-' : /^\d$/.test(char)
    return fits ? typed + char : null
}

/** A complete ISO date (2026-12-20) as a local date, or null for anything else, including a day the month does not have. */
export function parseIsoDate(text: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim())
    if (!match) return null
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    const date = new Date(year, month - 1, day)
    const unchanged = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    return unchanged ? date : null
}
