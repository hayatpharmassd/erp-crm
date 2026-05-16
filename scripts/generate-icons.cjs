#!/usr/bin/env node
// Generates PWA icon PNGs from an inline SVG using the Canvas API (node-canvas)
// Falls back to a pure-Node implementation using raw PNG encoding if canvas unavailable

const fs   = require('fs')
const path = require('path')

const SIZES   = [72, 96, 128, 144, 152, 192, 384, 512]
const OUT_DIR = path.join(__dirname, '..', 'public', 'icons')

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })

// ── Try canvas first ──────────────────────────────────────────────────────────
let generated = false
try {
  const { createCanvas } = require('canvas')
  for (const size of SIZES) {
    const canvas = createCanvas(size, size)
    const ctx    = canvas.getContext('2d')

    // Blue background
    ctx.fillStyle = '#0066cc'
    ctx.beginPath()
    ctx.roundRect(0, 0, size, size, size * 0.2)
    ctx.fill()

    // White "W" letter
    ctx.fillStyle = '#ffffff'
    ctx.font      = `bold ${Math.round(size * 0.52)}px Arial`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('W', size / 2, size * 0.52)

    const file = path.join(OUT_DIR, `icon-${size}x${size}.png`)
    fs.writeFileSync(file, canvas.toBuffer('image/png'))
    console.log(`✓ ${file}`)
  }
  generated = true
} catch (_) {
  console.log('canvas not available, using built-in PNG writer…')
}

// ── Pure-Node PNG fallback ────────────────────────────────────────────────────
if (!generated) {
  const zlib = require('zlib')

  function crc32(buf) {
    const table = crc32.table || (crc32.table = (() => {
      const t = new Uint32Array(256)
      for (let i = 0; i < 256; i++) {
        let c = i
        for (let j = 0; j < 8; j++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        t[i] = c
      }
      return t
    })())
    let c = 0xffffffff
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }

  function u32be(n) {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }

  function chunk(type, data) {
    const t = Buffer.from(type)
    const crcInput = Buffer.concat([t, data])
    return Buffer.concat([u32be(data.length), t, data, u32be(crc32(crcInput))])
  }

  function makePNG(size, r, g, b) {
    const sig = Buffer.from([137,80,78,71,13,10,26,10])

    const ihdr = chunk('IHDR', Buffer.concat([
      u32be(size), u32be(size),
      Buffer.from([8,2,0,0,0]) // bit-depth=8, color-type=2 (RGB), others 0
    ]))

    // Build raw pixel data: each row prefixed with filter-byte 0
    const row = Buffer.alloc(1 + size * 3)
    row[0] = 0
    for (let x = 0; x < size; x++) {
      row[1 + x*3]   = r
      row[1 + x*3+1] = g
      row[1 + x*3+2] = b
    }
    const rawRows = Buffer.concat(Array(size).fill(row))
    const compressed = zlib.deflateSync(rawRows)
    const idat = chunk('IDAT', compressed)
    const iend = chunk('IEND', Buffer.alloc(0))

    return Buffer.concat([sig, ihdr, idat, iend])
  }

  // Background: #0066cc = rgb(0, 102, 204)
  for (const size of SIZES) {
    const file = path.join(OUT_DIR, `icon-${size}x${size}.png`)
    fs.writeFileSync(file, makePNG(size, 0, 102, 204))
    console.log(`✓ ${file} (solid blue — install node-canvas for letter "W")`)
  }
}

console.log(`\nAll ${SIZES.length} icons written to ${OUT_DIR}`)
