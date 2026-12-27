import { nothingReadYet } from '@/lib/firebase/orgCollectionMerge'
import { noteDatabaseSilent } from '@/lib/onlineStatus'

/**
 * Whether a list goes on waiting for the server (`nothingReadYet`). Its page then shows that it is loading; the shell's
 * offline banner is told, because the browser can call itself online while nothing gets through.
 */
export function waitsForServer(input: Parameters<typeof nothingReadYet>[0]): boolean {
  const waits = nothingReadYet(input)
  if (!input.fromCache) noteDatabaseSilent(false)
  else if (waits) noteDatabaseSilent(true)
  return waits
}
