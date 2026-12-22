import { zipSync, unzipSync } from 'fflate'
import { readFile, writeFile, readdir, mkdir, lstat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'))
assert.equal(pkg.version, manifest.version)
assert.equal(manifest.manifest_version, 3)
assert(!manifest.host_permissions)
assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'contextMenus', 'scripting', 'storage'])
assert(!/unsafe-eval|unsafe-inline/.test(manifest.content_security_policy.extension_pages))
const allowed = [
  'manifest.json',
  'app.js',
  'background.js',
  'analyzer.js',
  'guard.js',
  'probe.js',
  'styles.css',
  'icon16.png',
  'icon32.png',
  'icon48.png',
  'icon128.png',
  'sans.woff2',
  'mono.woff2',
  'popup.html',
  'scope.html',
  'options.html',
  'example.png',
  'control.png',
  'control.eml',
  'incident.eml',
  'example.com.rdap.json',
  'third-party.txt',
  'training.idx',
].sort()
assert.deepEqual((await readdir('extension')).sort(), allowed)
const bundle = {},
  team = {}
for (const name of allowed) {
  const file = 'extension/' + name
  assert((await lstat(file)).isFile())
  const bytes = await readFile(file)
  if (name.endsWith('.html')) {
    const html = bytes.toString()
    assert(!/<script[^>]+src=["'](?:https?:|\/\/)|\son\w+\s*=/.test(html))
  }
  assert(bytes.length > 0)
  bundle[name] = bytes
  team['PhishScope/' + file] = bytes
}
const inputs = ['.gitignore', '.prettierrc.json', 'package.json', 'package-lock.json', 'tsconfig.json']
const directories = {
  src: /^[\w-]+\.ts$/,
  'src/engine': /^[\w-]+\.ts$/,
  'src/shared': /^[\w.-]+\.ts$/,
  'src/models': /^(?:evaluation\.json|ensemble\.json|rdap\.json|training\.idx)$/,
  'src/ui': /^[\w-]+\.tsx?$/,
  'src/ui/styles': /^[\w-]+\.css$/,
  scripts: /^(?:[\w-]+\.(?:mjs|py|ts)|requirements-training\.txt)$/,
  tests: /^[\w.-]+\.(?:mjs|ts)$/,
  public: /^(?:app\.html|mark\.svg|manifest\.json|example\.com\.rdap\.json)$/,
  demo: /^(?:Start\.cmd|serve\.mjs|index\.html|room\.css|room\.js)$/,
}
for (const [base, rule] of Object.entries(directories)) {
  const names = (await readdir(base)).filter((f) => rule.test(f)).sort()
  if (!names.length) throw new Error('Missing release input ' + base)
  inputs.push(...names.map((name) => base + '/' + name))
}
for (const file of inputs) {
  assert((await lstat(file)).isFile())
  const data = await readFile(file)
  if (!file.endsWith('.idx')) {
    const text = data.toString()
    assert(
      !/(?:[A-Za-z]:[\\/]+Users[\\/]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|npm_[a-zA-Z0-9]{30,})/.test(text),
      'Local token or path in ' + file,
    )
  }
  team['PhishScope/' + file] = data
}
const hashes = []
await mkdir('release', { recursive: true })
for (const [label, files] of [
  ['Chrome', bundle],
  ['Team', team],
]) {
  const name = 'PhishScope-' + label + '-' + pkg.version + '.zip'
  const zipped = zipSync(files, { level: 9, mtime: new Date(2026, 11, 17, 0, 0, 0) })
  const decoded = unzipSync(zipped)
  assert.deepEqual(Object.keys(decoded).sort(), Object.keys(files).sort())
  for (const [key, value] of Object.entries(decoded)) assert.equal(Buffer.compare(value, files[key]), 0)
  await writeFile('release/' + name, zipped)
  const sha = createHash('sha256').update(zipped).digest('hex')
  hashes.push(sha + '  ' + name)
  console.log(name, Object.keys(files).length, 'files', zipped.length, 'bytes', sha)
}
await writeFile('release/SHA256SUMS.txt', hashes.join('\n') + '\n')
