/**
 * Rulebook §24 (Android P238, P242): where a job's health & safety, deadline and task files are stored. Web
 * (`healthSafetyFilePath`, `taskAttachmentPath`) already built these; this is the one copy. The file itself is checked
 * with `uploadAllowed` (`health_safety` / `task_attachment`), and every upload is a new object.
 */

import { storedFileObjectName } from './storedFiles'
import { uploadFileExtension } from './uploadPolicy'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** One folder name, or '' when it cannot be one (`.`, `..`, a slash). */
function folder(value: unknown): string {
  const name = text(value)
  return !name || name === '.' || name === '..' || name.includes('/') ? '' : name
}

function objectPath(folders: string[], input: { uid: unknown; fileName?: unknown; nowMs: unknown }): string {
  if (folders.some((name) => !name) || typeof input?.nowMs !== 'number') return ''
  const name = storedFileObjectName({ uid: text(input.uid), unixMs: input.nowMs, extension: uploadFileExtension(text(input.fileName)) })
  return name ? `${folders.join('/')}/${name}` : ''
}

export type HealthSafetyFileCategory = 'talks' | 'rams' | 'other' | 'deadlines'

/**
 * `organizations/{orgId}/healthSafety/{jobId}/{category}/{uid}_{nowMs}.{ext}` (category lower case; spaces read `_`).
 * A deadline's file is category `deadlines`. `uid` is the signed-in account's Auth uid. '' when a part is missing or
 * cannot be one folder.
 */
export function healthSafetyFileStoragePath(input: {
  organizationId: unknown
  jobId: unknown
  category: HealthSafetyFileCategory | string
  uid: unknown
  fileName?: unknown
  nowMs: unknown
}): string {
  const category = folder(text(input?.category).toLowerCase().replace(/ /g, '_'))
  return objectPath(['organizations', folder(input?.organizationId), 'healthSafety', folder(input?.jobId), category], input)
}

/**
 * A task's photos, document and proof files: `organizations/{orgId}/tasks/{taskId}/{uid}_{nowMs}.{ext}` (web), or with
 * `kind` the iPhone's folder, `…/tasks/{taskId}/images/…` (`image`) or `…/files/…` (`file`). Both are read the same;
 * apps store the file's address, never the path.
 */
export function taskFileStoragePath(input: {
  organizationId: unknown
  taskId: unknown
  uid: unknown
  fileName?: unknown
  nowMs: unknown
  kind?: 'image' | 'file' | null
}): string {
  const inside = input?.kind === 'image' ? ['images'] : input?.kind === 'file' ? ['files'] : []
  return objectPath(['organizations', folder(input?.organizationId), 'tasks', folder(input?.taskId), ...inside], input)
}
