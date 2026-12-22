import { build } from 'esbuild'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { createHash } from 'node:crypto'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const folder = 'extension'
await fs.mkdir(folder, { recursive: true })
const read = (file) => fs.readFile(file, 'utf8')
const json = async (file) => JSON.parse(await read(file))
const out = (file) => path.join(folder, file)
const write = (file, data) => fs.writeFile(out(file), data)
const copy = (from, to) => fs.copyFile(from, out(to))
const flags = {
  bundle: true,
  platform: 'browser',
  target: 'chrome120',
  logLevel: 'warning',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
  charset: 'utf8',
  treeShaking: true,
  metafile: true,
}
const manifest = await json('public/manifest.json')
const registries = await json('src/models/rdap.json')
const allowed = [...new Set(Object.values(registries.table).map((addr) => new URL(addr).origin))].sort()
if (!allowed.length || allowed.some((x) => !/^https:\/\/[a-z0-9.-]+$/.test(x)))
  throw new Error('Registry whitelist')
manifest.content_security_policy.extension_pages = manifest.content_security_policy.extension_pages.replace(
  /connect-src [^;]+;/,
  "connect-src 'self' " + allowed.join(' ') + ';',
)
await write('manifest.json', JSON.stringify(manifest, null, 2) + '\n')
const built = await Promise.all([
  build({ ...flags, entryPoints: ['src/ui/main.tsx'], format: 'esm', outfile: out('app.js') }),
  build({ ...flags, entryPoints: ['src/background.ts'], format: 'esm', outfile: out('background.js') }),
  build({
    ...flags,
    entryPoints: ['src/probe.ts'],
    format: 'iife',
    globalName: 'PhishScopeProbe',
    footer: { js: 'PhishScopeProbe.capture();' },
    outfile: out('probe.js'),
  }),
  build({ ...flags, entryPoints: ['src/guard.ts'], format: 'iife', outfile: out('guard.js') }),
  build({ ...flags, entryPoints: ['src/worker.ts'], format: 'iife', outfile: out('analyzer.js') }),
])
for (const file of ['popup.html', 'scope.html', 'options.html']) await copy('public/app.html', file)
for (const size of [16, 32, 48, 128])
  await sharp('public/mark.svg', { density: 256 })
    .resize(size, size)
    .png()
    .toFile(out('icon' + size + '.png'))
await copy('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', 'sans.woff2')
await copy('node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', 'mono.woff2')
await copy('src/models/training.idx', 'training.idx')
await copy('public/example.com.rdap.json', 'example.com.rdap.json')
const evaluation = await json('src/models/evaluation.json')
if ((await fs.stat(out('training.idx'))).size !== evaluation.known * 32)
  throw new Error('Wrong fingerprint count')
const styles = await Promise.all(
  (await fs.readdir('src/ui/styles'))
    .filter((x) => x.endsWith('.css'))
    .sort()
    .map((x) => read('src/ui/styles/' + x)),
)
const {
  outputFiles: [css],
} = await build({
  stdin: { contents: styles.join('\n'), loader: 'css' },
  minify: true,
  target: 'chrome120',
  write: false,
})
await write('styles.css', css.contents)

const sample = await build({
  entryPoints: ['src/shared/samples.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const examples = await import(
  'data:text/javascript;base64,' + Buffer.from(sample.outputFiles[0].contents).toString('base64')
)
const qr = (dest) =>
  QRCode.toBuffer(dest, {
    type: 'png',
    width: 512,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#111932ff', light: '#ffffffff' },
  })
const code = await qr(examples.incidentQr)
await write('example.png', code)
await write('control.png', await qr(examples.goodUrl))
await write('incident.eml', examples.inlineMail(code.toString('base64')))
await write('control.eml', examples.goodMail)
const components = new Set([
  'node_modules/@fontsource-variable/dm-sans',
  'node_modules/@fontsource/ibm-plex-mono',
])
for (const result of built) {
  for (const key of Object.keys(result.metafile.inputs)) {
    const prefix = key.match(/^((?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+)/)?.[0]
    if (prefix) components.add(prefix.slice(0, -1))
  }
}
let notices =
  'PhishScope ' +
  manifest.version +
  '\n\nDATA & DERIVED ARTIFACTS\n\nPhiUSIIL Phishing URL (Website), Prasad, A. & Chandra, S. (2024). UCI Machine Learning Repository, dataset 967.\nhttps://archive.ics.uci.edu/dataset/967/phiusil-phishing-url-dataset\nResearch article https://doi.org/10.1016/j.cose.2023.103545\nLicense CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/\nChanges: URL canonicalization, deduplication, site-based splits, feature extraction, local gradient-boosted model, aggregate metrics and SHA-256 fingerprints from the training split. The raw dataset is not bundled. This work is independent of the source authors.\n\nRDAP service registry for domain names, IANA. Snapshot ' +
  registries.published +
  '. Filtered to selected HTTPS providers. https://data.iana.org/rdap/dns.json\n\nSOFTWARE AND FONT NOTICES\n'
notices +=
  '\nThe offline example.com.rdap.json sample preserves only the domain and registration event from https://rdap.verisign.com/com/v1/domain/example.com\n'
for (const component of [...components].sort()) {
  const pkg = await json(component + '/package.json')
  const license = (await fs.readdir(component)).find((x) => /^licen[sc]e(\.|-|$)/i.test(x))
  if (!license) throw new Error('Missing license for ' + pkg.name)
  notices += '\n\n' + pkg.name + ' ' + pkg.version + '\n\n' + (await read(component + '/' + license))
}
await write('third-party.txt', notices)
const artifacts = (await fs.readdir(folder)).sort()
console.log(
  'Built PhishScope ' +
    manifest.version +
    ' · ' +
    artifacts.length +
    ' files · ' +
    components.size +
    ' software notices · ' +
    allowed.length +
    ' registry origins',
)
