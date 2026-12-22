import {
  InspectionError,
  result,
  type Channel,
  type Copy,
  type Finding,
  type Policy,
  type Report,
} from '../shared/schema'
import { describeHost, endpoint, matchedRule, parseAddress, related } from './domain'
import { identitySignal } from './identity'
import { explain, historicalMatch } from './model'
import { organizationInHost } from './organization'

const shortHosts = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'cutt.ly',
  'rebrand.ly',
  'ow.ly',
  'buff.ly',
  't.cn',
  'suo.im',
  'url.cn',
  's.id',
  'rb.gy',
  'shorturl.at',
  'tiny.one',
])
const redirectKeys =
  /^(?:url|u|urltarget|to|go|target|return(?:_?url|to)?|continue|next|link|dest(?:ination)?|redirect(?:_?uri|_?url|to)?|goto|forward|rurl|callback|jump(?:url)?)$/i
const loginWords =
  /(?:^|[^a-z])(?:sign[-_]?in|login|log-in|secure|account|verification|verify|unlock|password|passcode|auth|payment|confirm|restore|wallet|validation|billing|update|reset|bonus|claim|refund)(?![a-z])|登录|认证|验证|安全中心|申诉|激活|积分兑换/i
const count = (text: string, pattern: RegExp) => text.match(pattern)?.length || 0

function decode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function redirectChain(url: URL) {
  const seen = new Set([url.hostname])
  const queue = [url],
    found: URL[] = []
  let inspected = 0
  while (queue.length && found.length < 5 && inspected < 100) {
    const current = queue.shift()!
    for (const [key, value] of current.searchParams) {
      if (++inspected > 100 || found.length >= 5) break
      if (!redirectKeys.test(key)) continue
      let text = value
      for (let attempt = 0; attempt < 2 && !/^(?:https?:)?\/\//i.test(text); attempt++) text = decode(text)
      const parsed = parseAddress(text.startsWith('//') ? 'https:' + text : text)
      if (!parsed || seen.has(parsed.hostname)) continue
      seen.add(parsed.hostname)
      queue.push(parsed)
      found.push(parsed)
    }
  }
  return found
}

export type AddHit = (
  id: string,
  category: Finding['category'],
  points: number,
  title: Copy,
  reason: Copy,
) => void
export function collect(list: Finding[]): AddHit {
  return (id, category, points, title, reason) => {
    list.push({ id, category, points, title, reason })
  }
}

export function checkWatchlist(host: string, policy: Policy, add: AddHit) {
  const rule = matchedRule(host, policy.watchlist)
  if (rule)
    add(
      'policy.watch',
      'policy',
      85,
      ['On your watchlist', '命中自定义关注名单'],
      [host + ' matches the local rule for ' + rule.site + '.', host + ' 匹配本地规则 ' + rule.site + '。'],
    )
}
export const invalidAddress: Copy = [
  'Enter an HTTP(S) web address or a domain, up to 8,192 characters.',
  '请输入 HTTP(S) 网址或域名，最长 8,192 个字符。',
]

export async function scanUrl(
  input: string | URL,
  policy: Policy,
  channel: Exclude<Channel, 'email'> = 'link',
  details = true,
): Promise<Report> {
  const obj = typeof input === 'string' ? parseAddress(input, true) : input
  if (!obj || !/^https?:$/.test(obj.protocol)) throw new InspectionError(invalidAddress)
  const info = describeHost(obj.hostname)
  const { host, site, levels, subdomain, privateSuffix, local, ip, decoded } = info
  const safe = obj.protocol === 'https:'
  const href = obj.href
  const punctuation = count(href.replace(/^https?:\/\//, ''), /[@!$&'()*+,;=:%?_\-#~]/g)
  const encodings = count(href, /%[0-9a-f]{2}/gi)
  const intent = loginWords.test(decode(obj.pathname + obj.hash)) || loginWords.test(decoded)
  const redirects = redirectChain(obj)
  const endpoints = [endpoint(channel === 'qr' ? 'qr' : 'origin', host)]
  const findings: Finding[] = []
  const add = collect(findings)
  const reserved =
    /\.(?:example|test|invalid|localhost|local|internal|lan|home|onion)$/.test(host) || !host.includes('.')
  const publicSite = !ip && !local && !reserved
  const unicode = decoded !== host
  const mixed = decoded
    .split('.')
    .some((label) => /[a-z]/i.test(label) && /[\p{Script=Greek}\p{Script=Cyrillic}]/u.test(label))
  checkWatchlist(host, policy, add)
  if (!safe && !local)
    add(
      'url.http',
      'address',
      14,
      ['Unencrypted HTTP', '连接未加密'],
      ['An HTTP page can expose information in transit.', 'HTTP 页面中的信息可能在传输途中泄露。'],
    )
  if (obj.username || obj.password)
    add(
      'url.userinfo',
      'address',
      42,
      ['Text before @ hides the host', '@ 前的文字可能混淆域名'],
      ['The browser connects to ' + host + ', after the @ sign.', '浏览器实际连接 @ 后面的 ' + host + '。'],
    )
  if (ip && !local)
    add(
      'url.ip',
      'address',
      23,
      ['IP address instead of a name', '直接使用 IP 地址'],
      [
        'The destination has no domain name to compare with the claimed identity.',
        '目标没有可与所声称身份核对的域名。',
      ],
    )
  if (obj.port && !local)
    add(
      'url.port',
      'address',
      8,
      ['Non-default port', '非常用端口'],
      [
        'This address specifies port ' + obj.port + '. A custom port can also be legitimate.',
        '地址指定端口 ' + obj.port + '。一些正常服务也会使用自定义端口。',
      ],
    )
  if (levels >= 3)
    add(
      'url.depth',
      'address',
      levels >= 5 ? 13 : 7,
      ['Deep subdomain chain', '多层子域名'],
      [
        levels + ' labels precede the registrable site ' + site + '.',
        '实际站点 ' + site + ' 前有 ' + levels + ' 层子域名。',
      ],
    )
  if (count(info.domainLabel, /-/g) >= 3)
    add(
      'url.dashes',
      'address',
      7,
      ['Many hyphens in the site name', '站点名称含多个连字符'],
      ['The site label contains three or more hyphens.', '站点名称包含三个或更多连字符。'],
    )
  if (href.length >= 120)
    add(
      'url.length',
      'address',
      href.length >= 260 ? 8 : 4,
      ['Long address', '网址较长'],
      [
        'The normalized address is ' + href.length + ' characters long.',
        '规范化网址长达 ' + href.length + ' 个字符。',
      ],
    )
  if (punctuation >= 15)
    add(
      'url.punctuation',
      'address',
      4,
      ['Dense punctuation', '特殊字符密集'],
      [
        punctuation + ' punctuation characters make the URL harder to read.',
        '网址内有 ' + punctuation + ' 个特殊符号，增加人工识别难度。',
      ],
    )
  if (/%25(?:25|2[36fF]|3[aAfF]|4[0-9a-f])/i.test(href))
    add(
      'url.encoded',
      'address',
      9,
      ['Nested URL encoding', '多重网址编码'],
      ['Some URL characters are encoded more than once.', '部分字符经过多次编码，可能隐藏真实去向。'],
    )
  if (mixed)
    add(
      'url.mixed',
      'identity',
      24,
      ['Mixed scripts in one label', '域名混用近似文字'],
      [
        'Latin and visually similar Cyrillic or Greek characters appear together.',
        '同一段域名混用了拉丁字母与外形近似的西里尔或希腊字母。',
      ],
    )
  if (shortHosts.has(host))
    add(
      'url.short',
      'address',
      15,
      ['Short link conceals destination', '短链接隐藏最终目标'],
      [
        'The short link was not opened. Check its full destination separately.',
        '未打开短链接，请另行核实完整目标。',
      ],
    )
  const organization = organizationInHost(policy.profiles, host)
  const lookalike = identitySignal(host)
  if (organization) {
    add(
      'url.brand',
      'identity',
      48,
      ['Protected identity on a different domain', '受保护的名称出现在其他域名中'],
      [
        host + ' resembles ' + organization.name + ' but is outside the domains you configured.',
        host + ' 使用了与 ' + organization.name + ' 相似的名称，且不属于你配置的域名。',
      ],
    )
  } else if (lookalike) {
    const { name, kind } = lookalike
    const reason: Copy = [
      'The host resembles ' + name + ', but ' + site + ' is outside its listed domains.',
      '域名看似与 ' + name + ' 有关，但实际站点 ' + site + ' 不在内置的该品牌域名列表中。',
    ]
    if (kind === 'prefix')
      add('url.brand', 'identity', 53, ['Brand domain used as a prefix', '品牌域名被放在前缀'], reason)
    if (kind === 'glyph')
      add('url.brand', 'identity', 47, ['Look-alike brand characters', '形似字符仿冒品牌'], reason)
    if (kind === 'typo') add('url.brand', 'identity', 30, ['Possible brand typo', '疑似品牌拼写变体'], reason)
    if (kind === 'keyword')
      add('url.brand', 'identity', 24, ['Brand in an unrelated host', '域名疑似借用品牌'], reason)
  }
  if (
    intent &&
    (organization ||
      lookalike ||
      mixed ||
      (ip && !local) ||
      obj.username ||
      levels >= 3 ||
      shortHosts.has(host) ||
      /(?:secure|verify|signin|account|login|wallet|update)[-_.](?:portal|verify|login|auth|secure|update|support|account|access|id)/i.test(
        host,
      ))
  ) {
    add(
      'url.intent',
      'identity',
      18,
      ['Sign-in or payment lure', '疑似登录或支付诱导'],
      [
        'Account or payment terms occur alongside suspicious address features.',
        '可疑网址特征与账户验证或支付相关词语同时出现。',
      ],
    )
  }
  for (const redirect of redirects) {
    checkWatchlist(redirect.hostname, policy, add)
    endpoints.push(endpoint('redirect', redirect.hostname))
    if (related(host, redirect.hostname)) continue
    add(
      'url.redirect',
      'address',
      16,
      ['Another site in the redirect', '跳转指向其他站点'],
      [
        'A redirect parameter names ' + redirect.hostname + '. No redirect was followed.',
        '链接的跳转参数中出现 ' + redirect.hostname + '，未实际访问。',
      ],
    )
    if (
      identitySignal(redirect.hostname) ||
      redirect.username ||
      describeHost(redirect.hostname).ip ||
      shortHosts.has(redirect.hostname)
    ) {
      add(
        'url.destination',
        'identity',
        35,
        ['Suspicious embedded destination', '内嵌目标可疑'],
        [
          'An embedded address uses an IP, short link, brand look-alike or username.',
          '内嵌网址使用了 IP、短链接、相似品牌或用户名。',
        ],
      )
    }
    if (redirect.protocol === 'http:' && safe)
      add(
        'url.downgrade',
        'address',
        15,
        ['Possible HTTPS downgrade', '可能降级到 HTTP'],
        [
          'A redirect parameter points from HTTPS to an HTTP address.',
          'HTTPS 网址的跳转参数指向未加密的 HTTP 地址。',
        ],
      )
  }
  const model = publicSite && policy.model ? explain(host, details) : undefined
  if (model && model.output >= model.limit)
    add(
      'model.flag',
      'model',
      17,
      ['Unusual host pattern', '域名模型提示异常'],
      [
        'The local classifier crossed its threshold. It contributes at most 17 points.',
        '本地分类器的输出达到阈值。模型最多贡献 17 分。',
      ],
    )
  const known = publicSite && href.length <= 8192 ? await historicalMatch(obj) : null
  if (known)
    add(
      'source.hit',
      'address',
      72,
      ['Historical phishing match', '匹配历史钓鱼网址'],
      [
        'This normalized address matches a training-set SHA-256 fingerprint. Current ownership may have changed.',
        '规范化网址命中训练集的历史钓鱼指纹。域名目前的归属可能已经变化。',
      ],
    )
  return result({
    channel,
    host,
    findings,
    endpoints,
    model,
    policyRevision: policy.revision,
    checks: {
      url: 'ok',
      ml: model ? 'ok' : 'skip',
      source: publicSite ? (known === null ? 'missing' : 'ok') : 'skip',
      domain: 'skip',
    },
    address: {
      host,
      site,
      scheme: safe ? 'https' : 'http',
      port: obj.port || (safe ? '443' : '80'),
      length: href.length,
      punctuation,
      parameters: obj.searchParams.size,
      encodings,
      levels,
      subdomain,
      privateSuffix,
      ip,
      unicode,
      destinations: redirects.map((u) => u.hostname),
    },
  })
}
