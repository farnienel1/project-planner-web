/**
 * Rulebook 1.194.2 §25 (owner, 26 Dec: "Add the warning"): pressing Generate overtime report. While the range is still
 * running the rulebook's warning comes first (`overtimeReportEarlyWarning`); it never blocks. One save at a time, so a
 * second press before the first has been answered does nothing.
 */
import { overtimeReportEarlyWarning, type OvertimeReportEarlyWarning } from '@/lib/canonical'

/** The question, and what it was asked about: the page may be showing another range by the time it is answered. */
export type EarlyReportQuestion = OvertimeReportEarlyWarning & { about: string }

/** The question while the page still shows what it was asked about; null once the range or the person changed. */
export function earlyReportQuestion(asked: EarlyReportQuestion | null, about: string): EarlyReportQuestion | null {
  return asked?.about === about ? asked : null
}

export function overtimeReportGenerator() {
  let saving = false
  const save = (work: () => Promise<void>): Promise<void> => {
    if (saving) return Promise.resolve()
    saving = true
    return work().finally(() => {
      saving = false
    })
  }
  return {
    /** Generate: the warning to show, with nothing saved yet; or null, and the report is being saved. */
    press(range: { about: string; rangeEnd: string; todayKey: string }, work: () => Promise<void>): EarlyReportQuestion | null {
      const warning = overtimeReportEarlyWarning(range)
      if (!warning) void save(work)
      return warning && { ...warning, about: range.about }
    },
    /** The warning's "Generate anyway". */
    anyway: save,
  }
}
