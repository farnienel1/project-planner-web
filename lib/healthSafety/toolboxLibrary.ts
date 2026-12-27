import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import {
  TOOLBOX_PLATFORM_LIBRARY_DOC_IDS,
  mergeToolboxTalks,
  overlayToolboxLibraries,
  toolboxPlatformLibraryTalks,
} from '@/lib/canonical'
import builtInTalks from '@/lib/canonical/toolboxTalkLibrary.json'
import { toolboxTalkFromDocument } from '@/lib/healthSafety/parseHealthSafety'
import type { HSToolboxTalk } from '@/types'

const BUILT_IN_UPDATED_AT = new Date('2026-09-22T00:00:00.000Z')

/** A list of stored talks (rulebook `toolboxPlatformLibraryTalks`) in the shape these screens use. */
const libraryTalks = (data: unknown): HSToolboxTalk[] =>
  toolboxPlatformLibraryTalks(data).map((talk) => toolboxTalkFromDocument(talk, BUILT_IN_UPDATED_AT))

/** The rulebook's built-in talks (568). The platform's extra talks go on top. */
export function bundledToolboxTalks(): HSToolboxTalk[] {
  return libraryTalks({ talks: builtInTalks })
}

let cachedLibrary: Promise<HSToolboxTalk[]> | null = null

/** The built-in talks, then any extra talks from `platformConfig`. */
export async function loadPlatformToolboxLibrary(): Promise<HSToolboxTalk[]> {
  if (!cachedLibrary) cachedLibrary = loadPlatformToolboxLibraryUncached()
  return cachedLibrary
}

async function loadPlatformToolboxLibraryUncached(): Promise<HSToolboxTalk[]> {
  const builtIn = bundledToolboxTalks()
  if (!db) return builtIn
  for (const docId of TOOLBOX_PLATFORM_LIBRARY_DOC_IDS) {
    try {
      const snap = await getDoc(doc(db, 'platformConfig', docId))
      const talks = snap.exists() ? libraryTalks(snap.data()) : []
      if (talks.length > 0) return overlayToolboxLibraries(builtIn, talks)
    } catch {
      // Try next doc id. A read that failed is not the answer for the whole visit: the next page asks again.
      cachedLibrary = null
    }
  }
  return builtIn
}

/** Catalogue titles win. Placeholder stored rows ("TBT", bare TBT- codes) are left out (rulebook `mergeToolboxTalks`). */
export function mergeToolboxTalkLibraries(
  platformTalks: HSToolboxTalk[],
  projectTalks: HSToolboxTalk[]
): HSToolboxTalk[] {
  return mergeToolboxTalks(bundledToolboxTalks(), platformTalks, projectTalks)
}
