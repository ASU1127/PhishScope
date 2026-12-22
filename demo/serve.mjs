import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const home = path.dirname(fileURLToPath(import.meta.url))
const demoFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/room.js', ['room.js', 'text/javascript; charset=utf-8']],
  ['/room.css', ['room.css', 'text/css; charset=utf-8']],
  ['/logo.png', ['../extension/icon128.png', 'image/png']],
  ['/sans.woff2', ['../extension/sans.woff2', 'font/woff2']],
  ['/mono.woff2', ['../extension/mono.woff2', 'font/woff2']],
  ...['example.png', 'control.png', 'incident.eml', 'control.eml'].map((name) => [
    '/' + name,
    ['../extension/' + name, name.endsWith('.png') ? 'image/png' : 'message/rfc822'],
  ]),
])
export async function serve(port = 0) {
  const server = createServer(async (request, response) => {
    const host = '127.0.0.1:' + server.address().port
    if (request.headers.host !== host || !['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(403)
      response.end()
      return
    }
    const url = request.url.split('?')[0]
    const item = demoFiles.get(url)
    if (!item) {
      response.writeHead(404)
      response.end()
      return
    }
    const headers = {
      'Content-Type': item[1],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
    }
    if (url.endsWith('.eml')) headers['Content-Disposition'] = 'attachment; filename="' + url.slice(1) + '"'
    try {
      const data = await readFile(path.resolve(home, item[0]))
      response.writeHead(200, headers)
      response.end(request.method === 'HEAD' ? null : data)
    } catch {
      response.writeHead(500)
      response.end()
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  return {
    url: 'http://127.0.0.1:' + server.address().port + '/',
    server,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const session = await serve(4177).catch(async (error) => {
    if (error.code !== 'EADDRINUSE') throw error
    return serve(0)
  })
  console.log(
    '\nPhishScope  |  Offline practice room\n\nOpen  ' + session.url + '\n\nPress Ctrl+C to stop.\n',
  )
}
