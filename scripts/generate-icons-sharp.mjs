import sharp from 'sharp'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.join(__dirname, '..', 'public', 'icons')
const SIZES = [72, 96, 128, 144, 152, 192, 384, 512]

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })

// Build an SVG for each size and convert to PNG via sharp
async function generateIcon(size) {
  const padding = Math.round(size * 0.12)
  const radius  = Math.round(size * 0.20)
  const fontSize = Math.round(size * 0.54)
  const letterY  = Math.round(size * 0.56)

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#0066cc"/>
  <text
    x="${size / 2}"
    y="${letterY}"
    font-family="Arial, Helvetica, sans-serif"
    font-size="${fontSize}"
    font-weight="bold"
    fill="white"
    text-anchor="middle"
    dominant-baseline="auto"
  >W</text>
</svg>`

  const outFile = path.join(OUT_DIR, `icon-${size}x${size}.png`)
  await sharp(Buffer.from(svg)).png().toFile(outFile)
  console.log(`✓ ${outFile}`)
}

for (const size of SIZES) {
  await generateIcon(size)
}
console.log(`\nAll ${SIZES.length} icons generated in ${OUT_DIR}`)
