import { zlibSync } from 'fflate'
import { healthSafetySignatureImageSpec } from '@/lib/canonical'

/** Stored signatures are raw PNG base64 (iOS `signatureImageBase64`). */

export function stripPngDataUrl(value: string): string {
  return value.replace(/^data:image\/png;base64,/i, '')
}

export function signaturePngSrc(base64: string | null | undefined): string | null {
  const raw = (base64 || '').trim()
  if (!raw) return null
  if (/^data:image\//i.test(raw)) return raw
  return `data:image/png;base64,${raw}`
}

export function hasSignatureInk(base64: string | null | undefined): boolean {
  return Boolean((base64 || '').trim())
}

type Rgba = Uint8ClampedArray

/** The box around the ink of RGBA pixels on a clear background, or null without ink. */
export function inkBox(rgba: Rgba, width: number, height: number): { x: number; y: number; width: number; height: number } | null {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] === 0) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/** The strength of each pixel's ink as one of `levels` even steps, 0 clear and `levels - 1` full. */
export function inkSteps(rgba: Rgba, levels: number): Uint8Array {
  return Uint8Array.from({ length: rgba.length / 4 }, (_, at) => Math.round((rgba[at * 4 + 3] / 255) * (levels - 1)))
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value
})

function pngChunk(name: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(data.length + 12)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  chunk.set([...name].map((char) => char.charCodeAt(0)), 4)
  chunk.set(data, 8)
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, data.length + 8)) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  view.setUint32(data.length + 8, (crc ^ 0xffffffff) >>> 0)
  return chunk
}

/**
 * A PNG (base64) of `steps` in one ink colour on a clear background, with a palette: about a third of the length the
 * browser's own 32-bit PNG of the same picture has.
 */
export function inkPng(steps: Uint8Array, width: number, height: number, ink: readonly [number, number, number], levels: number): string {
  const lines = new Uint8Array((width + 1) * height)
  for (let y = 0; y < height; y += 1) lines.set(steps.subarray(y * width, (y + 1) * width), y * (width + 1) + 1)
  const header = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 8, 3, 0, 0, 0])
  new DataView(header.buffer).setUint32(0, width)
  new DataView(header.buffer).setUint32(4, height)
  const colours = Array.from({ length: levels }, () => [...ink]).flat()
  const strengths = Array.from({ length: levels }, (_, step) => Math.round((step / (levels - 1)) * 255))
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('PLTE', new Uint8Array(colours)),
    pngChunk('tRNS', new Uint8Array(strengths)),
    pngChunk('IDAT', zlibSync(lines, { level: 9 })),
    pngChunk('IEND', new Uint8Array()),
  ]
  return btoa(parts.map((part) => Array.from(part, (byte) => String.fromCharCode(byte)).join('')).join(''))
}

/** A signature drawn on a clear canvas as the rulebook stores it on a talk or RAMS (`healthSafetySignatureImageSpec`). */
export function signaturePng(source: HTMLCanvasElement, ink: readonly [number, number, number]): string | null {
  const spec = healthSafetySignatureImageSpec()
  const drawn = source.getContext('2d')?.getImageData(0, 0, source.width, source.height)
  const box = drawn ? inkBox(drawn.data, source.width, source.height) : null
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!box || !context) return null
  let png = ''
  for (let scale = Math.min(1, spec.maxWidth / box.width, spec.maxHeight / box.height), tries = 0; tries < 8; scale *= 0.85, tries += 1) {
    const [width, height] = [Math.max(1, Math.round(box.width * scale)), Math.max(1, Math.round(box.height * scale))]
    context.canvas.width = width
    context.canvas.height = height
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, width, height)
    png = inkPng(inkSteps(context.getImageData(0, 0, width, height).data, spec.levels), width, height, ink, spec.levels)
    if (png.length <= spec.maxBase64Length) break
  }
  return png
}
