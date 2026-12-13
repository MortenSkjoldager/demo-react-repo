import { watch } from 'node:fs'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const port = Number(process.env.PORT) || 5175

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
}

const RELOAD_PATH = '/__reload'
const RELOAD_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.mjs',
  '.svg',
])
const reloadClients = new Set()

function broadcastReload() {
  for (const client of reloadClients) {
    try {
      client.write(`event: reload\ndata: ${Date.now()}\n\n`)
    } catch {
      reloadClients.delete(client)
    }
  }
}

let reloadTimer
function scheduleReload(filename) {
  if (!filename) return
  const name = filename.toString()
  if (name.startsWith('.') || name.includes('node_modules')) return
  if (!RELOAD_EXTENSIONS.has(extname(name).toLowerCase())) return

  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(broadcastReload, 100)
}

// Watch files that affect the browser bundle. The root watcher catches
// index.html (including atomic saves); src is watched recursively.
for (const [target, options] of [
  [root, {}],
  [join(root, 'src'), { recursive: true }],
]) {
  try {
    watch(target, options, (eventType, filename) => {
      scheduleReload(filename)
    })
  } catch (error) {
    console.warn(`Could not watch ${target} for live reload: ${error.message}`)
  }
}

// Keep idle SSE connections alive through proxies and notice dead clients.
const heartbeat = setInterval(() => {
  for (const client of reloadClients) {
    try {
      client.write(': ping\n\n')
    } catch {
      reloadClients.delete(client)
    }
  }
}, 15_000)
heartbeat.unref()

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' })
    response.end('Method not allowed')
    return
  }

  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    let pathname = decodeURIComponent(url.pathname)
    if (pathname.endsWith('/')) pathname += 'index.html'

    if (pathname === RELOAD_PATH) {
      if (request.method !== 'GET') {
        response.writeHead(405, { Allow: 'GET' })
        response.end('Method not allowed')
        return
      }

      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      response.write('retry: 1000\n\n')
      reloadClients.add(response)
      response.on('close', () => reloadClients.delete(response))
      return
    }

    const filePath = normalize(join(root, pathname))
    if (!filePath.startsWith(root.endsWith(sep) ? root : root + sep)) {
      response.writeHead(403)
      response.end('Forbidden')
      return
    }

    const info = await stat(filePath)
    if (!info.isFile()) throw Object.assign(new Error('Not a file'), { code: 'ENOENT' })

    const body = await readFile(filePath)
    response.writeHead(200, {
      'Content-Type':
        MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': body.byteLength,
      'Cache-Control': 'no-cache',
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('Not found')
      return
    }
    console.error(error)
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('Internal server error')
  }
})

server.listen(port, () => {
  console.log(`React demo running at http://localhost:${port}`)
})
