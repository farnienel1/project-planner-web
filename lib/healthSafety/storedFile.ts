import { storedFileTarget } from '@/lib/canonical'

/** True when `storedFileTarget` can open the reference. */
export function hasOpenableStoredFile(fileRef: string | null | undefined): boolean {
  return storedFileTarget(fileRef) !== null
}

/** The href to put on a link before anything is resolved: the URL itself, or null when Storage must be asked first. */
export function storedFileDirectHref(fileRef: string | null | undefined): string | null {
  const target = storedFileTarget(fileRef)
  return target?.kind === 'url' ? target.url : null
}
