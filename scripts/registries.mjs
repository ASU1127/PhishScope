// Pass a local copy of https://data.iana.org/rdap/dns.json. No dynamic endpoints at runtime.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const iana = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''))
const allow = new Set([
  'rdap.verisign.com',
  'rdap.publicinterestregistry.org',
  'pubapi.registry.google',
  'rdap.centralnic.com',
  'rdap.nominet.uk',
  'rdap.identitydigital.services',
  'rdap.zdnsgtld.com',
  'rdap.afilias.net',
  'rdap.nic.us',
  'rdap.nic.co',
  'rdap.nic.me',
  'rdap.nic.cc',
  'rdap.nic.tv',
  'rdap.nic.online',
  'rdap.nic.shop',
  'rdap.nic.site',
])
const table = {}
for (const [domains, urls] of iana.services) {
  const chosen = urls
    .map((value) => new URL(value))
    .find(
      (url) =>
        url.protocol === 'https:' &&
        allow.has(url.host) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        /^\/[a-z0-9./_-]*\/?$/i.test(url.pathname),
    )
  if (!chosen) continue
  for (const zone of domains) {
    if (!/^[a-z0-9-]{2,63}$/.test(zone)) continue
    table[zone] = chosen.href.replace(/\/?$/, '/')
  }
}
if (!table.com || !table.org || !table.net) throw new Error('Invalid bootstrap file')
const output = { published: iana.publication, table: Object.fromEntries(Object.entries(table).sort()) }
mkdirSync('src/models', { recursive: true })
writeFileSync('src/models/rdap.json', JSON.stringify(output, null, 2) + '\n')
console.log(
  Object.keys(table).length,
  'zones,',
  new Set(Object.values(table).map((s) => new URL(s).origin)).size,
  'origins',
)
