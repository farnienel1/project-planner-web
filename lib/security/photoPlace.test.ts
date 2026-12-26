import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32 } from 'node:zlib'
import { clientErrorKind } from '../canonical/clientErrors.ts'
import { blankPhotoPlace, withoutPhotoPlace } from './photoPlace.ts'

/** Small HEIC files, built by hand: the boxes and items a phone writes, around a "picture" of 200 known bytes. */
const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0))
const uint = (value: number, size: number, little = false) => {
  const bytes = Array.from({ length: size }, (_, index) => Math.floor(value / 2 ** (8 * (size - 1 - index))) % 256)
  return little ? bytes.reverse() : bytes
}
const box = (type: string, body: number[], long = false) =>
  long ? [...uint(1, 4), ...text(type), ...uint(body.length + 16, 8), ...body] : [...uint(body.length + 8, 4), ...text(type), ...body]
const full = (type: string, version: number, body: number[]) => box(type, [version, 0, 0, 0, ...body])

const PICTURE = Array.from({ length: 200 }, (_, index) => (index * 7 + 3) % 256)
const LATITUDE = [51, 1, 30, 1, 2615, 100]
const LONGITUDE = [0, 1, 7, 1, 3999, 100]

/** Exif: a make, the way up (6), with `gps` a latitude and a longitude, and a second directory after the first. */
function exifItem({ little = false, gps = true, header = true }: { little?: boolean; gps?: boolean; header?: boolean } = {}) {
  const u16 = (value: number) => uint(value, 2, little)
  const u32 = (value: number) => uint(value, 4, little)
  const entry = (tag: number, type: number, count: number, value: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...value]
  const entries = gps ? 4 : 3
  const makeAt = 8 + 2 + entries * 12 + 4
  const nextAt = makeAt + 6
  const gpsAt = nextAt + 6
  const latitudeAt = gpsAt + 2 + 4 * 12 + 4
  const tiff = [
    ...text(little ? 'II' : 'MM'), ...u16(42), ...u32(8),
    ...u16(entries),
    ...entry(0x010f, 2, 6, u32(makeAt)),
    ...entry(0x0112, 3, 1, [...u16(6), 0, 0]),
    ...(gps ? entry(0x8825, 4, 1, u32(gpsAt)) : []),
    ...entry(0x9999, 4, 1, u32(77)),
    ...u32(nextAt),
    ...text('Phone\0'),
    ...u16(0), ...u32(0),
    ...(gps
      ? [
          ...u16(4),
          ...entry(1, 2, 2, [...text('N\0'), 0, 0]), ...entry(2, 5, 3, u32(latitudeAt)),
          ...entry(3, 2, 2, [...text('W\0'), 0, 0]), ...entry(4, 5, 3, u32(latitudeAt + 24)),
          ...u32(0),
          ...LATITUDE.flatMap(u32), ...LONGITUDE.flatMap(u32),
        ]
      : []),
  ]
  return header ? [...uint(6, 4), ...text('Exif\0\0'), ...tiff] : [...uint(0, 4), ...tiff]
}

/** What an app reads from the Exif item's first directory: its entries, and where the next directory is. */
function readDirectory(item: number[]) {
  const bytes = Uint8Array.from(item).subarray(4 + 6)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const little = bytes[0] === 0x49
  const count = view.getUint16(8, little)
  const tags = Array.from({ length: count }, (_, index) => view.getUint16(10 + index * 12, little))
  const values = Array.from({ length: count }, (_, index) => (tags[index] === 0x0112 ? view.getUint16(18 + index * 12, little) : view.getUint32(18 + index * 12, little)))
  return { tags, values, next: view.getUint32(10 + count * 12, little) }
}

const XMP = '<x:xmpmeta><rdf:RDF exif:GPSLatitude="51,30.4N" photoshop:City="Leeds"/></x:xmpmeta>'
const HDR_XMP = '<x:xmpmeta><rdf:RDF HDRGainMap:HDRGainMapVersion="65536" a="geocity"/></x:xmpmeta>'

type Item = { id: number; type: 'hvc1' | 'Exif' | 'mime'; data: number[]; inIdat?: boolean; extents?: number }
type Build = { iloc?: 0 | 1 | 2; infe?: 2 | 3; offsetSize?: 4 | 8; base?: number; longMeta?: boolean; declared?: number; lengths?: (length: number) => number }

function heic(items: Item[], { iloc = 1, infe = 2, offsetSize = 4, base = 0, longMeta = false, declared, lengths = (length) => length }: Build = {}) {
  const idSize = iloc === 2 ? 4 : 2
  const idat = items.filter((item) => item.inIdat).flatMap((item) => item.data)
  const ftyp = box('ftyp', [...text('heic'), 0, 0, 0, 0, ...text('mif1heic')])
  const pieces = (item: Item) => {
    const count = item.extents ?? 1
    const step = Math.ceil(item.data.length / count)
    return Array.from({ length: count }, (_, index) => item.data.slice(index * step, (index + 1) * step))
  }
  // Items in the file stand in `mdat`, their pieces with three other bytes between them.
  const meta = (mdatAt: number) => {
    let at = mdatAt
    let idatAt = 0
    const places = items.map((item) => {
      const extents = pieces(item).map((piece) => {
        const start = item.inIdat ? idatAt : at
        if (item.inIdat) idatAt += piece.length
        else at += piece.length + 3
        return [...(iloc === 0 ? [] : uint(0, 4)), ...uint(start - (item.inIdat ? 0 : base), offsetSize), ...uint(lengths(piece.length), 4)]
      })
      return [
        ...uint(item.id, idSize), ...(iloc === 0 ? [] : uint(item.inIdat ? 1 : 0, 2)), ...uint(0, 2), ...uint(item.inIdat ? 0 : base, 4),
        ...uint(extents.length, 2), ...extents.flat(),
      ]
    })
    return full('meta', 0, [
      ...full('hdlr', 0, [...uint(0, 4), ...text('pict'), ...uint(0, 13)]),
      ...full('iinf', 0, [
        ...uint(declared ?? items.length, 2),
        ...items.flatMap((item) => full('infe', infe, [...uint(item.id, infe === 3 ? 4 : 2), ...uint(0, 2), ...text(item.type), 0, ...(item.type === 'mime' ? text('application/rdf+xml\0') : [])])),
      ]),
      ...full('iloc', iloc, [offsetSize * 16 + 4, 4 * 16 + (iloc === 0 ? 0 : 4), ...uint(declared ?? items.length, idSize), ...places.flat()]),
      ...(idat.length ? box('idat', idat) : []),
    ])
  }
  const widen = (body: number[]) => (longMeta ? box('meta', body.slice(8), true) : body)
  const mdatAt = ftyp.length + widen(meta(0)).length + 8
  const mdat = items.filter((item) => !item.inIdat).flatMap((item) => pieces(item).flatMap((piece) => [...piece, 1, 2, 3]))
  return Uint8Array.from([...ftyp, ...widen(meta(mdatAt)), ...box('mdat', mdat)])
}

const picture: Item = { id: 1, type: 'hvc1', data: PICTURE }
/** Where `part` stands in the file, or -1. */
const find = (file: Uint8Array, part: ArrayLike<number>) => Buffer.from(file).indexOf(Buffer.from(Uint8Array.from(part)))
const coordinates = (little: boolean) => [LATITUDE, LONGITUDE].map((values) => values.flatMap((value) => uint(value, 4, little)))

test('the position goes, everything else stays where it was: both byte orders, every kind of list and place', () => {
  let files = 0
  for (const little of [false, true])
    for (const iloc of [0, 1, 2] as const)
      for (const inIdat of iloc === 0 ? [false] : [false, true])
        for (const extents of [1, 3])
          for (const shape of [{}, { offsetSize: 8 as const, base: 40, infe: 3 as const, longMeta: true }]) {
            const exif = exifItem({ little })
            const file = heic([picture, { id: 2, type: 'Exif', data: exif, inIdat, extents }], { iloc, ...shape })
            const before = file.slice()
            assert.equal(blankPhotoPlace(file), 'removed')
            assert.equal(file.length, before.length)
            // Only bytes of the Exif item changed; the picture is the same, at the same place.
            assert.equal(find(file, PICTURE), find(before, PICTURE))
            const changed = file.reduce((count, byte, at) => count + (byte === before[at] ? 0 : 1), 0)
            assert.ok(changed > 0 && changed < exif.length)
            if (extents === 1) {
              const item = [...file.subarray(find(before, exif), find(before, exif) + exif.length)]
              for (const values of coordinates(little)) assert.equal(find(file, values), -1)
              assert.ok(coordinates(little).every((values) => find(before, values) > 0))
              const [was, now] = [readDirectory(exif), readDirectory(item)]
              assert.deepEqual(was.tags, [0x010f, 0x0112, 0x8825, 0x9999])
              assert.deepEqual(now, { tags: [0x010f, 0x0112, 0x9999], values: [was.values[0], 6, 77], next: was.next })
            }
            assert.equal(blankPhotoPlace(file), 'none', 'a second time there is nothing left')
            files += 1
          }
  assert.equal(files, 2 * 5 * 2 * 2)
})

test('a photo with no position, or with no hidden items at all, is not touched', () => {
  for (const items of [[picture], [picture, { id: 2, type: 'Exif' as const, data: exifItem({ gps: false }) }], [picture, { id: 3, type: 'mime' as const, data: text(HDR_XMP) }]]) {
    const file = heic(items)
    const before = file.slice()
    assert.equal(blankPhotoPlace(file), 'none')
    assert.deepEqual(file, before)
  }
})

test('an XMP text with a place becomes spaces', () => {
  const file = heic([picture, { id: 2, type: 'Exif', data: exifItem() }, { id: 3, type: 'mime', data: text(XMP) }])
  const at = find(file, text(XMP))
  assert.equal(blankPhotoPlace(file), 'removed')
  assert.ok(file.subarray(at, at + XMP.length).every((byte) => byte === 0x20))
  assert.equal(find(file, coordinates(false)[0]), -1)
})

test('an Exif part without its usual first letters is read too', () => {
  const file = heic([picture, { id: 2, type: 'Exif', data: exifItem({ header: false }) }])
  assert.equal(blankPhotoPlace(file), 'removed')
})

test('a file that cannot be read is left as it is, and quickly', () => {
  const good = heic([picture, { id: 2, type: 'Exif', data: exifItem() }])
  const same = (file: Uint8Array, name: string) => {
    const before = file.slice()
    const started = performance.now()
    assert.equal(blankPhotoPlace(file), 'unreadable', name)
    assert.ok(performance.now() - started < 1000, name)
    assert.deepEqual(file, before, name)
  }
  same(good.slice(0, 60), 'cut in the lists')
  same(good.slice(0, good.length - 40), 'cut in the Exif part')
  same(heic([picture, { id: 2, type: 'Exif', data: exifItem() }], { lengths: () => 0 }), 'no lengths')
  same(heic([picture, { id: 2, type: 'Exif', data: exifItem() }], { lengths: () => 0xffffffff }), 'lengths past the end')
  same(heic([picture, { id: 2, type: 'Exif', data: text('not an Exif part at all') }]), 'no TIFF part')
  // Entries that say there are 65,535 of them, in the lists and in the directories.
  same(heic([picture, { id: 2, type: 'Exif', data: exifItem() }], { declared: 0xffff }), 'too many items')
  const exif = exifItem()
  for (const at of [4 + 6 + 8, 4 + 6 + 8 + 2 + 4 * 12 + 4 + 6 + 6]) {
    const wrong = [...exif]
    wrong.splice(at, 2, 0xff, 0xff)
    same(heic([picture, { id: 2, type: 'Exif', data: wrong }]), `too many entries at ${at}`)
  }
  for (let length = 0; length < good.length; length += 1) blankPhotoPlace(good.slice(0, length))
  // Any one byte wrong: never an error, never longer or shorter, and the picture is not touched.
  const [from, to] = [find(good, PICTURE), find(good, PICTURE) + PICTURE.length]
  for (let at = 0; at < good.length; at += 1)
    for (const value of [0, 0x7f, 0xff]) {
      const file = good.slice()
      file[at] = value
      const wrong = file.slice(from, to)
      blankPhotoPlace(file)
      assert.equal(file.length, good.length)
      assert.deepEqual(file.subarray(from, to), wrong, `byte ${at}`)
    }
})

/** The Exif part as a JPEG, WebP or PNG holds it: "Exif\0\0" and the TIFF part, or the TIFF part alone. */
const exifPart = (options: Parameters<typeof exifItem>[0], header = true) => exifItem(options).slice(header ? 4 : 10)
const segment = (marker: number, body: number[]) => [0xff, marker, ...uint(body.length + 2, 2), ...body]
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const chunk = (type: string, body: number[]) => [...uint(body.length, 4), ...text(type), ...body, ...uint(crc32(Uint8Array.from([...text(type), ...body])), 4)]
const riffChunk = (type: string, body: number[]) => [...text(type), ...uint(body.length, 4, true), ...body, ...(body.length % 2 ? [0] : [])]
/** The picture's own bytes in a JPEG hold 0xFF only before a 0 or a restart mark. */
const SCAN = [...PICTURE.map((byte) => (byte === 0xff ? 0xfe : byte)), 0xff, 0x00, 0xe1, 0xff, 0xd0, 0xe1, 5]
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0'
const XMP_PIECE_ID = 'http://ns.adobe.com/xmp/extension/\0'
const xmpPiece = (offset: number, body: string, id = 'A'.repeat(32)) => segment(0xe1, [...text(XMP_PIECE_ID + id), ...uint(9999, 4), ...uint(offset, 4), ...text(body)])

function jpeg(parts: number[][], after: ArrayLike<number> = []) {
  return Uint8Array.from([0xff, 0xd8, ...segment(0xe0, text('JFIF\0')), ...parts.flat(), ...segment(0xdb, [0, 1, 2, 3]), ...segment(0xda, [1, 2]), ...SCAN, 0xff, 0xd9, ...Array.from(after)])
}
function webp(chunks: number[][]) {
  const body = [...text('WEBP'), ...riffChunk('VP8X', uint(8, 10, true)), ...riffChunk('VP8 ', [...PICTURE, 9]), ...chunks.flat()]
  return Uint8Array.from([...text('RIFF'), ...uint(body.length, 4, true), ...body])
}
const png = (chunks: number[][]) => Uint8Array.from([...PNG_START, ...chunk('IHDR', uint(1, 13)), ...chunks.flat(), ...chunk('IDAT', PICTURE), ...chunk('IEND', [])])
const itxt = (name: string, words: string, packed = 0) => chunk('iTXt', [...text(`${name}\0`), packed, 0, ...text('en\0\0'), ...text(words)])

function checksumsHold(file: Uint8Array) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  for (let at = 8; at < file.length; ) {
    const size = view.getUint32(at)
    if (view.getUint32(at + 8 + size) !== crc32(file.subarray(at + 4, at + 8 + size))) return false
    at += 12 + size
  }
  return true
}

/** `part` is blanked, and not one byte outside it (and a PNG's checksum of it) is another. */
function blankedOnly(before: Uint8Array, part: number[], checksum = 0) {
  const file = before.slice()
  assert.equal(blankPhotoPlace(file), 'removed')
  assert.equal(file.length, before.length)
  const at = find(before, part)
  assert.ok(at > 0)
  file.forEach((byte, index) => assert.ok(byte === before[index] || (index >= at && index < at + part.length + checksum), `byte ${index}`))
  if (checksum) assert.ok(checksumsHold(before) && checksumsHold(file))
  assert.equal(blankPhotoPlace(file.slice()), 'none', 'a second time there is nothing left')
  return { file, part: [...file.subarray(at, at + part.length)] }
}

test('JPEG, WebP and PNG: the position in the Exif part goes, and nothing else', () => {
  for (const little of [false, true]) {
    const [exif, bare] = [exifPart({ little }), exifPart({ little }, false)]
    const withOther = jpeg([segment(0xe1, exifPart({ little, gps: false }))], jpeg([segment(0xe1, exif)]))
    const files: Array<[Uint8Array, number[], number]> = [
      [jpeg([segment(0xe1, exif)]), exif, 0],
      [withOther, exif, 0],
      [webp([riffChunk('EXIF', bare)]), bare, 0],
      [webp([riffChunk('XYZW', [1, 2, 3]), riffChunk('EXIF', exif)]), exif, 0],
      [png([chunk('eXIf', bare)]), bare, 4],
    ]
    for (const [file, part, checksum] of files) {
      const now = blankedOnly(file, part, checksum)
      const { tags, values } = readDirectory([...uint(0, part === bare ? 10 : 4), ...now.part])
      assert.deepEqual([tags, values.slice(1)], [[0x010f, 0x0112, 0x9999], [6, 77]], 'the way up stays')
      for (const position of coordinates(little)) assert.equal(find(now.file, position), -1)
    }
  }
})

test('JPEG, WebP and PNG: a text that holds a place becomes spaces', () => {
  const files: Array<[Uint8Array, number[], number]> = [
    [jpeg([segment(0xe1, [...text(XMP_ID), ...text(XMP)])]), text(XMP), 0],
    [webp([riffChunk('XMP ', text(XMP))]), text(XMP), 0],
    [png([itxt('XML:com.adobe.xmp', XMP)]), text(XMP), 4],
    [png([chunk('tEXt', text('exif:GPSLatitude\x0051/1, 30/1'))]), text('51/1, 30/1'), 4],
    [png([chunk('tEXt', text('Location\0Leeds'))]), text('Leeds'), 4],
    [png([itxt('Comment', 'photoshop:City Leeds')]), text('photoshop:City Leeds'), 4],
    [png([chunk('tEXt', text('Raw profile type exif\x004d4d002a'))]), text('4d4d002a'), 4],
  ]
  // UTF-16.
  const wide = [...XMP].flatMap((letter) => [letter.charCodeAt(0), 0])
  files.push([webp([riffChunk('XMP ', wide)]), wide, 0])
  for (const [file, part, checksum] of files) assert.ok(blankedOnly(file, part, checksum).part.every((byte) => byte === 0x20))
  // A packed XMP text nobody can read here goes whole, and is a plain text of spaces from then on.
  for (const [name, type, body] of [['XML:com.adobe.xmp', 'iTXt', '\x01\0en\0\0\x78\x9cpacked'], ['XML:com.adobe.xmp', 'zTXt', '\0\x78\x9cpacked'], ['Raw profile type exif', 'zTXt', '\0\x78\x9cpacked']]) {
    const whole = text(`${type}${name}\0${body}`)
    assert.deepEqual(blankedOnly(png([chunk(type, whole.slice(4))]), whole, 4).part, text(`tEXt${name}\0${' '.repeat(body.length)}`))
  }
  // A text too long for one segment: a field cut in two, its pieces the wrong way round, beside another text.
  const pieces = jpeg([xmpPiece(14, 'atitude="51,30.4N"/>'), xmpPiece(0, '<x:a exif:GPSL'), xmpPiece(0, '<x:other a="1"/>', 'B'.repeat(32))])
  const before = pieces.slice()
  assert.equal(blankPhotoPlace(pieces), 'removed')
  assert.equal(pieces.length, before.length)
  assert.deepEqual([find(pieces, text('atitude')), find(pieces, text('GPSL')), find(pieces, text('<x:other a="1"/>'))], [-1, -1, find(before, text('<x:other a="1"/>'))])
  assert.equal(pieces.filter((byte, at) => byte !== before[at]).length, '<x:a exif:GPSLatitude="51,30.4N"/>'.replaceAll(' ', '').length)
})

test('JPEG, WebP and PNG: with no place in a hidden part, not one byte changes', () => {
  const plain = exifPart({ gps: false })
  for (const file of [
    jpeg([]),
    jpeg([segment(0xe1, plain), segment(0xe1, [...text(XMP_ID), ...text(HDR_XMP)]), segment(0xe1, text('Something else\0GPSLatitude'))]),
    // Bytes that only look like a part: inside another one, and after the picture.
    jpeg([segment(0xe2, segment(0xe1, exifPart({})))], segment(0xe1, exifPart({}))),
    webp([]),
    webp([riffChunk('EXIF', plain), riffChunk('XMP ', text(HDR_XMP))]),
    png([]),
    png([chunk('eXIf', plain), itxt('XML:com.adobe.xmp', HDR_XMP), chunk('tEXt', text('Software\0Camera: 5')), chunk('zTXt', text('Comment\0\0packed'))]),
  ]) {
    const before = file.slice()
    assert.equal(blankPhotoPlace(file), 'none')
    assert.deepEqual(file, before)
  }
})

test('JPEG, WebP and PNG: a broken file never throws, keeps its length, and its picture is not touched', () => {
  const [exif, bare] = [exifPart({}), exifPart({}, false)]
  for (const [good, body] of [
    [jpeg([segment(0xe1, exif), segment(0xe1, [...text(XMP_ID), ...text(XMP)])]), SCAN],
    [webp([riffChunk('EXIF', bare), riffChunk('XMP ', text(XMP))]), PICTURE],
    [png([chunk('eXIf', bare), itxt('XML:com.adobe.xmp', XMP)]), PICTURE],
  ] as const) {
    const [from, to] = [find(good, body), find(good, body) + body.length]
    for (let length = 0; length < good.length; length += 1) blankPhotoPlace(good.slice(0, length))
    for (let at = 0; at < good.length; at += 1)
      for (const value of [0, 0x7f, 0xff]) {
        const file = good.slice()
        file[at] = value
        const wrong = file.slice(from, to)
        blankPhotoPlace(file)
        assert.equal(file.length, good.length)
        assert.deepEqual(file.subarray(from, to), wrong, `byte ${at}`)
      }
  }
  // Cut in its lists, a text that goes on after a zero, no TIFF part: the place may still be there.
  for (const file of [
    jpeg([segment(0xe1, exif)]).slice(0, 60),
    webp([riffChunk('EXIF', bare)]).slice(0, -20),
    png([chunk('eXIf', bare)]).slice(0, 60),
    png([itxt('XML:com.adobe.xmp', '<x:a/>\0exif:GPSLatitude')]),
    jpeg([segment(0xe1, text('Exif\0\0no TIFF part'))]),
  ]) {
    const before = file.slice()
    assert.equal(blankPhotoPlace(file), 'unreadable')
    assert.deepEqual(file, before)
  }
})

/** A film: its data first, then its lists, with what is given in `moov`, and in the `udta` of `moov` and of a track. */
const XYZ = [...uint(18, 2), 0x15, 0xc7, ...text('+51.5000-000.1200/')]
const LOCI = [...uint(0, 4), 0x15, 0xc7, ...text('Leeds\0'), 0, ...uint(0x331a, 4), ...uint(51 * 65536, 4), ...uint(0, 4), 0, 0]
const APPLE_KEY = 'com.apple.quicktime.location.ISO6709'
const FILM_BODY = Array.from({ length: 90 }, (_, index) => (index * 11 + 1) % 250)
const filmMeta = (whole: boolean) => {
  const keys = ['com.apple.quicktime.make', APPLE_KEY].flatMap((name) => [...uint(name.length + 8, 4), ...text(`mdta${name}`)])
  const value = (index: number, words: string) => box(String.fromCharCode(0, 0, 0, index), box('data', [...uint(1, 4), ...uint(0, 4), ...text(words)]))
  const body = [...full('hdlr', 0, [...uint(0, 4), ...text('mdta')]), ...full('keys', 0, [...uint(2, 4), ...keys]), ...box('ilst', [...value(1, 'Phone'), ...value(2, '+51.6000-000.3000/')])]
  return box('meta', whole ? [0, 0, 0, 0, ...body] : body)
}
const film = (inMoov: number[], inUdta: number[]) => [
  ...box('ftyp', text('mp42')), ...box('mdat', FILM_BODY), ...box('moov', [...full('mvhd', 0, uint(7, 20)), ...box('trak', box('udta', inUdta)), ...inMoov, ...box('udta', [...box('\xa9mak', text('Phone')), ...inUdta])]),
]
/** What a phone of another maker puts between the picture and the film, and after it. */
const TRAILER = text('MotionPhoto_Data')

test('a film behind a JPEG or in a HEIC: its place goes, and nothing else', () => {
  const places = [box('\xa9xyz', XYZ), box('loci', LOCI)]
  for (const [part, blank] of [
    ...places.map((place) => [place, [...place.slice(0, 4), ...text('free'), ...text(' '.repeat(place.length - 8))]]),
    ...[filmMeta(true), filmMeta(false)].map((meta) => {
      const at = find(Uint8Array.from(meta), text('+51.6000'))
      return [meta, [...meta.slice(0, at), ...text(' '.repeat(meta.length - at))]]
    }),
  ])
    for (const inside of [film(part, []), film([], part)]) {
      const now = Buffer.from(Uint8Array.from(inside)).toString('latin1').replaceAll(Buffer.from(Uint8Array.from(part)).toString('latin1'), Buffer.from(Uint8Array.from(blank)).toString('latin1'))
      const files = (body: number[]) => [
        jpeg([], body), jpeg([], [...TRAILER, ...body, ...text('SEFT'), 1, 2, 3, 4, 5]), jpeg([], [...jpeg([]), ...body]),
        Uint8Array.from([...heic([picture]), ...box('mpvd', body)]), Uint8Array.from([...heic([picture]), ...body]),
      ]
      const after = files(text(now))
      files(inside).forEach((file, index) => {
        assert.equal(blankPhotoPlace(file), 'removed')
        assert.ok(Buffer.from(file).equals(Buffer.from(after[index])), `file ${index}`)
        assert.equal(blankPhotoPlace(file), 'none')
      })
    }
  const plain = jpeg([], film([], []))
  const before = plain.slice()
  assert.equal(blankPhotoPlace(plain), 'none')
  assert.deepEqual(plain, before)
})

test('a film that cannot be read says so, and the place in the photo still goes', () => {
  const good = film(box('\xa9xyz', XYZ), [])
  const at = (name: string) => find(Uint8Array.from(good), text(name)) - 4
  const wrong = (from: number, bytes: number[]) => [...good.slice(0, from), ...bytes, ...good.slice(from + bytes.length)]
  const nested = Array.from({ length: 40 }).reduce<number[]>((inside) => box('udta', inside), box('\xa9xyz', XYZ))
  const keys = filmMeta(true)
  const keyAt = find(Uint8Array.from(keys), text('keys')) + 12
  for (const [name, body] of Object.entries({
    'no lists': film([], []).slice(0, 60),
    'cut in its lists': good.slice(0, -12),
    'a box of 4 GB': wrong(at('trak'), uint(0xffffffff, 4)),
    'a film of 4 GB': wrong(at('mdat'), uint(0xffffffff, 4)),
    'a box larger than a number': wrong(at('trak'), [0, 0, 0, 1, ...text('trak'), ...uint(0xffffffff, 4), ...uint(0xffffffff, 4)]),
    'a box shorter than its start': wrong(at('trak'), uint(4, 4)),
    'data to the end of the file': wrong(at('mdat'), uint(0, 4)),
    'lists in lists': film(nested, []),
    'a name of no length': film([...keys.slice(0, keyAt), ...uint(0, 4), ...keys.slice(keyAt + 4)], []),
    'a name of 4 GB': film([...keys.slice(0, keyAt), ...uint(0xffffffff, 4), ...keys.slice(keyAt + 4)], []),
  })) {
    const exif = exifPart({})
    const [file, plain] = [jpeg([segment(0xe1, exif)], body), jpeg([segment(0xe1, exif)])]
    assert.equal(blankPhotoPlace(plain), 'removed')
    assert.equal(blankPhotoPlace(file), 'unreadable', name)
    assert.deepEqual(file.subarray(0, plain.length), plain, name)
    assert.deepEqual(file.subarray(plain.length, plain.length + at('moov')), Uint8Array.from(body.slice(0, at('moov'))), name)
  }
  // Any one byte wrong, or the file cut anywhere: the data of the film and the picture are not touched.
  const whole = jpeg([], film(filmMeta(true), box('loci', LOCI)))
  for (let length = 0; length < whole.length; length += 1) blankPhotoPlace(whole.slice(0, length))
  const parts = [SCAN, FILM_BODY].map((part) => [find(whole, part), find(whole, part) + part.length])
  for (let index = 0; index < whole.length; index += 1)
    for (const value of [0, 0x7f, 0xff]) {
      const file = whole.slice()
      file[index] = value
      const before = file.slice()
      blankPhotoPlace(file)
      assert.equal(file.length, whole.length)
      for (const [from, to] of parts) assert.deepEqual(file.subarray(from, to), before.subarray(from, to), `byte ${index}`)
    }
})

test('a HEIC: the photo\'s own place goes however many places its film names, and a film that is not found is said', () => {
  const alone = heic([picture, { id: 2, type: 'Exif', data: exifItem() }])
  const own = alone.slice()
  assert.equal(blankPhotoPlace(own), 'removed')
  const many = film(Array.from({ length: 1200 }).flatMap(() => box('\xa9xyz', XYZ)), [])
  const file = Uint8Array.from([...alone, ...box('mpvd', many)])
  assert.equal(blankPhotoPlace(file), 'unreadable')
  assert.deepEqual(file.subarray(0, own.length), own)
  // Other bytes in front of the film, and a film that says it is longer than the file.
  const body = film(box('\xa9xyz', XYZ), [])
  const long = box('mpvd', body)
  for (const after of [[...text('MotionPhoto_Data'), ...body], [...uint(long.length + 50, 4), ...long.slice(4)]]) {
    const hidden = Uint8Array.from([...alone, ...after])
    assert.equal(blankPhotoPlace(hidden), 'unreadable')
    assert.deepEqual(hidden.subarray(0, own.length), own)
  }
  // Fewer bytes than a box: no film.
  assert.equal(blankPhotoPlace(Uint8Array.from([...alone, 1, 2, 3])), 'removed')
})

/** An Exif part whose second directory has a position of its own, or another directory after it, and a small picture last. */
function exifWithSmall(little: boolean, small: number[], { gps = true, next = 0 }: { gps?: boolean; next?: number } = {}) {
  const u16 = (value: number) => uint(value, 2, little)
  const u32 = (value: number) => uint(value, 4, little)
  const entry = (tag: number, type: number, count: number, value: number) => [...u16(tag), ...u16(type), ...u32(count), ...u32(value)]
  const secondAt = 8 + 2 + 12 + 4
  const entries = gps ? 3 : 2
  const gpsAt = secondAt + 2 + entries * 12 + 4
  const smallAt = gpsAt + (gps ? 2 + 12 + 4 + 24 : 0)
  return [
    ...text('Exif\0\0'), ...text(little ? 'II' : 'MM'), ...u16(42), ...u32(8),
    ...u16(1), ...entry(0x0100, 4, 1, 640), ...u32(secondAt),
    ...u16(entries), ...entry(0x0201, 4, 1, smallAt), ...entry(0x0202, 4, 1, small.length), ...(gps ? entry(0x8825, 4, 1, gpsAt) : []), ...u32(next),
    ...(gps ? [...u16(1), ...entry(2, 5, 3, gpsAt + 18), ...u32(0), ...LATITUDE.flatMap(u32)] : []),
    ...small,
  ]
}

test('the small picture in the Exif part loses its place too, and the position of the second directory goes', () => {
  for (const little of [false, true]) {
    const own = exifPart({ little })
    const small = [...jpeg([segment(0xe1, own), segment(0xe1, [...text(XMP_ID), ...text(XMP)])])]
    const cleaned = Uint8Array.from(small)
    assert.equal(blankPhotoPlace(cleaned), 'removed')
    for (const gps of [true, false]) {
      const exif = exifWithSmall(little, small, { gps })
      for (const [file, checksum] of [[jpeg([segment(0xe1, exif)]), 0], [webp([riffChunk('EXIF', exif)]), 0], [png([chunk('eXIf', exif)]), 4], [heic([picture, { id: 2, type: 'Exif', data: [...uint(6, 4), ...exif] }]), 0]] as const) {
        const now = blankedOnly(file, exif, checksum)
        // The small picture is the one its own photo would be, at the same place; the first directory is as it was.
        assert.deepEqual(now.part.slice(-small.length), [...cleaned])
        assert.deepEqual(now.part.slice(0, 32), exif.slice(0, 32))
        for (const values of coordinates(little)) assert.equal(find(now.file, values), -1)
        // The second directory still says where the small picture is.
        const second = readDirectory([...uint(0, 4), ...now.part.slice(0, 6 + 8), ...now.part.slice(6 + 26)])
        assert.deepEqual([second.tags, second.values[1]], [[0x0201, 0x0202], small.length])
      }
    }
  }
})

test('one small picture deep: a place in one inside that is reported, and so are directories that never end', () => {
  const deep = exifWithSmall(false, [...jpeg([segment(0xe1, exifWithSmall(false, [...jpeg([segment(0xe1, exifPart({}))])], { gps: false }))])], { gps: false })
  assert.equal(blankPhotoPlace(jpeg([segment(0xe1, deep)])), 'unreadable')
  for (const next of [8, 26, 0xffffffff]) {
    const file = jpeg([segment(0xe1, exifWithSmall(false, [...jpeg([])], { next }))])
    const before = file.slice()
    assert.equal(blankPhotoPlace(file), 'unreadable')
    assert.equal(find(file, LATITUDE.flatMap((value) => uint(value, 4))), -1, 'what can be read is blanked')
    assert.equal(find(file, SCAN), find(before, SCAN))
  }
})

test('a large or hostile file is read in a moment', () => {
  const SIZE = 5_000_000
  const joined = (start: number[], body: Uint8Array) => {
    const file = new Uint8Array(start.length + body.length)
    file.set(start)
    file.set(body, start.length)
    return file
  }
  const letters = (unit: string) => Uint8Array.from(Buffer.from(unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE), 'latin1'))
  const inWebp = (type: string, body: Uint8Array) => joined([...text('RIFF'), ...uint(0, 4), ...text('WEBP'), ...text(type), ...uint(body.length, 4, true)], body)
  // 65,535 entries that are all the position's, each with a directory of 64 values over half the part.
  const many = new Uint8Array(SIZE)
  many.set([...text('MM'), 0, 42, ...uint(8, 4), 0xff, 0xff])
  for (let index = 0; index < 0xffff; index += 1) many.set([0x88, 0x25, 0, 4, 0, 0, 0, 1, ...uint(800_000 + (index % 2000) * 800, 4)], 10 + index * 12)
  for (let index = 0; index < 2000; index += 1) {
    many.set([0, 64], 800_000 + index * 800)
    for (let entry = 0; entry < 64; entry += 1) many.set([0, 2, 0, 7, ...uint(2_400_000, 4), ...uint(2_500_000, 4)], 800_002 + index * 800 + entry * 12)
  }
  const nameless = full('infe', 2, [...uint(7, 2), ...uint(0, 2), ...text('mime'), ...text('a'.repeat(8))])
  const heicStart = [...heic([picture]).subarray(0, 24)]
  const files: Record<string, Uint8Array> = {
    'one long word': inWebp('XMP ', letters('a')),
    'words of 40 letters': inWebp('XMP ', letters(`a:${'b'.repeat(40)}`)),
    'nothing but colons': inWebp('XMP ', letters('a:')),
    'nothing but spaces': inWebp('XMP ', letters(' ')),
    'the position again and again': inWebp('EXIF', many),
    'JPEG of empty parts': joined([0xff, 0xd8], letters('\xff\xe1\x00\x08Exif\0\0')),
    'JPEG of pieces': joined([0xff, 0xd8], letters(`\xff\xe1\x00\x50${XMP_PIECE_ID}${'A'.repeat(32)}\0\0\0\0\0\0\0\0abc`)),
    'JPEG of marks': joined([0xff, 0xd8], letters('\xff')),
    'JPEG of wrong lengths': joined([0xff, 0xd8], letters('\xff\xe1\xff\xff')),
    'PNG of empty parts': joined(PNG_START, letters('\0\0\0\0eXIf\0\0\0\0')),
    'film of lists in lists': jpeg([], [...box('ftyp', []), ...box('moov', Array.from({ length: 60_000 }, (_, index) => [...uint((60_000 - index) * 8, 4), ...text('udta')]).flat())]),
    'film of places': joined([...jpeg([]), ...box('ftyp', []), ...uint(SIZE + 8, 4), ...text('moov')], letters('\0\0\0\x08\xa9xyz')),
    'film of names': joined([...jpeg([]), ...box('ftyp', []), ...uint(SIZE + 24, 4), ...text('moov'), ...uint(SIZE + 16, 4), ...text('meta'), ...uint(SIZE + 8, 4), ...text('keys')], letters('\0\0\0\x08mdta')),
    'small pictures without an end': inWebp('EXIF', joined([...text('II'), 42, 0, ...uint(0, 4)], letters('\xff\xd8\xff\xe1\x00\x08Exif\0\0'))),
    'HEIC of empty boxes': joined(heicStart, letters('\0\0\0\x08free')),
    'HEIC of nameless items': joined([...heicStart, ...uint(SIZE + 26, 4), ...text('meta'), ...uint(0, 4), ...uint(SIZE + 14, 4), ...text('iinf'), ...uint(0, 6)], letters(String.fromCharCode(...nameless))),
  }
  for (const [name, file] of Object.entries(files)) {
    const started = performance.now()
    blankPhotoPlace(file)
    const took = performance.now() - started
    assert.ok(took < 3000, `${name}: ${Math.round(took)} ms`)
  }
})

test('other files are not read', () => {
  for (const file of [Uint8Array.from(text('GIF89a')), Uint8Array.from(text('%PDF-1.7')), new Uint8Array(0)]) assert.equal(blankPhotoPlace(file), 'notPhoto')
})

test('the photo handed on keeps its name, type and date; one that may still hold a place is reported, never refused', async () => {
  const file = (bytes: Uint8Array) => new File([bytes as BlobPart], 'IMG_1.HEIC', { type: 'image/heic', lastModified: 5 })
  const good = heic([picture, { id: 2, type: 'Exif', data: exifItem() }])
  const reports: string[][] = []
  const report = (...words: string[]) => void reports.push(words)
  const out = await withoutPhotoPlace(file(good), report)
  assert.deepEqual([out.name, out.type, out.lastModified, out.size], ['IMG_1.HEIC', 'image/heic', 5, good.length])
  assert.equal(find(new Uint8Array(await out.arrayBuffer()), coordinates(false)[0]), -1)
  const plain = file(heic([picture]))
  assert.equal(await withoutPhotoPlace(plain, report), plain, 'the same file when nothing was taken out')
  assert.deepEqual(reports, [])
  assert.equal((await withoutPhotoPlace(file(good.slice(0, 60)), report)).size, 60)
  // The kind of photo is all the report has: not its name, nothing of what is in it.
  assert.deepEqual(reports, [['image/heic']])
  assert.equal(clientErrorKind('PhotoPlaceLeft', 'image/heic'), 'PhotoPlaceLeft image/heic')
})

test('every way a photo is prepared for upload takes the place out of one the browser cannot redraw', async () => {
  // Node has no `createImageBitmap`, as a browser that cannot read the photo.
  const { prepareClientUpload } = await import('./stripPhotoLocation.ts')
  const { prepareClaimEvidencePhoto } = await import('../claims/prepareClaimEvidencePhoto.ts')
  const { prepareAuditPhoto } = await import('../siteAudit/prepareAuditPhoto.ts')
  const exif = exifPart({})
  for (const [bytes, name, type, body] of [
    [heic([picture, { id: 2, type: 'Exif', data: exifItem() }]), 'IMG_1.HEIC', 'image/heic', PICTURE],
    [jpeg([segment(0xe1, exif)]), 'IMG_1.jpg', 'image/jpeg', SCAN],
    [webp([riffChunk('EXIF', exif)]), 'IMG_1.webp', 'image/webp', PICTURE],
    [png([chunk('eXIf', exif)]), 'IMG_1.png', 'image/png', PICTURE],
  ] as const) {
    const photo = () => new File([bytes as BlobPart], name, { type })
    const upload = await prepareClientUpload(photo(), 'work')
    assert.equal(upload.error, null)
    const audit = await prepareAuditPhoto(photo(), 'Europe/London')
    URL.revokeObjectURL(audit.previewUrl)
    for (const file of [upload.file, audit.file, await prepareClaimEvidencePhoto(photo(), 'Europe/London')]) {
      const out = new Uint8Array(await file.arrayBuffer())
      assert.deepEqual([file.type, file.name, out.length], [type, name, bytes.length])
      assert.ok(find(out, body) > 0)
      for (const values of coordinates(false)) assert.equal(find(out, values), -1)
    }
  }
})
