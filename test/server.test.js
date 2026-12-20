import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import {
  connect as netConnect,
  createServer as createNetServer,
} from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer, resolveConfig } from '../server.mjs'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))

async function startServer(options = {}) {
  const server = createServer(options)
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectListen)
      resolveListen()
    })
  })
  const { port } = server.address()
  return {
    server,
    port,
    close() {
      return new Promise((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()))
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections()
        }
      })
    },
  }
}

function request(
  port,
  path,
  { method = 'GET', host = '127.0.0.1', timeout = 5000 } = {},
) {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = httpRequest(
      {
        host,
        port,
        path,
        method,
        agent: false,
        headers: { Connection: 'close' },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          resolveRequest({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    req.setTimeout(timeout, () => {
      req.destroy(new Error(`Request timed out: ${method} ${path}`))
    })
    req.on('error', rejectRequest)
    req.end()
  })
}

async function captureConsoleError(fn) {
  const original = console.error
  const calls = []
  console.error = (...args) => {
    calls.push(args)
  }
  try {
    return await fn(calls)
  } finally {
    console.error = original
  }
}

function assertShortPlainText(response, path) {
  assert.equal(response.headers['content-type'], 'text/plain; charset=utf-8', path)
  assert.ok(response.body.length > 0, path)
  assert.ok(response.body.length <= 100, path)
  assert.doesNotMatch(
    response.body,
    /URIError|ERR_INVALID_ARG_VALUE|Internal server error/,
    path,
  )
  assert.ok(!response.body.includes(' at '), path)
  assert.ok(!response.body.includes('/workspace/'), path)
}

function openSse(port, path = '/__reload') {
  return new Promise((resolveOpen, rejectOpen) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        agent: false,
      },
      (res) => {
        let text = ''
        let opened = false
        const waiters = []
        const openTimer = setTimeout(() => {
          if (!opened) {
            req.destroy()
            rejectOpen(new Error('Timed out opening SSE stream'))
          }
        }, 5000)

        res.on('error', () => {})
        res.on('data', (chunk) => {
          text += chunk.toString('utf8')
          if (!opened && text.includes('retry: 1000')) {
            opened = true
            clearTimeout(openTimer)
            resolveOpen({
              status: res.statusCode,
              headers: res.headers,
              body: text,
              waitFor(marker, timeout = 5000) {
                if (text.includes(marker)) return Promise.resolve(text)
                return new Promise((resolveWait, rejectWait) => {
                  const waitTimer = setTimeout(() => {
                    rejectWait(
                      new Error(`Timed out waiting for SSE marker: ${marker}`),
                    )
                  }, timeout)
                  waiters.push({
                    marker,
                    resolveWait,
                    rejectWait,
                    waitTimer,
                  })
                })
              },
              close() {
                clearTimeout(openTimer)
                for (const waiter of waiters.splice(0)) {
                  clearTimeout(waiter.waitTimer)
                  waiter.rejectWait(new Error('SSE stream closed'))
                }
                req.destroy()
                res.destroy()
              },
            })
          }
          for (let i = waiters.length - 1; i >= 0; i -= 1) {
            const waiter = waiters[i]
            if (text.includes(waiter.marker)) {
              clearTimeout(waiter.waitTimer)
              waiters.splice(i, 1)
              waiter.resolveWait(text)
            }
          }
        })
      },
    )
    req.on('error', (error) => {
      if (error.code !== 'ECONNRESET') rejectOpen(error)
    })
    req.end()
  })
}

function getFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const probe = createNetServer()
    probe.once('error', rejectPort)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close((error) => (error ? rejectPort(error) : resolvePort(port)))
    })
  })
}

function connectErrorCode(host, port, timeout = 1000) {
  return new Promise((resolveConnect) => {
    const socket = netConnect({ host, port })
    const finish = (code) => {
      clearTimeout(timer)
      socket.destroy()
      resolveConnect(code)
    }
    const timer = setTimeout(() => finish('ETIMEDOUT'), timeout)
    socket.once('connect', () => finish('CONNECTED'))
    socket.once('error', (error) => finish(error.code ?? 'ERROR'))
  })
}

function spawnServer(env) {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString('utf8')
  })
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })

  const ready = new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => {
      rejectReady(
        new Error(
          `Server did not start in time. stdout: ${stdout} stderr: ${stderr}`,
        ),
      )
    }, 5000)
    const check = () => {
      const match = stdout.match(/React demo running at (http:\/\/\S+)/)
      if (match) {
        clearTimeout(timer)
        resolveReady(match[1])
      }
    }
    child.stdout.on('data', check)
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      rejectReady(
        new Error(
          `Server exited before listening (code=${code}, signal=${signal}). stderr: ${stderr}`,
        ),
      )
    })
  })

  return {
    ready,
    stop() {
      return new Promise((resolveStop) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolveStop()
          return
        }
        const timer = setTimeout(() => child.kill('SIGKILL'), 2000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolveStop()
        })
        child.kill('SIGTERM')
      })
    },
  }
}

test('serves allowed app assets with expected headers', async () => {
  const app = await startServer()
  try {
    const assets = [
      ['/', 'text/html; charset=utf-8'],
      ['/index.html', 'text/html; charset=utf-8'],
      ['/src/index.css', 'text/css; charset=utf-8'],
      ['/src/app.js', 'text/javascript; charset=utf-8'],
      ['/src/task-store.js', 'text/javascript; charset=utf-8'],
      ['/src/live-reload.js', 'text/javascript; charset=utf-8'],
      ['/vendor/react.production.min.js', 'text/javascript; charset=utf-8'],
      ['/vendor/react-dom.production.min.js', 'text/javascript; charset=utf-8'],
      ['/vendor/htm.umd.js', 'text/javascript; charset=utf-8'],
    ]

    for (const [path, contentType] of assets) {
      const res = await request(app.port, path)
      assert.equal(res.status, 200, path)
      assert.equal(res.headers['content-type'], contentType, path)
      assert.equal(res.headers['cache-control'], 'no-cache', path)
      assert.ok(Number(res.headers['content-length']) > 0, path)
      assert.equal(
        Number(res.headers['content-length']),
        Buffer.byteLength(res.body),
        path,
      )
      assert.ok(res.body.length > 0, path)
    }

    const rootRes = await request(app.port, '/')
    assert.match(rootRes.body, /<title>React Tasks<\/title>/)

    const queryRes = await request(app.port, '/src/app.js?v=1')
    assert.equal(queryRes.status, 200)
    assert.equal(queryRes.headers['content-type'], 'text/javascript; charset=utf-8')
    assert.equal(queryRes.headers['cache-control'], 'no-cache')
  } finally {
    await app.close()
  }
})

test('supports HEAD on allowed assets and rejects other methods', async () => {
  const app = await startServer()
  try {
    const getRes = await request(app.port, '/src/app.js')
    const headRes = await request(app.port, '/src/app.js', { method: 'HEAD' })
    assert.equal(headRes.status, 200)
    assert.equal(headRes.headers['content-type'], getRes.headers['content-type'])
    assert.equal(
      headRes.headers['content-length'],
      getRes.headers['content-length'],
    )
    assert.equal(headRes.headers['cache-control'], 'no-cache')
    assert.equal(headRes.body, '')

    const postRes = await request(app.port, '/', { method: 'POST' })
    assert.equal(postRes.status, 405)
    assert.equal(postRes.headers.allow, 'GET, HEAD')
    assert.equal(postRes.body, 'Method not allowed')
  } finally {
    await app.close()
  }
})

test('rejects dot paths and non-app files inside the repository root with 404', async () => {
  const app = await startServer()
  try {
    const rejectedPaths = [
      '/.git/config',
      '/.git/HEAD',
      '/.git/index',
      '/.gitignore',
      '/.env',
      '/.opencode/skills/project-overview/SKILL.md',
      '/server.mjs',
      '/package.json',
      '/package-lock.json',
      '/README.md',
      '/%2egit/config',
      '/%2Egit/HEAD',
      '/src/../server.mjs',
    ]

    for (const path of rejectedPaths) {
      const res = await request(app.port, path)
      assert.equal(res.status, 404, path)
      assert.equal(
        res.headers['content-type'],
        'text/plain; charset=utf-8',
        path,
      )
      assert.equal(res.body, 'Not found', path)
    }
  } finally {
    await app.close()
  }
})

test('preserves 403 Forbidden for encoded traversal outside the repository root', async () => {
  const app = await startServer()
  try {
    const traversalPaths = [
      '/%2e%2e%2f%2e%2e%2fetc%2fpasswd',
      '/..%2f..%2fetc%2fpasswd',
      '/src/../../outside',
    ]

    for (const path of traversalPaths) {
      const res = await request(app.port, path)
      assert.equal(res.status, 403, path)
      assert.equal(res.body, 'Forbidden', path)
    }
  } finally {
    await app.close()
  }
})

test('returns 404 for directories and missing files under allowed prefixes', async () => {
  const app = await startServer()
  try {
    for (const path of [
      '/src/',
      '/src/missing.js',
      '/vendor/',
      '/missing.html',
    ]) {
      const res = await request(app.port, path)
      assert.equal(res.status, 404, path)
      assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8', path)
      assert.equal(res.body, 'Not found', path)
    }
  } finally {
    await app.close()
  }
})

test('rejects malformed percent-encoding with 400 and no logged stack traces', async () => {
  const app = await startServer()
  try {
    await captureConsoleError(async (calls) => {
      for (const path of ['/%E0%A4%A', '/%', '/%ZZ']) {
        const res = await request(app.port, path)
        assert.equal(res.status, 400, path)
        assertShortPlainText(res, path)
      }
      assert.equal(calls.length, 0)
    })

    const healthy = await request(app.port, '/')
    assert.equal(healthy.status, 200)
  } finally {
    await app.close()
  }
})

test('rejects encoded null bytes with 400 before any filesystem error', async () => {
  const app = await startServer()
  try {
    await captureConsoleError(async (calls) => {
      for (const path of ['/index.html%00.txt', '/src/app.js%00', '/src/app%00.js']) {
        const res = await request(app.port, path)
        assert.equal(res.status, 400, path)
        assertShortPlainText(res, path)
      }
      assert.equal(calls.length, 0)
    })

    const healthy = await request(app.port, '/src/app.js')
    assert.equal(healthy.status, 200)
    assert.equal(
      healthy.headers['content-type'],
      'text/javascript; charset=utf-8',
    )
  } finally {
    await app.close()
  }
})

test('HEAD on malformed paths returns 400 with same headers and empty body', async () => {
  const app = await startServer()
  try {
    await captureConsoleError(async (calls) => {
      for (const path of ['/%E0%A4%A', '/index.html%00.txt']) {
        const getRes = await request(app.port, path)
        const headRes = await request(app.port, path, { method: 'HEAD' })
        assert.equal(getRes.status, 400, path)
        assert.equal(headRes.status, 400, path)
        assert.equal(
          headRes.headers['content-type'],
          getRes.headers['content-type'],
          path,
        )
        assert.equal(
          headRes.headers['content-length'],
          getRes.headers['content-length'],
          path,
        )
        assert.equal(headRes.body, '', path)
      }
      assert.equal(calls.length, 0)
    })
  } finally {
    await app.close()
  }
})

test('preserves 404, 403, and 405 client errors without logging stack traces', async () => {
  const app = await startServer()
  try {
    await captureConsoleError(async (calls) => {
      const missing = await request(app.port, '/src/missing-file.js')
      assert.equal(missing.status, 404)
      assert.equal(missing.headers['content-type'], 'text/plain; charset=utf-8')
      assert.equal(missing.body, 'Not found')

      for (const path of ['/server.mjs', '/%2egit/config', '/src/../server.mjs']) {
        const disallowed = await request(app.port, path)
        assert.equal(disallowed.status, 404, path)
        assert.equal(disallowed.body, 'Not found', path)
      }

      for (const path of ['/%2e%2e%2fpackage.json', '/src/../../outside']) {
        const traversal = await request(app.port, path)
        assert.equal(traversal.status, 403, path)
        assert.equal(traversal.body, 'Forbidden', path)
      }

      const post = await request(app.port, '/', { method: 'POST' })
      assert.equal(post.status, 405)
      assert.equal(post.headers.allow, 'GET, HEAD')
      assert.equal(post.body, 'Method not allowed')

      const reloadHead = await request(app.port, '/__reload', { method: 'HEAD' })
      assert.equal(reloadHead.status, 405)
      assert.equal(reloadHead.headers.allow, 'GET')

      // Malformed paths are rejected with 400 before allowlist/stat checks.
      const malformedDisallowed = await request(app.port, '/server.mjs%00')
      assert.equal(malformedDisallowed.status, 400)

      assert.equal(calls.length, 0)
    })

    const healthy = await request(app.port, '/src/app.js')
    assert.equal(healthy.status, 200)
  } finally {
    await app.close()
  }
})

test('unexpected internal errors still return 500 and log via console.error', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'react-tasks-server-'))
  const notADirectory = join(tempDir, 'not-a-directory')
  await writeFile(notADirectory, 'x')
  const app = await startServer({ rootDir: notADirectory })
  try {
    await captureConsoleError(async (calls) => {
      const res = await request(app.port, '/index.html')
      assert.equal(res.status, 500)
      assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8')
      assert.equal(res.body, 'Internal server error')
      assert.equal(calls.length, 1)
      assert.equal(calls[0][0].code, 'ENOTDIR')
    })
  } finally {
    await app.close()
    await rm(tempDir, { recursive: true, force: true })
  }
})

test('serves the /__reload SSE endpoint and rejects non-GET requests to it', async () => {
  const app = await startServer()
  try {
    const sse = await openSse(app.port)
    try {
      assert.equal(sse.status, 200)
      assert.equal(sse.headers['content-type'], 'text/event-stream')
      assert.equal(sse.headers['cache-control'], 'no-cache, no-transform')
      assert.equal(sse.headers.connection, 'keep-alive')
      assert.equal(sse.headers['x-accel-buffering'], 'no')
      assert.match(sse.body, /^retry: 1000\n\n/)
    } finally {
      sse.close()
    }

    const headRes = await request(app.port, '/__reload', { method: 'HEAD' })
    assert.equal(headRes.status, 405)
    assert.equal(headRes.headers.allow, 'GET')

    const postRes = await request(app.port, '/__reload', { method: 'POST' })
    assert.equal(postRes.status, 405)
  } finally {
    await app.close()
  }
})

test('watches files and broadcasts reload events over SSE', async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'react-tasks-watch-'))
  await mkdir(join(tempRoot, 'src'), { recursive: true })
  await writeFile(join(tempRoot, 'index.html'), '<!doctype html>')
  const app = await startServer({ rootDir: tempRoot, watchFiles: true })
  try {
    const sse = await openSse(app.port)
    try {
      const reloadPromise = sse.waitFor('event: reload')
      await writeFile(join(tempRoot, 'src', 'live.js'), 'export const live = true\n')
      const body = await reloadPromise
      assert.match(body, /event: reload\ndata: \d+\n\n/)
    } finally {
      sse.close()
    }
  } finally {
    await app.close()
    await rm(tempRoot, { recursive: true, force: true })
  }
})

test('resolveConfig defaults to loopback port 5175 and supports HOST/PORT overrides', () => {
  assert.deepEqual(resolveConfig({}), { port: 5175, host: '127.0.0.1' })
  assert.deepEqual(resolveConfig({ PORT: '8080', HOST: '0.0.0.0' }), {
    port: 8080,
    host: '0.0.0.0',
  })
})

test('binds to loopback by default and honors explicit HOST overrides', async () => {
  const nonLoopback = Object.values(networkInterfaces())
    .flat()
    .find((info) => info && info.family === 'IPv4' && !info.internal)

  const env = { ...process.env }
  delete env.HOST
  const defaultPort = await getFreePort()
  env.PORT = String(defaultPort)
  const defaultServer = spawnServer(env)
  try {
    const url = await defaultServer.ready
    assert.equal(url, `http://127.0.0.1:${defaultPort}`)
    const res = await request(defaultPort, '/')
    assert.equal(res.status, 200)
    if (nonLoopback) {
      assert.equal(
        await connectErrorCode(nonLoopback.address, defaultPort),
        'ECONNREFUSED',
      )
    }
  } finally {
    await defaultServer.stop()
  }

  const overridePort = await getFreePort()
  const overrideServer = spawnServer({
    ...process.env,
    PORT: String(overridePort),
    HOST: '0.0.0.0',
  })
  try {
    const url = await overrideServer.ready
    assert.equal(url, `http://0.0.0.0:${overridePort}`)
    const res = await request(overridePort, '/')
    assert.equal(res.status, 200)
    if (nonLoopback) {
      const interfaceRes = await request(overridePort, '/', {
        host: nonLoopback.address,
      })
      assert.equal(interfaceRes.status, 200)
    }
  } finally {
    await overrideServer.stop()
  }
})
