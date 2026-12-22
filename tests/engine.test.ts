import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { addRegistration, importRegistration, parseRegistration, registryFor } from '../src/engine/age'
import { batch, batchCsv } from '../src/engine/batch'
import {
  describeHost,
  isWithin,
  matchedRule,
  parseAddress,
  parseWatchRule,
  related,
} from '../src/engine/domain'
import { identitySignal, messageSignals, oneEdit, shownHost } from '../src/engine/identity'
import { fileClass, scanMail } from '../src/engine/mail'
import { mailBody } from '../src/engine/mailBody'
import { explain, hostFeatures, lookup, predict, sha256 } from '../src/engine/model'
import { emptyObservation } from '../src/engine/observe'
import { organizationClaims, organizationInHost, profileFrom } from '../src/engine/organization'
import { scanPage } from '../src/engine/page'
import { dimensions } from '../src/engine/qr'
import { bounded, correlate, entry, samePage } from '../src/engine/records'
import { scanUrl } from '../src/engine/url'
import evaluation from '../src/models/evaluation.json'
import { originFor, protects } from '../src/shared/messages'
import { batchExample, exampleUrl, goodMail, goodUrl, mailExample } from '../src/shared/samples'
import {
  aggregate,
  bandFor,
  DEFAULT_PREFERENCES,
  result,
  type Policy,
  type Report,
} from '../src/shared/schema'

const prefs: Policy = { ...DEFAULT_PREFERENCES }
const url = (s: string) => scanUrl(s, prefs)
const mail = (s: string) => scanMail(s, prefs)
const codes = (r: Report) => r.findings.map((x) => x.id)

const rule = parseWatchRule('target.example', true)!
const watch = { ...prefs, watchlist: [rule] }
test('Address parsing accepts schemeless domains, IDNs, explicit ports and loopback', () => {
  assert.equal(parseAddress('Example.com', true)?.href, 'https://example.com/')
  assert.equal(parseAddress(' localhost:8080 ', true)?.port, '8080')
  assert.equal(parseAddress('https://EXAMPLE.com./')?.hostname, 'example.com')
  assert.equal(parseAddress('https://中文.example/')?.hostname.startsWith('xn--'), true)
  assert.equal(describeHost('[2001:db8::1]').ip, true)
})
test('Malformed, non-web, ambiguous and oversized addresses fail closed', async () => {
  for (const s of [
    '',
    '/test',
    '//example.com',
    'file:///etc/test',
    'javascript:void(0)',
    'ftp://host',
    'vbscript:test',
    'data:,x',
    'x@y.test',
    'https://x y.test',
    'https:///x.test',
    'https:\\\\x.test',
    'https://-x.test',
    'https://a..test',
    'https://x.test:90000',
    'x'.repeat(8193),
  ]) {
    await assert.rejects(() => url(s), s.slice(0, 40))
  }
})
test('Public and private suffix boundaries remain distinct', () => {
  assert.equal(describeHost('login.account.example.co.uk').site, 'example.co.uk')
  assert.equal(describeHost('test.tenant.github.io').site, 'tenant.github.io')
  assert.equal(related('tenant.github.io', 'other.github.io'), false)
  assert.equal(related('login.campus.example', 'mail.campus.example'), true)
  assert.equal(isWithin('prefix-campus.example', 'campus.example'), false)
})
test('Host rules reject public suffixes, paths, ports, wildcards and credentials', () => {
  for (const invalid of [
    'com',
    'co.uk',
    'github.io',
    '*',
    'https://test.example',
    'a@b.com',
    'example.com:443',
    '*.test.example',
    'host.example/',
    'host?x',
    'bad domain',
  ])
    assert.equal(parseWatchRule(invalid, true), null, invalid)
  assert.deepEqual(parseWatchRule('Target.EXAMPLE.', true), rule)
  assert.equal(matchedRule('aa.target.example', [rule]), rule)
  assert.equal(matchedRule('not-target.example', [rule]), undefined)
  assert.equal(matchedRule('a.target.example', [{ ...rule, children: false }]), undefined)
})
test('URL score bands have explicit boundaries and are capped', async () => {
  assert.deepEqual([0, 29, 30, 64, 65, 100].map(bandFor), ['low', 'low', 'review', 'review', 'high', 'high'])
  const r = await scanUrl('http://claimed.example@target.example:8800/verify', watch)
  assert.equal(r.score, 100)
  assert.equal(r.band, 'high')
  const next = result({ ...r, findings: [...r.findings, ...r.findings] })
  assert.equal(next.findings.length, r.findings.length)
})
test('Identity detects substitutions, transpositions, exact brand prefixes and trusted roots', () => {
  assert(oneEdit('microsfot', 'microsoft'))
  assert(oneEdit('pypal', 'paypal'))
  assert(!oneEdit('sunday', 'paypal'))
  assert.equal(identitySignal('login.microsoftonline.com'), null)
  assert.equal(identitySignal('secure.paypal.com'), null)
  assert.equal(identitySignal('paypal.com.notice.example')?.kind, 'prefix')
  assert.equal(identitySignal('paypa1.example')?.kind, 'glyph')
  assert.equal(identitySignal('microsfot.example')?.kind, 'typo')
})
test('IDN alone is not a homograph finding', async () => {
  assert(!codes(await url('https://中文.example/')).includes('url.mixed'))
  assert(codes(await url('https://раypal.example/verify')).includes('url.mixed'))
})
test('An HTTPS address can be deceptive', async () => {
  const r = await url(exampleUrl)
  assert.equal(r.band, 'high')
  assert.deepEqual(r.address?.destinations, ['id-check.example'])
  assert.ok(codes(r).includes('url.brand'))
  assert.equal((await url(goodUrl)).score, 0)
  assert.equal((await url('https://accounts.google.com/signin')).band, 'low')
})
test('Nested parameters are decoded locally, with no navigation', async () => {
  const r = await scanUrl(
    'https://good.example/?next=https%253A%252F%252Fstart.example%252F%253Furl%253Dhttp%25253A%25252F%25252Ftarget.example',
    watch,
  )
  assert.deepEqual(r.address?.destinations, ['start.example', 'target.example'])
  assert.ok(codes(r).includes('policy.watch'))
  assert.ok(codes(r).includes('url.downgrade'))
})
test('Normalized address evidence never retains credentials, path or parameter values', async () => {
  const report = await url(
    'https://XSTRING:SECRETPHRASE@192.0.2.50:8443/PRIVATEPATH?session=RAWVALUE#FRAGMENT5',
  )
  assert(!/XSTRING|SECRETPHRASE|PRIVATEPATH|RAWVALUE|FRAGMENT5/.test(JSON.stringify(report)))
  assert.equal(report.host, '192.0.2.50')
  assert.equal(report.address?.parameters, 1)
  assert.equal(report.address?.ip, true)
})
test('Classifier uses 19 host-only columns and never triggers a warning alone', async () => {
  assert.equal(hostFeatures('one.example.com').length, 19)
  for (const prefix of ['www', 'docs', 'account', 'login', 'support.mail']) {
    assert.deepEqual(hostFeatures(prefix + '.example.com'), hostFeatures('example.com'))
  }
  assert.throws(() => predict([]))
  const a = explain('unusual-account-0099111222.com')
  assert(a.output >= 0 && a.output <= 1)
  assert.equal(a.limit, evaluation.threshold)
  assert(a.influences.length <= 4)
  assert.equal((await scanUrl('https://example.com/', { ...prefs, model: false })).model, undefined)
  assert.equal((await url('https://one.example/')).model, undefined)
  assert.equal(
    (await url('https://example.com/path?a=b')).model?.output,
    (await url('http://example.com/')).model?.output,
  )
})
test('Historical fingerprints are sorted fixed-width SHA-256 values', async () => {
  const index = readFileSync('src/models/training.idx')
  assert.equal(index.length, evaluation.known * 32)
  for (let offset = 32; offset < index.length; offset += 32)
    assert(Buffer.compare(index.subarray(offset - 32, offset), index.subarray(offset, offset + 32)) < 0)
  for (const i of [0, 1, 42, evaluation.known - 1]) assert(lookup(index, index.subarray(i * 32, i * 32 + 32)))
  assert(!lookup(index, new Uint8Array(32)))
  const bytes = new TextEncoder().encode('test')
  assert.equal(
    Buffer.from(await sha256(bytes)).toString('hex'),
    createHash('sha256').update(bytes).digest('hex'),
  )
})
test('Evaluation partitions and every validation threshold are internally consistent', () => {
  const { train, dev, test, input, duplicates, invalid, conflicts, holdout, root, path, validation } =
    evaluation
  assert.equal(train + dev + test + duplicates + invalid + conflicts * 2, input)
  assert.equal(
    Object.values(holdout).reduce((s, v) => s + v, 0),
    test,
  )
  for (const key of ['tp', 'fp', 'tn', 'fn'] as const) assert.equal(root[key] + path[key], holdout[key])
  let prior = dev
  for (const r of validation) {
    assert.equal(r.tp + r.tn + r.fp + r.fn, dev)
    assert(prior >= r.tp)
    prior = r.tp
  }
})
test('Page analysis distinguishes GET, insecure actions and inaccessible frames', async () => {
  const snapshot = emptyObservation()
  snapshot.forms = 1
  snapshot.passwords = 1
  snapshot.frameGaps = snapshot.frames = 1
  snapshot.actions = [
    { kind: 'password', method: 'GET', host: 'receive.example', scheme: 'http', relation: 'external' },
  ]
  const r = await scanPage(new URL(goodUrl), snapshot, prefs)
  assert.equal(r.band, 'high')
  assert.equal(r.checks.content, 'partial')
  assert(
    codes(r).includes('page.query') &&
      codes(r).includes('page.insecure') &&
      codes(r).includes('page.external'),
  )
})
test('A same-origin sign-in form is not sufficient evidence', async () => {
  const p = emptyObservation()
  p.forms = 1
  p.passwords = 1
  p.actions = [
    { kind: 'password', method: 'POST', host: 'id.luma.example', scheme: 'https', relation: 'same' },
  ]
  assert.equal((await scanPage(new URL(goodUrl), p, prefs)).score, 0)
  assert.equal((await scanPage(new URL('http://id.luma.example/'), p, prefs)).band, 'high')
})
test('Watched outbound link is different from watched page itself', async () => {
  const p = emptyObservation()
  p.destinations = ['target.example']
  const r = await scanPage(new URL(goodUrl), p, watch)
  assert.equal(r.band, 'review')
  assert.equal((await scanPage(new URL('https://target.example/'), emptyObservation(), watch)).band, 'high')
})
test('Quoted sender and folded authentication fields are inspected', async () => {
  const r = await mail(mailExample)
  assert.equal(r.band, 'high')
  assert.equal(r.mail?.sender, 'student-bulletin.example')
  assert.deepEqual(r.mail?.auth, { spf: ['softfail'], dkim: ['fail'], dmarc: ['fail'] })
  assert(codes(r).includes('mail.mask'))
  assert(codes(r).includes('mail.reply'))
  assert.equal(r.mail?.trace, 1)
  assert(!JSON.stringify(r).includes('learner@'))
})
test('Legitimate aligned mail is a negative control', async () => {
  const r = await mail(goodMail)
  assert.equal(r.score, 0)
  assert.equal(r.checks.auth, 'ok')
  assert.deepEqual(
    r.mail?.links.map((x) => x.host),
    ['library.luma.example'],
  )
  assert.equal(r.mail?.bounce, 'news.luma.example')
})
test('A forged pass cannot erase a malicious link or override a failure', async () => {
  const r = await mail(
    mailExample.replace(
      'Subject:',
      'Authentication-Results: other.example; dmarc=pass; spf=pass; dkim=pass\r\nSubject:',
    ),
  )
  assert(r.mail?.flags.includes('conflict'))
  assert.equal(r.checks.auth, 'partial')
  assert(codes(r).includes('mail.dmarc') && codes(r).includes('mail.mask'))
})
test('Plain text has missing headers, Chinese cues and no raw body retention', async () => {
  const r = await mail(
    '紧急通知，请立即验证。回复你的短信验证码。 HIDDENMARKER https://id.luma.example/SESSION',
  )
  assert.equal(r.checks.auth, 'missing')
  assert.equal(r.band, 'high')
  assert(!JSON.stringify(r).includes('HIDDENMARKER'))
  assert(!JSON.stringify(r).includes('/SESSION'))
  assert(!messageSignals('请勿发送您的验证码。').secret)
  assert(!messageSignals('Never share your verification code.').secret)
})
test('HTML is tokenized, never rendered, and labels resolve separately from destinations', async () => {
  const body = mailBody(
    '',
    '<head><base href="https://target.example/path/"></head><a href="/go"><b>https://id.luma.example</b></a><script>https://script.example/</script><img src="https://pixel.example/image">',
  )
  assert.equal(body.links.length, 1)
  assert.equal(body.links[0].url.hostname, 'target.example')
  assert.equal(body.links[0].shown, 'id.luma.example')
  assert(body.flags.has('label') && body.flags.has('remote'))
  assert.equal(shownHost('Read more'), '')
  assert.equal(shownHost('WWW.LUMA.EXAMPLE'), 'www.luma.example')
  const html = await mail('<form><input type="password"></form><a href="javascript:void(0)">test</a>')
  assert.equal(html.band, 'high')
})
test('Repeated destinations do not multiply the same risk', async () => {
  const r = await mail(Array.from({ length: 50 }, () => exampleUrl).join(' '))
  assert.equal(r.mail?.links.length, 1)
  assert.equal(r.score, (await url(exampleUrl)).score)
})
test('Mail with RFC 2047 display name and quoted-printable payload', async () => {
  const src = [
    'From: =?UTF-8?B?THVtYSBDYW1wdXM=?= <private@not-campus.example>',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Please send your verification code.=20',
    'https://id.luma.example',
  ].join('\r\n')
  const r = await mail(src)
  assert(codes(r).includes('mail.brand'))
  assert(codes(r).includes('mail.secret'))
  assert.equal(r.mail?.links.length, 1)
  assert(!JSON.stringify(r).includes('private@'))
})
test('Attachment analysis records hashes and metadata, never the filename or content', async () => {
  const eml = [
    'From: Lab <lab@luma.example>',
    'Content-Type: multipart/mixed; boundary="demo"',
    '',
    '--demo',
    'Content-Type: text/plain',
    '',
    'Test case',
    '--demo',
    'Content-Type: application/octet-stream',
    'Content-Disposition: attachment; filename="PrivateBill.pdf.exe"',
    'Content-Transfer-Encoding: base64',
    '',
    'SGVsbG8=',
    '--demo--',
    '',
  ].join('\r\n')
  const r = await mail(eml)
  const file = r.mail!.files[0]
  assert.equal(file.kind, 'disguised')
  assert.equal(file.sha256, createHash('sha256').update('Hello').digest('hex'))
  assert(!/PrivateBill|Hello|SGVsbG8=/.test(JSON.stringify(r)))
  assert.equal(r.band, 'high')
  assert.equal(fileClass('sheet.xlsm', 'application/octet-stream').kind, 'macro')
  assert.equal(fileClass('inbox.eml', 'message/rfc822').kind, 'nested')
  assert.equal(fileClass('hello\u202ex.pdf', 'application/pdf').kind, 'disguised')
})
test('MIME and input limits fail safely', async () => {
  await assert.rejects(() => mail(''))
  await assert.rejects(() => mail('\u0000x'))
  await assert.rejects(() => scanMail(new Uint8Array(8388609), prefs))
  await assert.rejects(() => mail('Subject: ' + 'X'.repeat(170000) + '\r\n\r\ntest'))
  const r = await mail(
    Array.from({ length: 100 }, (_, i) => 'https://target' + i + '.example/path').join(' '),
  )
  assert.equal(r.mail?.links.length, 60)
  assert.equal(r.checks.links, 'partial')
})
test('Batch preserves row numbers, normalizes duplicates, and omits input text on export', async () => {
  const rows = await batch(batchExample, prefs)
  assert.equal(rows.length, 9)
  assert.equal(rows.find((r) => r.line === 7)?.duplicate, 1)
  assert(rows[5].invalid)
  const data = batchCsv(rows)
  assert(!data.includes('not a URL') && !data.includes('https://'))
  assert(data.includes('"invalid"'))
  await assert.rejects(() => batch('https://sample.example\n'.repeat(151), prefs))
})
test('RDAP enforces domain boundaries and standard registration events', async () => {
  const config = registryFor('shop.example.com')
  assert.equal(config?.domain, 'example.com')
  assert.equal(config?.url, 'https://rdap.verisign.com/com/v1/domain/example.com')
  for (const name of ['127.0.0.1', 'localhost', 'site.example', 'tenant.github.io'])
    assert.equal(registryFor(name), null)
  const data = {
    objectClassName: 'domain',
    ldhName: 'EXAMPLE.COM',
    events: [{ eventAction: 'registration', eventDate: '2025-12-30T00:00:00Z' }],
  }
  assert.equal(parseRegistration(data, 'not-example.com'), null)
  const registration = parseRegistration(data, 'example.com', Date.UTC(2026, 0, 1))!
  assert.equal(registration.age, 2)
  assert.equal(parseRegistration(data, 'example.com', Date.UTC(2025, 10, 1)), null)
  const r = await url('https://shop.example.com/')
  const amended = addRegistration(r, registration)
  assert.equal(amended.score, r.score + 24)
  assert.equal(addRegistration(amended, registration).score, amended.score)
})
test('Correlation ignores displayed-only domains and separates simulations', async () => {
  const a = entry(await mail(mailExample))
  const b = entry(await url('https://id.luma.example/'))
  const c = entry(await url('https://other.verify-portal.example'))
  assert.equal(correlate([a, b]).length, 0)
  assert.equal(correlate([a, c])[0].channels, 2)
  a.report.demo = true
  assert.equal(correlate([a, c]).length, 0)
  const list = Array.from({ length: 70 }, () => entry(b.report))
  list.at(-1)!.pinned = true
  const kept = bounded(list)
  assert.equal(kept.length, 48)
  assert(kept.includes(list.at(-1)!))
})
test('Dynamic site permissions are limited to a hostname and protocol', () => {
  assert.equal(originFor('https://aa.example:3344/test'), 'https://aa.example/*')
  assert.equal(originFor('chrome://settings'), '')
  const p = { ...DEFAULT_PREFERENCES, guard: 'sites' as const, origins: ['https://aa.example/*'] }
  assert(protects(p, 'https://aa.example/path'))
  assert(!protects(p, 'http://aa.example/'))
  assert(!protects(p, 'https://aa.example.other.example/path'))
})
test('Image headers are checked before pixel decoding', () => {
  assert.equal(dimensions(new TextEncoder().encode('<svg viewBox="0 0 100 100"></svg>')), null)
  assert.equal(dimensions(new Uint8Array(8)), null)
  assert.equal(dimensions(new Uint8Array(8388609)), null)
  const png = new Uint8Array(24)
  png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 0, 0, 0, 2, 0])
  assert.deepEqual(dimensions(png), [512, 512])
})

test('Risk score drill-down uses the same cap and bands as the report', async () => {
  const r = await url(exampleUrl)
  const trial = aggregate(r.findings)
  assert.equal(trial.score, r.score)
  assert.equal(trial.band, r.band)
  assert.equal(aggregate(r.findings.filter((x) => x.id !== 'url.brand')).band, 'review')
  assert.equal(aggregate([]).score, 0)
  assert.equal(r.score, 87)
})
test('Imported RDAP data is bounded, domain-specific and explicitly local', async () => {
  const data = readFileSync('public/example.com.rdap.json', 'utf8')
  const record = importRegistration(data, 'sub.example.com')
  assert.equal(record.source, 'file')
  assert.equal(record.date, '1995-08-14')
  assert.throws(() => importRegistration(data, 'example.org'))
  assert.throws(() => importRegistration(data.replace('1995-08-14', '1995-02-30'), 'example.com'))
  assert.throws(() => importRegistration(data.replace('1995-08-14', '2999-01-01'), 'example.com'))
  assert.throws(() => importRegistration('{', 'example.com'))
  assert.throws(() => importRegistration(' '.repeat(810000) + data, 'example.com'))
  const r = await url('https://example.com/')
  assert.equal(addRegistration(r, record).score, r.score)
})
test('Organization configuration requires literal names with valid domains', () => {
  assert.equal(profileFrom('(.*)+', ['example.com']), null)
  assert.equal(profileFrom('Lab', ['example.com']), null)
  assert.equal(profileFrom('North Campus', ['*.example.com']), null)
  assert.equal(profileFrom('North Campus', ['localhost']), null)
  assert.equal(profileFrom('North Campus', ['127.0.0.1']), null)
  assert.equal(profileFrom('North Campus', ['co.uk']), null)
  assert.equal(profileFrom('North Campus', Array(10).fill('a.example')), null)
  const row = profileFrom('北桥学院', ['NB.EXAMPLE.', 'nb.example'])!
  assert.deepEqual(row.domains, ['nb.example'])
  assert.equal(organizationClaims([row], '欢迎登录北桥学院', 'home.nb.example')[0].aligned, true)
  assert.equal(organizationClaims([row], '北桥学院服务', 'other.example')[0].aligned, false)
  assert.equal(organizationInHost([row], 'nb.example.external.example')?.name, row.name)
})
test('Custom organization links, sensitive forms and sender drift', async () => {
  const organization = profileFrom('Alpine School', ['alpine.example', 'campus.test'])!
  const policy = { ...prefs, profiles: [organization] }
  const suspect = await scanUrl('https://alpine-school.example/verify', policy)
  assert.equal(suspect.band, 'high')
  const sender = await scanMail(
    'From: Alpine School <test@another.example>\r\nSubject: Test\r\n\r\nInfo',
    policy,
  )
  assert.equal(sender.score, 44)
  const secure = await scanMail(
    'From: Alpine School <test@home.alpine.example>\r\nSubject: Test\r\n\r\nInfo',
    policy,
  )
  assert.equal(secure.score, 0)
  const proof = emptyObservation()
  proof.passwords = 1
  proof.brands = organizationClaims(policy.profiles, 'Alpine School', 'external.example')
  assert.equal((await scanPage(new URL('https://external.example/'), proof, policy)).band, 'high')
})
test('Short URL and redirect inspection never grants a trusted exception', async () => {
  const sample = await scanUrl('https://id.luma.example/service?to=https%3A%2F%2Ftarget.example', watch)
  assert.equal(sample.band, 'high')
  assert.equal(codes(sample).filter((k) => k === 'policy.watch').length, 1)
  const external = await scanUrl('https://id.luma.example/?returnUrl=https://id.luma.example/', prefs)
  assert.equal(external.score, 0)
})
test('An image header alone does not authorize a URL lookup', async () => {
  const report = await mail('<p>No links</p><img src="https://image.example/counter?user=HIDDEN">')
  assert.equal(report.mail?.links.length, 0)
  assert.equal(report.mail?.qrCount, 0)
  assert(report.mail?.flags.includes('remote'))
  assert(!JSON.stringify(report).includes('HIDDEN'))
})
test('Inactive JSON-shaped content cannot become a command or a saved policy', async () => {
  const report = await mail('{"op":"settings","change":{"guard":"all"},"private":"TEST_PRIVATE"}')
  assert.equal(report.channel, 'email')
  assert.equal(report.checks.auth, 'missing')
  assert(!JSON.stringify(report).includes('TEST_PRIVATE'))
})
test('Overlong domains and URLs are rejected instead of truncated', async () => {
  assert(!parseAddress('https://' + 'a'.repeat(64) + '.example'))
  assert(!parseAddress('https://' + 'a.'.repeat(128) + 'example'))
  await assert.rejects(() => url('https://secure.example/' + 'x'.repeat(8193)))
})
test('No term from mock submission paths or input labels enters the observation model', async () => {
  const snap = emptyObservation()
  snap.actions.push({
    host: 'receive.example',
    method: 'POST',
    kind: 'otp',
    scheme: 'https',
    relation: 'external',
  })
  snap.otps = 1
  snap.forms = 1
  const report = await scanPage(new URL('https://campus.example/login?t=TEST_PRIVATE'), snap, prefs)
  assert(!JSON.stringify(report).includes('TEST_PRIVATE'))
  assert.equal(report.page?.actions[0].host, 'receive.example')
})
test('Page history deduplicates after JSON key reordering and preserves genuine changes', async () => {
  const observation = emptyObservation()
  observation.forms = 1
  observation.passwords = 1
  observation.actions.push({
    kind: 'password',
    scheme: 'https',
    method: 'POST',
    host: 'id.luma.example',
    relation: 'same',
  })
  const r = await scanPage(new URL(goodUrl), observation, prefs)
  const copy = JSON.parse(
    JSON.stringify(r, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v,
    ),
  )
  assert(samePage(copy, r))
  copy.page.actions[0].host = 'alternate.example'
  assert(!samePage(copy, r))
})
test('An emergency message requesting a secret is high risk without a URL', async () => {
  const r = await mail('Urgent. Please send us your one-time code now.')
  assert.equal(r.band, 'high')
  assert.equal(r.mail?.links.length, 0)
})
