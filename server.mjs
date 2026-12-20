import { watch } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const DEFAULT_PORT = 5175
const DEFAULT_HOST = '127.0.0.1'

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

function hasDotSegment(pathname) {
  return pathname.split('/').some((segment) => segment.startsWith('.'))
}

function isAllowedStaticPath(pathname) {
  return (
    pathname === '/index.html' ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/vendor/')
  )
}

// Control characters (including null bytes) cannot be safely passed to fs APIs.
const INVALID_PATH_CHARACTERS = /[\0-\x1f\x7f]/

function sendText(response, status, message, headers = {}) {
  const body = Buffer.from(message, 'utf8')
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.byteLength,
    ...headers,
  })
  response.end(body)
}

export function resolveConfig(env = process.env) {
  return {
    port: Number(env.PORT) || DEFAULT_PORT,
    host: env.HOST || DEFAULT_HOST,
  }
}

export function createServer({ rootDir = root, watchFiles = false } = {}) {
  const baseRoot = rootDir.endsWith(sep) ? rootDir : rootDir + sep
  const reloadClients = new Set()
  const watchers = []
  let reloadTimer

  function broadcastReload() {
    for (const client of reloadClients) {
      try {
        client.write(`event: reload\ndata: ${Date.now()}\n\n`)
      } catch {
        reloadClients.delete(client)
      }
    }
  }

  function scheduleReload(filename) {
    if (!filename) return
    const name = filename.toString()
    if (name.startsWith('.') || name.includes('node_modules')) return
    if (!RELOAD_EXTENSIONS.has(extname(name).toLowerCase())) return

    clearTimeout(reloadTimer)
    reloadTimer = setTimeout(broadcastReload, 100)
  }

  if (watchFiles) {
    // Watch files that affect the browser bundle. The root watcher catches
    // index.html (including atomic saves); src is watched recursively.
    for (const [target, options] of [
      [rootDir, {}],
      [join(rootDir, 'src'), { recursive: true }],
    ]) {
      try {
        watchers.push(
          watch(target, options, (eventType, filename) => {
            scheduleReload(filename)
          }),
        )
      } catch (error) {
        console.warn(`Could not watch ${target} for live reload: ${error.message}`)
      }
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

  const server = createHttpServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendText(response, 405, 'Method not allowed', { Allow: 'GET, HEAD' })
      return
    }

    try {
      const requestTarget = request.url ?? '/'
      const rawTarget = requestTarget.split(/[?#]/, 1)[0]
      let url
      let decodedRawTarget
      let pathname
      try {
        url = new URL(requestTarget, 'http://localhost')
        decodedRawTarget = decodeURIComponent(rawTarget)
        pathname = decodeURIComponent(url.pathname)
      } catch {
        // Malformed URL or percent-encoding is a client error, not a server fault.
        sendText(response, 400, 'Bad request')
        return
      }

      if (
        INVALID_PATH_CHARACTERS.test(decodedRawTarget) ||
        INVALID_PATH_CHARACTERS.test(pathname)
      ) {
        sendText(response, 400, 'Bad request')
        return
      }

      // URL parsing collapses literal dot segments, so check the raw path too
      // to keep returning 403 for traversal like /src/../../outside.
      if (rawTarget.startsWith('/')) {
        const rawFilePath = normalize(join(rootDir, decodedRawTarget))
        if (!rawFilePath.startsWith(baseRoot)) {
          sendText(response, 403, 'Forbidden')
          return
        }
      }

      if (pathname.endsWith('/')) pathname += 'index.html'

      if (pathname === RELOAD_PATH) {
        if (request.method !== 'GET') {
          sendText(response, 405, 'Method not allowed', { Allow: 'GET' })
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

      const filePath = normalize(join(rootDir, pathname))
      if (!filePath.startsWith(baseRoot)) {
        sendText(response, 403, 'Forbidden')
        return
      }

      const normalizedPath = normalize(pathname)
      if (
        hasDotSegment(normalizedPath) ||
        !isAllowedStaticPath(normalizedPath)
      ) {
        sendText(response, 404, 'Not found')
        return
      }

      const info = await stat(filePath)
      if (!info.isFile()) {
        throw Object.assign(new Error('Not a file'), { code: 'ENOENT' })
      }

      const body = await readFile(filePath)
      response.writeHead(200, {
        'Content-Type':
          MIME_TYPES[extname(filePath).toLowerCase()] ??
          'application/octet-stream',
        'Content-Length': body.byteLength,
        'Cache-Control': 'no-cache',
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EISDIR') {
        sendText(response, 404, 'Not found')
        return
      }
      console.error(error)
      sendText(response, 500, 'Internal server error')
    }
  })

  server.on('close', () => {
    for (const watcher of watchers) {
      try {
        watcher.close()
      } catch {
        // Ignore watchers that are already closed.
      }
    }
    clearTimeout(reloadTimer)
    clearInterval(heartbeat)
    for (const client of reloadClients) {
      try {
        client.end()
      } catch {
        // Ignore clients whose connection is already gone.
      }
    }
    reloadClients.clear()
  })

  return server
}

const isEntryPoint =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntryPoint) {
  const { port, host } = resolveConfig(process.env)
  const server = createServer({ watchFiles: true })
  server.listen(port, host, () => {
    console.log(`React demo running at http://${host}:${port}`)
  })
}
