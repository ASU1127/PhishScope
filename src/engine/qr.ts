import jsQR from 'jsqr'
import { InspectionError, type Policy } from '../shared/schema'
import { parseAddress } from './domain'
import { scanUrl } from './url'

export const imageLimit = 8 * 1024 * 1024

// Read dimensions before decoding to keep unusually large rasters out of the worker.
export function dimensions(data: Uint8Array): [number, number] | null {
  if (data.length < 24 || data.length > imageLimit) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const ascii = (i: number, n: number) => String.fromCharCode(...data.subarray(i, i + n))
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && ascii(12, 4) === 'IHDR')
    return [view.getUint32(16), view.getUint32(20)]
  if (view.getUint16(0) === 0xffd8) {
    let i = 2
    while (i + 9 <= data.length && data[i] === 255) {
      if (data[i + 1] === 255) {
        i++
        continue
      }
      const marker = data[i + 1]
      if (marker === 0xda || marker === 0xd9) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return [view.getUint16(i + 7), view.getUint16(i + 5)]
      const len = view.getUint16(i + 2)
      if (len < 2) break
      i += 2 + len
    }
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP' && data.length >= 30) {
    const le24 = (i: number) => data[i] + (data[i + 1] << 8) + (data[i + 2] << 16)
    if (ascii(12, 4) === 'VP8X') return [1 + le24(24), 1 + le24(27)]
    if (ascii(12, 4) === 'VP8L' && data[20] === 0x2f)
      return [1 + (view.getUint32(21, true) & 0x3fff), 1 + ((view.getUint32(21, true) >>> 14) & 0x3fff)]
    if (ascii(12, 4) === 'VP8 ') return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
  }
  return null
}

export async function readQr(bytes: Uint8Array) {
  const wh = dimensions(bytes)
  if (!wh || wh[0] < 1 || wh[1] < 1 || wh[0] * wh[1] > 25000000 || Math.max(...wh) > 13000) {
    throw new InspectionError([
      'Use a PNG, JPEG or WebP image up to 8 MB and 25 megapixels.',
      '请选择不超过 8 MB、2,500 万像素的 PNG、JPEG 或 WebP 图片。',
    ])
  }
  const f = Math.min(1, 1800 / Math.max(...wh))
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]), {
    resizeWidth: Math.max(1, Math.round(wh[0] * f)),
    resizeHeight: Math.max(1, Math.round(wh[1] * f)),
    resizeQuality: 'high',
  }).catch(() => {
    throw new InspectionError([
      'Image decoding failed. Try a different screenshot.',
      '无法解析图片，请换一张截图。',
    ])
  })
  try {
    const w = bitmap.width,
      h = bitmap.height
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new InspectionError(['Cannot decode images in this browser.', '当前浏览器无法解码图片。'])
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0)
    const image = ctx.getImageData(0, 0, w, h)
    const qr = jsQR(image.data, w, h, { inversionAttempts: 'attemptBoth' })
    if (!qr) return { found: false, url: null }
    return { found: true, url: parseAddress(qr.data, true) }
  } finally {
    bitmap.close()
  }
}

export async function scanQr(bytes: Uint8Array, policy: Policy) {
  const { found, url } = await readQr(bytes)
  if (!found)
    throw new InspectionError([
      'No QR code found. Crop around a single, clear code.',
      '未找到二维码，请裁切出一个清晰的二维码。',
    ])
  if (!url)
    throw new InspectionError([
      'This code does not contain a supported web address. It was not opened.',
      '该二维码不含支持的网页地址，未执行或打开其中的内容。',
    ])
  const report = await scanUrl(url, policy, 'qr')
  report.checks.qr = 'ok'
  return report
}
