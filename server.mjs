/**
 * Zero-dependency static server for the production build.
 * Serves correct MIME types for 3D/AR assets (Scene Viewer and Quick Look care)
 * and falls back to index.html for client-side routes.
 *
 *   node server.mjs [port]
 */
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const PORT = Number(process.argv[2] || process.env.PORT || 4173)
const ROOT = join(process.cwd(), 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.usdz': 'model/vnd.usdz+zip',
  '.reality': 'model/vnd.reality',
  '.hdr': 'image/vnd.radiance',
  '.ktx2': 'image/ktx2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = normalize(join(ROOT, urlPath))

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403).end('Forbidden')
    return
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html')
  if (!existsSync(filePath)) {
    // SPA fallback (only for navigation requests)
    const accept = req.headers.accept || ''
    if (accept.includes('text/html')) {
      filePath = join(ROOT, 'index.html')
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
      return
    }
  }

  const ext = extname(filePath).toLowerCase()
  const isHashed = /-[A-Za-z0-9_]{8,}\./.test(filePath)
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(filePath).pipe(res)
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`AR Studio serving dist/ on http://0.0.0.0:${PORT}`)
})
