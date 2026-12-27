import { confirmWriteWithin } from '@/lib/works/watchWrite'

/** Under "Order placed" / "Quote sent": the email has gone, but the history or the marking of one of its lines failed. */
export const MATERIAL_SEND_NOT_RECORDED = 'The history or the status of the items could not be updated. Do not send it again.'
/** No answer from the server for so long that a closed page would lose what is still waiting. */
export const MATERIAL_SEND_NOT_CONFIRMED =
  'It is not confirmed yet that the history and the status of the items were updated. Keep this page open and do not send it again.'
/** Long enough to read it: these are said when the person is already busy with something else. */
export const MATERIAL_SEND_POP_UP_MS = 10_000

/**
 * Waits for what is saved after a quote or an order was emailed (`saves`: the history and the lines' marks), never longer
 * than `timeoutMs`; what has not answered by then is still on its way, once each. One that fails, then or later, is said
 * on the card, or by the pop-up when the sheet was closed. No answer after `giveUpMs` is said once, by the pop-up.
 */
export async function confirmMaterialSend(
  saves: Promise<unknown>[],
  say: { sent: string; sheetOpen: () => boolean; onCard: () => void; popUp: (text: string, durationMs: number) => void },
  timeoutMs?: number,
  giveUpMs?: number
): Promise<void> {
  const popUp = (text: string) => say.popUp(`${say.sent}. ${text}`, MATERIAL_SEND_POP_UP_MS)
  const failed = () => (say.sheetOpen() ? say.onCard() : popUp(MATERIAL_SEND_NOT_RECORDED))
  try {
    await confirmWriteWithin(
      Promise.all(saves),
      (later) => {
        if (later.status === 'refused') failed()
        else if (later.status === 'unconfirmed') popUp(MATERIAL_SEND_NOT_CONFIRMED)
      },
      timeoutMs,
      giveUpMs
    )
  } catch {
    failed()
  }
}
