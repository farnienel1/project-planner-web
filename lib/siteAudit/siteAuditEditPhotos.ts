/** The photos of a saved audit while it is being changed (P836): what the form holds and what the save is given. */
import { siteAuditItemTakenMs, type SiteAuditEdit, type SiteAuditEditPhotoItem } from '@/lib/canonical'
import type { PhotoUpload } from '@/lib/siteAudit/auditPhotoUploads'
import type { SiteAuditOutboxRecord } from '@/lib/siteAudit/siteAuditOutbox'
import type { SiteAudit, SiteAuditItem } from '@/types'

/** When the photo shown on an item was taken, as the report prints it: a photo taken again has its own time. */
export function siteAuditTakenMs(item: Pick<SiteAuditItem, 'imageCapturedAt' | 'createdAt'>): number {
  const createdAtMs = item.createdAt.getTime()
  return siteAuditItemTakenMs({ imageCapturedAtMs: item.imageCapturedAt?.getTime(), createdAtMs }) ?? createdAtMs
}

/** A photo picked in the form, for a new item or in place of a stored photo. `place` gives it a name of its own. */
export type SiteAuditEditPhoto = { file: File; previewUrl: string; takenAt: Date; place: number; upload: PhotoUpload }
/** By item id: the last photo picked for it. */
export type SiteAuditEditPhotos = Readonly<Record<string, SiteAuditEditPhoto>>

/** The items as the form opened with them, for `siteAuditEditFields`. */
export function siteAuditItemsOpened(audit: SiteAudit, opened: SiteAuditEdit): SiteAuditEditPhotoItem[] {
  return opened.items.map((item, index) => {
    const { imageURL, imageCapturedAt, createdAt } = audit.items[index]
    return { ...item, imageURL: imageURL ?? null, imageCapturedAt: imageCapturedAt ?? null, createdAt }
  })
}

/** The items as they stand now: the texts of `next`, and the photo picked for an item once it is uploaded. */
export function siteAuditItemsNow(
  itemsOpened: ReadonlyArray<SiteAuditEditPhotoItem>,
  next: SiteAuditEdit,
  photos: SiteAuditEditPhotos
): SiteAuditEditPhotoItem[] {
  return next.items.map((item) => {
    const was = itemsOpened.find((row) => row.id === item.id)
    const photo = photos[item.id]
    return {
      ...item,
      ...(was
        ? { imageURL: was.imageURL, imageCapturedAt: was.imageCapturedAt, createdAt: was.createdAt }
        : { createdAt: photo?.takenAt }),
      ...(photo?.upload.imageURL ? { imageURL: photo.upload.imageURL, imageCapturedAt: photo.takenAt } : {}),
    }
  })
}

/** One picked photo as the uploader takes it: filed under the saved audit, by the person who changes it now. */
export function siteAuditEditPhotoRecord(input: {
  organizationId: string
  auditId: string
  userId: string
  openedAtMs: number
  itemId: string
  photo: SiteAuditEditPhoto
}): Pick<SiteAuditOutboxRecord, 'id' | 'kind' | 'organizationId' | 'userId' | 'createdAtMs' | 'items'> {
  const { itemId, photo } = input
  return {
    id: input.auditId,
    kind: 'project',
    organizationId: input.organizationId,
    userId: input.userId,
    createdAtMs: input.openedAtMs + photo.place,
    items: [
      {
        id: itemId, title: '', location: '', comments: '', assignee: '', annotations: '',
        takenAtMs: photo.takenAt.getTime(), photo: photo.file, fileName: photo.file.name, upload: photo.upload,
      },
    ],
  }
}
