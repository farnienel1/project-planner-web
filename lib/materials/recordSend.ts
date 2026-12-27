import { confirmWriteWithin } from '@/lib/works/watchWrite'

/** Under "Order placed" / "Quote sent": the email has gone, but the history or the marking of its lines failed. */
export const MATERIAL_SEND_NOT_RECORDED = 'It could not be added to the history. Do not send it again.'

/**
 * Waits for what is saved after a quote or an order was emailed (`saves`: the history and the lines' marks), never longer
 * than `timeoutMs`. True: one of them failed. False: all are saved, or the server has not answered yet; they are then
 * still on their way, once each, and `onLateFailure` hears when one of them fails after all.
 */
export async function materialSendNotRecorded(saves: Promise<unknown>[], onLateFailure: () => void, timeoutMs?: number): Promise<boolean> {
  try {
    await confirmWriteWithin(Promise.all(saves), (later) => later.status === 'refused' && onLateFailure(), timeoutMs)
    return false
  } catch {
    return true
  }
}
