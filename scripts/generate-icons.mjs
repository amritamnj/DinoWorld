// Generates public/icon-192.png and public/icon-512.png: a green three-toed
// dinosaur footprint on a near-black background.
//
// This implementation is dependency-free (Node built-ins only), so it works on
// Windows without the `canvas` native module. If you prefer, the `canvas`
// package can draw the same shape — but it is optional and not required here.
//
// Run: node scripts/generate-icons.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePNG(size, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type: RGBA
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0 // filter type 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride)
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function drawIcon(size) {
  const rgba = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = 0x0a
    rgba[i * 4 + 1] = 0x0a
    rgba[i * 4 + 2] = 0x0a
    rgba[i * 4 + 3] = 255
  }
  const s = size / 192
  const [gr, gg, gb] = [0x4a, 0xde, 0x80]

  const fillEllipse = (cx, cy, rx, ry, rot) => {
    const cos = Math.cos(-rot)
    const sin = Math.sin(-rot)
    const maxR = Math.max(rx, ry)
    const x0 = Math.max(0, Math.floor(cx - maxR))
    const x1 = Math.min(size - 1, Math.ceil(cx + maxR))
    const y0 = Math.max(0, Math.floor(cy - maxR))
    const y1 = Math.min(size - 1, Math.ceil(cy + maxR))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const dy = y - cy
        const rxp = dx * cos - dy * sin
        const ryp = dx * sin + dy * cos
        if ((rxp * rxp) / (rx * rx) + (ryp * ryp) / (ry * ry) <= 1) {
          const i = (y * size + x) * 4
          rgba[i] = gr
          rgba[i + 1] = gg
          rgba[i + 2] = gb
          rgba[i + 3] = 255
        }
      }
    }
  }

  // Heel
  fillEllipse(size / 2, size * 0.65, 28 * s, 22 * s, 0)
  // Three toes
  for (const [dx, dy, rot] of [
    [-25 * s, -35 * s, -0.4],
    [0, -45 * s, 0],
    [25 * s, -35 * s, 0.4],
  ]) {
    fillEllipse(size / 2 + dx, size * 0.65 + dy, 10 * s, 22 * s, rot)
  }

  return encodePNG(size, rgba)
}

writeFileSync('public/icon-192.png', drawIcon(192))
writeFileSync('public/icon-512.png', drawIcon(512))
console.log('Icons generated.')
