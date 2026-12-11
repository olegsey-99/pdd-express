// Генерирует простые PNG-иконки PWA (синий фон, белый круг с галочкой-полосой) без зависимостей.
import fs from 'node:fs'
import zlib from 'node:zlib'
function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c } return ~crc >>> 0 }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]) }
function png(size) {
  const rows = []
  for (let y = 0; y < size; y++) {
    const row = [0]
    for (let x = 0; x < size; x++) {
      const nx = x / size - 0.5, ny = y / size - 0.5, r = Math.hypot(nx, ny)
      // галочка: две толстые линии
      const d1 = Math.abs((ny - 0.05) - (nx + 0.12)) / Math.SQRT2, on1 = nx > -0.2 && nx < -0.04 && d1 < 0.045
      const d2 = Math.abs((ny - 0.13) + (nx + 0.04) * 1.6) / Math.hypot(1, 1.6), on2 = nx > -0.06 && nx < 0.22 && d2 < 0.045
      const white = (r < 0.3 && r > 0.25) || on1 || on2
      row.push(...(white ? [255, 255, 255] : [47, 111, 237]))
    }
    rows.push(Buffer.from(row))
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
for (const s of [192, 512]) fs.writeFileSync(`public/icon-${s}.png`, png(s))
