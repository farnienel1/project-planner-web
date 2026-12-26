/**
 * RULEBOOK §24: a photo the browser cannot redraw keeps its bytes, but not the place it was taken. The place is in the
 * photo's Exif part (the GPS directory) and may be in its XMP text; both are blanked where they stand. The file keeps its
 * length, so nothing in it moves, and the picture is never touched. Where those parts are, by kind of photo:
 * - HEIC (ISO/IEC 23008-12), a list of boxes: `meta` holds `iinf` (what each item is) and `iloc` (where its bytes are: in
 *   the file, or in the box `idat`).
 * - JPEG, a list of segments: `APP1` holds Exif, XMP, or a piece of an XMP text too long for one segment.
 * An Exif part may hold a small JPEG of the photo, with parts of its own. A phone may put a short film (MP4, a list of
 * boxes) behind a JPEG or in a HEIC (`mpvd`), with its own place.
 * - WebP, a list of chunks: `EXIF` and `XMP `.
 * - PNG, a list of chunks, each with a checksum: `eXIf`, and the texts `iTXt` (XMP), `tEXt` and `zTXt`.
 */
import { detectUploadContentType } from '@/lib/canonical/uploadPolicy'

/**
 * `none`: read, and there is no place in it. `removed`: there was one and it is gone. `unreadable`: the file, or one of
 * its hidden parts, could not be read; what could be read is blanked, the rest is as it was.
 */
export type PhotoPlace = 'notPhoto' | 'none' | 'removed' | 'unreadable'

type Range = { start: number; end: number }
/** `typeAt`: where the four letters of its type stand. */
type Box = Range & { type: string; typeAt: number }
/**
 * A hidden part of a photo: the pieces of the file it stands in, in order (null when it cannot be read there). In a PNG
 * also: `text`, a plain text; `named`, a text that goes whole, for its name says it is a place or a whole Exif part
 * written as numbers; `packed`, XMP or a `named` text that is compressed, which goes whole too, with the chunk's type.
 * `film`: a box of a film that holds a place, with its type.
 * `checksum`: the bytes a PNG checksum is made of (when it was right); it follows them.
 */
type Part = { kind: 'exif' | 'xmp' | 'text' | 'named' | 'packed' | 'film'; ranges: Range[] | null; checksum?: Range }
/** `whole` is false when the lists of the file could not be read to their end. */
type Parts = { parts: Part[]; whole: boolean }
/** `found`: a place was blanked. `whole` is false when something could not be read. */
type Blanked = { found: boolean; whole: boolean }

class Unreadable extends Error {}

/** Reads numbers one after another; anything outside `range` makes the file unreadable. */
class Reader {
  at: number
  private readonly end: number
  private readonly view: DataView
  constructor(private readonly bytes: Uint8Array, range: Range = { start: 0, end: bytes.length }, private readonly little = false) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.at = range.start
    this.end = range.end
    if (range.start < 0 || range.start > range.end || range.end > bytes.length) throw new Unreadable()
  }
  get left(): number {
    return this.end - this.at
  }
  skip(count: number): number {
    if (count < 0 || count > this.left) throw new Unreadable()
    const from = this.at
    this.at += count
    return from
  }
  /** A whole number of 0, 1, 2, 4 or 8 bytes. */
  uint(size: number): number {
    const from = this.skip(size)
    if (size === 0) return 0
    if (size === 1) return this.view.getUint8(from)
    if (size === 2) return this.view.getUint16(from, this.little)
    if (size === 4) return this.view.getUint32(from, this.little)
    const value = this.view.getUint32(from) * 2 ** 32 + this.view.getUint32(from + 4)
    if (size !== 8 || !Number.isSafeInteger(value)) throw new Unreadable()
    return value
  }
  /** `count` bytes as text; with no count, up to and with the next 0 byte (or the end), at most 256 letters of it. */
  text(count?: number): string {
    const rest = this.bytes.subarray(this.at, this.end)
    const zero = count == null ? rest.indexOf(0) : -1
    const length = count ?? (zero < 0 ? rest.length : zero)
    this.skip(zero < 0 ? length : length + 1)
    return String.fromCharCode(...rest.subarray(0, Math.min(length, 256)))
  }
}

/** A real photo has a few hundred at most (a large one is stored as tiles). */
const BOXES_MAX = 20_000

/** The boxes in `range`. One that says it is longer than what is left ends the list. */
function boxesIn(bytes: Uint8Array, range: Range): Box[] {
  const boxes: Box[] = []
  const reader = new Reader(bytes, range)
  while (reader.left >= 8) {
    const from = reader.at
    let size = reader.uint(4)
    const type = reader.text(4)
    if (size === 1) {
      if (reader.left < 8) break
      size = reader.uint(8)
    } else if (size === 0) {
      size = range.end - from
    }
    if (size < reader.at - from || size > range.end - from) break
    boxes.push({ type, typeAt: from + 4, start: reader.at, end: from + size })
    if (boxes.length > BOXES_MAX) throw new Unreadable()
    reader.at = from + size
  }
  return boxes
}

function onlyBox(boxes: Box[], type: string): Box {
  const found = boxes.find((box) => box.type === type)
  if (!found) throw new Unreadable()
  return found
}

/** `iinf`: the ids of the Exif items and of the XMP items. The number of entries it declares is not needed. */
function placeItems(bytes: Uint8Array, iinf: Box): Map<number, 'exif' | 'xmp'> {
  const items = new Map<number, 'exif' | 'xmp'>()
  const reader = new Reader(bytes, iinf)
  const version = reader.uint(1)
  reader.skip(3 + (version === 0 ? 2 : 4))
  for (const box of boxesIn(bytes, { start: reader.at, end: iinf.end })) {
    if (box.type !== 'infe') continue
    const entry = new Reader(bytes, box)
    const entryVersion = entry.uint(1)
    entry.skip(3)
    const id = entry.uint(entryVersion === 3 ? 4 : 2)
    entry.skip(2)
    const type = entryVersion >= 2 ? entry.text(4) : 'mime'
    if (type === 'Exif') items.set(id, 'exif')
    if (type !== 'mime') continue
    entry.text()
    if (entry.text().trim().toLowerCase() === 'application/rdf+xml') items.set(id, 'xmp')
  }
  return items
}

/** `iloc`: where the bytes of each of `ids` are in the file. Null for one that is not in this file or not told clearly. */
function itemRanges(bytes: Uint8Array, iloc: Box, idat: Box | undefined, ids: ReadonlySet<number>): Map<number, Range[] | null> {
  const out = new Map<number, Range[] | null>()
  const reader = new Reader(bytes, iloc)
  const version = reader.uint(1)
  reader.skip(3)
  if (version > 2) throw new Unreadable()
  const sizes = reader.uint(2)
  const [offsetSize, lengthSize, baseSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15]
  const indexSize = version === 0 ? 0 : sizes & 15
  if ([offsetSize, lengthSize, baseSize, indexSize].some((size) => ![0, 4, 8].includes(size))) throw new Unreadable()
  let count = reader.uint(version === 2 ? 4 : 2)
  // Every entry takes bytes, so a count that is too high ends at the box's end; no extent is read without a length.
  for (; count > 0; count -= 1) {
    const id = reader.uint(version === 2 ? 4 : 2)
    const method = version === 0 ? 0 : reader.uint(2) & 15
    const elsewhere = reader.uint(2) !== 0
    const base = reader.uint(baseSize)
    const extents = reader.uint(2)
    if (!ids.has(id)) {
      reader.skip(extents * (indexSize + offsetSize + lengthSize))
      continue
    }
    const source = method === 0 ? { start: 0, end: bytes.length } : method === 1 ? idat : undefined
    const ranges: Range[] = []
    let known = !elsewhere && source != null && lengthSize > 0 && extents > 0 && !out.has(id)
    for (let extent = 0; extent < extents && lengthSize > 0; extent += 1) {
      reader.skip(indexSize)
      const start = (source?.start ?? 0) + base + reader.uint(offsetSize)
      const end = start + reader.uint(lengthSize)
      if (!source || end <= start || end > source.end) known = false
      else ranges.push({ start, end })
    }
    if (lengthSize === 0) reader.skip(extents * (indexSize + offsetSize))
    out.set(id, known ? ranges : null)
  }
  return out
}

const FILM_LISTS = ['moov', 'trak', 'udta']
const FILM_DEPTH_MAX = 6

/** The places a film names: its boxes `©xyz` and `loci`, and the values its `meta` keeps under a name of a location. */
function filmParts(bytes: Uint8Array, film: Range): Parts {
  const parts: Part[] = []
  let whole = true
  const list = (range: Range, depth: number): Box[] => {
    const boxes = boxesIn(bytes, range)
    // A list that ends early holds a box that cannot be read. After the film itself other bytes may follow.
    if (depth > 0 && range.end - (boxes.at(-1)?.end ?? range.start) >= 8) whole = false
    return boxes
  }
  const readMeta = (box: Box, depth: number) => {
    // Apple's `meta` starts with its first box, MP4's with four more bytes.
    const start = new Reader(bytes, box)
    start.skip(4)
    const inside = list({ start: start.left >= 4 && start.text(4) === 'hdlr' ? box.start : box.start + 4, end: box.end }, depth)
    const names: string[] = []
    const keys = inside.find(({ type }) => type === 'keys')
    if (keys) {
      const reader = new Reader(bytes, keys)
      reader.skip(8)
      while (reader.left >= 8) names.push(reader.text(reader.uint(4) - 4))
    }
    for (const item of inside.filter(({ type }) => type === 'ilst').flatMap((values) => list(values, depth + 1))) {
      const name = names[new Reader(bytes, { start: item.typeAt, end: item.end }).uint(4) - 1] ?? item.type
      if (name !== '\xa9xyz' && !/location|gps/i.test(name)) continue
      for (const { type, start, end } of list(item, depth + 2)) if (type === 'data' && end - start > 8) parts.push({ kind: 'named', ranges: [{ start: start + 8, end }] })
    }
  }
  const read = (range: Range, depth: number): boolean => {
    const boxes = list(range, depth)
    for (const box of boxes) {
      if (box.type === '\xa9xyz' || box.type === 'loci') parts.push({ kind: 'film', ranges: [{ start: box.typeAt, end: box.typeAt + 4 }, { start: box.start, end: box.end }] })
      if (box.type === 'meta' && depth > 0) readMeta(box, depth + 1)
      if (!FILM_LISTS.includes(box.type)) continue
      if (depth === FILM_DEPTH_MAX) whole = false
      else read(box, depth + 1)
    }
    return boxes.some(({ type }) => type === 'moov')
  }
  try {
    if (!read(film, 0)) whole = false
  } catch {
    whole = false
  }
  return { parts, whole }
}

function heicParts(bytes: Uint8Array): Parts {
  const file = { start: 0, end: bytes.length }
  const boxes = boxesIn(bytes, file)
  const films = [...boxes.filter(({ type }) => type === 'mpvd'), ...(boxes.some(({ type }) => type === 'moov') ? [file] : [])].map((film) => filmParts(bytes, film))
  // The photo's own place first, so that no film can use up what is blanked (`PARTS_MAX`).
  const parts: Part[] = []
  const all = () => [...parts, ...films.flatMap((film) => film.parts)]
  // Bytes in no box: a film in them is not found.
  const rest = bytes.length - (boxes.at(-1)?.end ?? 0)
  try {
    const meta = onlyBox(boxes, 'meta')
    const inside = boxesIn(bytes, { start: meta.start + 4, end: meta.end })
    const items = placeItems(bytes, onlyBox(inside, 'iinf'))
    const places = items.size === 0 ? null : itemRanges(bytes, onlyBox(inside, 'iloc'), inside.find((box) => box.type === 'idat'), new Set(items.keys()))
    for (const [id, kind] of items) parts.push({ kind, ranges: places?.get(id) ?? null })
    return { parts: all(), whole: rest < 8 && films.every((film) => film.whole) }
  } catch {
    return { parts: all(), whole: false }
  }
}

const JPEG_XMP = 'http://ns.adobe.com/xap/1.0/\0'
const JPEG_XMP_PIECE = 'http://ns.adobe.com/xmp/extension/\0'

/** Every `APP1` of every picture in `bytes` (a smaller picture may follow the first). `end`: where the first one ends. */
function jpegParts(bytes: Uint8Array): Parts & { end: number } {
  const parts: Part[] = []
  // One long XMP text: its pieces by the text they belong to, each with its place in that text.
  const pieces = new Map<string, { offset: number; range: Range }[]>()
  let whole = true
  let pictures = 0
  let inPicture = false
  let first = bytes.length
  for (let at = 0; at + 1 < bytes.length; ) {
    const marker = bytes[at] === 0xff ? bytes[at + 1] : 0
    if (!inPicture && marker === 0xd8 && bytes[at + 2] === 0xff) {
      inPicture = true
      pictures += 1
    }
    if (inPicture && marker === 0xd9) {
      inPicture = false
      if (pictures === 1) first = at + 2
    }
    // Not a marker, or one with nothing after it: the picture's own bytes.
    if (!inPicture || marker < 0xc0 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd9)) {
      at += 1
      continue
    }
    const start = at + 4
    const end = start <= bytes.length ? at + 2 + bytes[at + 2] * 256 + bytes[at + 3] : 0
    if (end < start || end > bytes.length) {
      if (pictures === 1) whole = false
      at += 2
      continue
    }
    at = end
    if (marker !== 0xe1) continue
    const segment = new Reader(bytes, { start, end })
    const name = segment.text()
    if (name === 'Exif') parts.push({ kind: 'exif', ranges: [{ start, end }] })
    if (`${name}\0` === JPEG_XMP) parts.push({ kind: 'xmp', ranges: [{ start: segment.at, end }] })
    if (`${name}\0` === JPEG_XMP_PIECE && segment.left > 40) {
      const id = segment.text(32)
      segment.skip(4)
      const piece = { offset: segment.uint(4), range: { start: segment.at, end } }
      const others = pieces.get(id)
      if (others) others.push(piece)
      else pieces.set(id, [piece])
    }
  }
  for (const list of pieces.values()) parts.push({ kind: 'xmp', ranges: list.sort((a, b) => a.offset - b.offset).map((piece) => piece.range) })
  return { parts, whole, end: first }
}

function jpegFileParts(bytes: Uint8Array): Parts {
  const { parts, whole, end } = jpegParts(bytes)
  // A film starts with its box `ftyp`, straight after the picture or after a phone's own bytes.
  let at = end + 4
  while (at + 4 <= bytes.length && !(bytes[at] === 0x66 && bytes[at + 1] === 0x74 && bytes[at + 2] === 0x79 && bytes[at + 3] === 0x70)) at += 1
  if (at + 4 > bytes.length) return { parts, whole }
  const film = filmParts(bytes, { start: at - 4, end: bytes.length })
  return { parts: [...parts, ...film.parts], whole: whole && film.whole }
}
function webpParts(bytes: Uint8Array): Parts {
  const parts: Part[] = []
  const reader = new Reader(bytes, { start: 12, end: bytes.length }, true)
  while (reader.left >= 8) {
    const type = reader.text(4)
    const size = reader.uint(4)
    if (size > reader.left) return { parts, whole: false }
    const start = reader.skip(size)
    if (type === 'EXIF') parts.push({ kind: 'exif', ranges: [{ start, end: start + size }] })
    if (type === 'XMP ') parts.push({ kind: 'xmp', ranges: [{ start, end: start + size }] })
    if (size % 2 === 1 && reader.left > 0) reader.skip(1)
  }
  return { parts, whole: true }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

/** The checksum PNG keeps after the bytes in `range` (CRC-32). */
function pngChecksum(bytes: Uint8Array, range: Range): number {
  let value = 0xffffffff
  for (let at = range.start; at < range.end; at += 1) value = CRC_TABLE[(value ^ bytes[at]) & 255] ^ (value >>> 8)
  return ~value >>> 0
}

const PNG_XMP = 'XML:com.adobe.xmp'
/** Exif or XMP that an older app wrote into a text as numbers. */
const PNG_RAW_PROFILE = /^raw profile type (?:exif|app1|xmp)$/i

function pngParts(bytes: Uint8Array): Parts {
  const parts: Part[] = []
  const reader = new Reader(bytes, { start: 8, end: bytes.length })
  while (reader.left >= 12) {
    const size = reader.uint(4)
    const from = reader.at
    const type = reader.text(4)
    if (size > reader.left - 4) return { parts, whole: false }
    const chunk = { start: reader.skip(size), end: reader.at }
    const summed = { start: from, end: reader.at }
    const stored = reader.uint(4)
    if (type === 'IEND') return { parts, whole: true }
    if (type !== 'eXIf' && type !== 'iTXt' && type !== 'tEXt' && type !== 'zTXt') continue
    // A wrong checksum: the chunk is broken, and may say it goes on into the picture.
    const checksum = pngChecksum(bytes, summed) === stored ? summed : undefined
    if (type === 'eXIf') {
      parts.push({ kind: 'exif', ranges: [chunk], checksum })
      continue
    }
    const body = new Reader(bytes, chunk)
    const name = body.text()
    const xmp = name === PNG_XMP
    const named = PLACE_FIELD.test(`png:${name}`) || PNG_RAW_PROFILE.test(name)
    const packedWords = { start: body.at, end: chunk.end }
    let packed = type === 'zTXt'
    if (type === 'iTXt' && body.left >= 2) {
      packed = body.uint(1) !== 0
      body.skip(1)
      body.text()
      body.text()
    }
    const words = { start: body.at, end: chunk.end }
    if (packed && !xmp && !named) continue
    if (!checksum && (packed || !xmp)) parts.push({ kind: 'named', ranges: null })
    else if (packed) parts.push({ kind: 'packed', ranges: [{ start: from, end: from + 4 }, packedWords], checksum })
    else parts.push({ kind: named ? 'named' : xmp ? 'xmp' : 'text', ranges: [words], checksum })
  }
  return { parts, whole: false }
}

/** The size in bytes of one value of each TIFF type. */
const TIFF_TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]
const GPS_TAG = 0x8825
const GPS_ENTRIES_MAX = 64

/**
 * Takes the position out of the directory at `at` of a TIFF part: its tag, its own directory and its values. Nothing is
 * changed when that cannot be read. `next`: where the next directory is (0 for none).
 */
function blankDirectory(tiff: Uint8Array, little: boolean, at: number): { found: boolean; next: number } {
  const from = (start: number) => new Reader(tiff, { start, end: tiff.length }, little)
  const list = from(at)
  const entries = list.uint(2)
  const listAt = list.skip(entries * 12)
  const next = list.left >= 4 ? list.uint(4) : 0
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const positions = Array.from({ length: entries }, (_, index) => listAt + index * 12).filter((entry) => view.getUint16(entry, little) === GPS_TAG)
  if (positions.length === 0) return { found: false, next }
  // A photo has one position, and its values fit in the part: more is not a photo's, and is not followed.
  if (positions.length > 1) throw new Unreadable()
  const [entryAt] = positions
  const gpsAt = view.getUint32(entryAt + 8, little)
  const gps = from(gpsAt)
  const gpsEntries = gps.uint(2)
  if (gpsEntries > GPS_ENTRIES_MAX) throw new Unreadable()
  const gone: Range[] = [{ start: gpsAt, end: gps.skip(gpsEntries * 12) + gpsEntries * 12 }]
  for (let value = gpsAt + 2; value < gone[0].end; value += 12) {
    const size = (TIFF_TYPE_BYTES[view.getUint16(value + 2, little)] ?? 0) * view.getUint32(value + 4, little)
    const start = view.getUint32(value + 8, little)
    if (size > 4 && start + size <= tiff.length) gone.push({ start, end: start + size })
  }
  if (gone.reduce((sum, range) => sum + range.end - range.start, 0) > tiff.length) throw new Unreadable()
  for (const range of gone) tiff.fill(0, range.start, range.end)
  // The entries after it move up one place, with the four bytes that say where the next directory is.
  const listEnd = Math.min(listAt + entries * 12 + 4, tiff.length)
  tiff.copyWithin(entryAt, entryAt + 12, listEnd)
  tiff.fill(0, listEnd - 12, listEnd)
  view.setUint16(at, entries - 1, little)
  return { found: true, next }
}

/** The photo's directory, and the one of the small picture; a list that goes on or comes back is not a photo's. */
const DIRECTORIES_MAX = 4

/** Takes the place out of an Exif part, and out of the small picture in it (`small` false: we are in that one). */
function blankExifPlace(item: Uint8Array, small: boolean): Blanked {
  const lead = new Reader(item).uint(4)
  // The TIFF part comes first, or after "Exif\0\0". In HEIC the item starts with a number that says where it begins; some
  // apps leave out "Exif\0\0" when they count.
  const tiffAt = [0, 6, 4 + lead, 10, 4].find((at) => {
    const mark = item.length >= at + 8 ? new Reader(item, { start: at, end: at + 4 }).uint(4) : 0
    return mark === 0x49492a00 || mark === 0x4d4d002a
  })
  if (tiffAt == null) throw new Unreadable()
  const tiff = item.subarray(tiffAt)
  const little = tiff[0] === 0x49
  // Before anything is blanked: a wrong number in a directory never makes a part of the picture look like something else.
  const pictures = jpegParts(tiff)
  let found = false
  let whole = true
  try {
    let at = new Reader(tiff, { start: 4, end: tiff.length }, little).uint(4)
    for (let count = 0; at !== 0; count += 1) {
      if (count === DIRECTORIES_MAX) throw new Unreadable()
      const directory = blankDirectory(tiff, little, at)
      if (directory.found) found = true
      at = directory.next
    }
  } catch {
    whole = false
  }
  // One small picture deep: one in that again is not a photo's.
  const inside = small ? blankParts(tiff, pictures, false) : { found: false, whole: pictures.parts.length === 0 }
  return { found: found || inside.found, whole: whole && inside.whole }
}

/**
 * A field for a position or the name of a place. XMP with none (how bright an HDR photo is) belongs to the picture and
 * stays. The start is one letter and the middle is at most 40, so a long word is read once, not again from each letter.
 */
const PLACE_FIELD = /[\w-]:[\w-]{0,40}(?:gps|latitude|longitude|location|city|country|state|province|place)|\bgeo:/i

/** Where a text ends: before the first byte no UTF-8 text has. A broken file may say its text goes on into the picture. */
function textEnd(item: Uint8Array): number {
  // UTF-16 has a zero in every plain letter.
  if (item.subarray(0, 4).includes(0)) return item.length
  const end = item.findIndex((byte) => (byte < 0x20 && byte !== 9 && byte !== 10 && byte !== 13) || byte >= 0xf8)
  return end < 0 ? item.length : end
}

/** Blanks a text that holds a place. The letters are read as they are, or with zeros between them (UTF-16). */
function blankTextPlace(part: Uint8Array, kind: 'xmp' | 'text'): boolean {
  const words = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes).replace(/[^\t\n\r -~]+/g, '')
  const item = kind === 'xmp' ? part.subarray(0, textEnd(part)) : part
  const text = words(item)
  const rest = part.subarray(item.length)
  if (rest.length > 0 && (item.length === 0 || PLACE_FIELD.test(words(rest)))) throw new Unreadable()
  if (PLACE_FIELD.test(text)) {
    item.fill(0x20)
    return true
  }
  if (kind === 'xmp' && text.trim() !== '' && !text.trimStart().startsWith('<')) throw new Unreadable()
  return false
}

/** `type`: the kind of part it is from now on, in its first four bytes. */
function blankWhole(item: Uint8Array, type: string): boolean {
  if (item.every((byte) => byte === 0x20)) return false
  item.fill(0x20)
  item.set([...type].map((letter) => letter.charCodeAt(0)))
  return true
}

function blankPart(kind: Part['kind'], item: Uint8Array, small: boolean): Blanked {
  if (kind === 'exif') return blankExifPlace(item, small)
  const whole = true
  // Not a compressed text from now on, but a plain one of spaces; not a place in a film, but room nobody uses.
  if (kind === 'packed') return { found: blankWhole(item, 'tEXt'), whole }
  if (kind === 'film') return { found: blankWhole(item, 'free'), whole }
  return { found: kind === 'named' ? blankWhole(item, '') : blankTextPlace(item, kind), whole }
}

const PARTS_MAX = 1000

/** Blanks the place in each part where it stands in `bytes`. `small`: also in the small picture an Exif part may hold. */
function blankParts(bytes: Uint8Array, { parts, whole }: Parts, small: boolean): Blanked {
  const done = { found: false, whole: whole && parts.length <= PARTS_MAX }
  // Parts of one file do not lie over each other.
  let budget = bytes.length
  for (const { kind, ranges, checksum } of parts.slice(0, PARTS_MAX)) {
    try {
      if (!ranges) throw new Unreadable()
      const length = ranges.reduce((sum, range) => sum + range.end - range.start, 0)
      budget -= length
      if (budget < 0) throw new Unreadable()
      const item = new Uint8Array(length)
      let at = 0
      for (const range of ranges) {
        item.set(bytes.subarray(range.start, range.end), at)
        at += range.end - range.start
      }
      const part = blankPart(kind, item, small)
      if (!part.whole) done.whole = false
      if (!part.found) continue
      at = 0
      for (const range of ranges) {
        bytes.set(item.subarray(at, at + range.end - range.start), range.start)
        at += range.end - range.start
      }
      if (checksum) new DataView(bytes.buffer, bytes.byteOffset).setUint32(checksum.end, pngChecksum(bytes, checksum))
      done.found = true
    } catch {
      done.whole = false
    }
  }
  return done
}

const PARTS_BY_TYPE: Readonly<Record<string, (bytes: Uint8Array) => Parts>> = {
  'image/heic': heicParts,
  'image/heif': heicParts,
  'image/jpeg': jpegFileParts,
  'image/webp': webpParts,
  'image/png': pngParts,
}

/** Blanks the place in the photo's own bytes (changed where they stand, never longer or shorter). Never throws. */
export function blankPhotoPlace(bytes: Uint8Array): PhotoPlace {
  const read = PARTS_BY_TYPE[detectUploadContentType(bytes.subarray(0, 64)) ?? '']
  if (!read) return 'notPhoto'
  try {
    const { found, whole } = blankParts(bytes, read(bytes), true)
    return !whole ? 'unreadable' : found ? 'removed' : 'none'
  } catch {
    return 'unreadable'
  }
}

/**
 * Rulebook §32: a photo is sent with a hidden part that could not be read, so its place may still be in it. The report has
 * the kind of photo and the page, nothing of the photo, its name or a place.
 */
function reportPlaceLeft(type: string): void {
  if (typeof window === 'undefined') return
  void import('@/lib/clientErrors/reportClientError')
    .then(({ reportClientError }) => reportClientError('caught', { name: 'PhotoPlaceLeft', code: type, message: 'A hidden part of a photo could not be read' }))
    .catch(() => undefined)
}

/** The photo to upload in place of one the browser could not redraw. Never refused: what cannot be read stays as it is. */
export async function withoutPhotoPlace(file: File, report: (type: string) => void = reportPlaceLeft): Promise<File> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const place = blankPhotoPlace(bytes)
    if (place === 'unreadable') report(detectUploadContentType(bytes.subarray(0, 64)) ?? '')
    return place === 'removed' || place === 'unreadable' ? new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }) : file
  } catch {
    return file
  }
}
