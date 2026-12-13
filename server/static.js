import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

const web = resolve(import.meta.dirname, '../web')
const mime = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.webmanifest': 'application/manifest+json',
}))

// Share a single asynchronous compression job across concurrent downloads.
// Large WASM files shouldn't stall the game loop or be recompressed per player.
const compress = promisify(gzip)
const compressed = new Map()
function zipped(file, tag) {
  if (compressed.get(file)?.tag !== tag) {
    const data = readFile(file).then(bytes => compress(bytes, { level: 5 }))
    compressed.set(file, { tag, data })
  }
  return compressed.get(file).data
}

export async function serve(req, res, health) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  }
  try {
    const url = decodeURIComponent(req.url.split('?')[0])
    if (url === '/health') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(health()))
    }
    if (!url.startsWith('/') || url.includes('\\') || url.includes('/.')) return res.writeHead(404).end()
    const file = resolve(web, url === '/' ? 'index.html' : '.' + url)
    const ext = extname(file)
    if (!file.startsWith(web + '/') || !mime.has(ext)) return res.writeHead(404).end()
    const info = await stat(file)
    if (!info.isFile()) return res.writeHead(404).end()
    const tag = 'W/"' + info.size + '-' + info.mtimeMs + '"'
    const asset = /\.(wasm|task|woff2?|ttf|png|webp|jpg|avif|mp3|ogg|wav)$/.test(file)
    res.setHeader('Cache-Control', asset ? 'public, max-age=86400' : 'no-cache')
    res.setHeader('Content-Type', mime.get(ext))
    res.setHeader('ETag', tag)
    res.setHeader('Vary', 'Accept-Encoding')
    if (req.headers['if-none-match'] === tag) return res.writeHead(304).end()
    if (info.size > 1024 && /\.(js|mjs|wasm|css|html|svg|json)$/.test(file)
        && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'])) {
      const body = await zipped(file, tag)
      return res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': body.length }).end(body)
    }
    res.setHeader('Content-Length', info.size)
    if (req.method === 'HEAD') return res.end()
    await pipeline(createReadStream(file), res)
  } catch {
    if (!res.headersSent && !res.destroyed) res.writeHead(404).end()
  }
}
