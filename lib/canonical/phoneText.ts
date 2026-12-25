/**
 * Finding typed text in a name as the iPhone does (inside `lib/canonical` only): capitals do not count, accents do, and an
 * accented letter is one letter, however it was typed or stored. So "e" does not find "é", nor "i" the "İ" of "İpek".
 */

/** An accent that stands as its own character after its letter. */
const ACCENT = /^[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/

/** In lower case, with each letter and its accent as one character where there is one. */
export function phoneText(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().normalize('NFC')
}

/** Whether `text` holds `part`, both as `phoneText` gives them. */
export function phoneTextHolds(text: string, part: string): boolean {
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + 1)) {
    if (!ACCENT.test(text.slice(at + part.length))) return true
  }
  return false
}

/** Whether `text` starts with `part`, both as `phoneText` gives them. */
export function phoneTextStarts(text: string, part: string): boolean {
  return text.startsWith(part) && !ACCENT.test(text.slice(part.length))
}
