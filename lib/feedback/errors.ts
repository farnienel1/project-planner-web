import { plainErrorMessage } from '@/lib/errors/plainError'

export function feedbackWriteError(error: unknown): string {
  if (/permission|insufficient/i.test(error instanceof Error ? error.message : '')) {
    return 'Could not save this feedback. Stay signed in and try again.'
  }
  return plainErrorMessage(error, 'Could not save')
}
