import { result, type PageProof, type Policy, type Report } from '../shared/schema'
import { describeHost, endpoint, matchedRule } from './domain'
import type { Observation } from './observe'
import { checkWatchlist, collect, scanUrl } from './url'

export async function scanPage(url: URL, snapshot: Observation, policy: Policy): Promise<Report> {
  const link = await scanUrl(url, policy, 'page')
  const findings = [...link.findings],
    endpoints = [...link.endpoints]
  const add = collect(findings)
  const {
    actions,
    passwords,
    otps,
    cards,
    unbound,
    forms,
    brands,
    mismatch,
    links,
    frames,
    frameGaps,
    shadowRoots,
    limited,
  } = snapshot
  const page: PageProof = {
    actions,
    passwords,
    otps,
    cards,
    unbound,
    forms,
    brands,
    mismatch,
    links,
    frames,
    frameGaps,
    shadowRoots,
    limited,
  }
  const sensitive = passwords + otps + cards > 0
  const unencrypted = url.protocol === 'http:' && !describeHost(url.hostname).local
  const brand = brands.find((item) => !item.aligned)
  if (sensitive && unencrypted)
    add(
      'page.cleartext',
      'credentials',
      53,
      ['Sensitive input on HTTP', '未加密页面收集敏感信息'],
      [
        'A password, card or one-time code field is on a page delivered over HTTP.',
        '密码、卡号或一次性验证码输入框出现在 HTTP 页面上。',
      ],
    )
  const protectedClaim = brand && policy.profiles.some((p) => p.name === brand.name)
  if (sensitive && brand)
    add(
      'page.claim',
      'identity',
      protectedClaim ? 65 : 38,
      ['Sign-in identity does not match', '登录身份与域名不符'],
      [
        brand.name + ' appears in the title or heading, but the host is outside its listed domains.',
        '页面标题或主标题包含 ' + brand.name + '，当前域名不在该品牌内置域名列表中。',
      ],
    )
  if (sensitive && link.findings.some((hit) => hit.id === 'url.brand'))
    add(
      'page.lookalike',
      'credentials',
      25,
      ['Sensitive fields on a look-alike', '相似域名要求填写敏感信息'],
      [
        'A brand-like address also asks for credentials or card details.',
        '疑似仿冒品牌的网址还要求填写凭据或卡片信息。',
      ],
    )
  if (snapshot.pressure && sensitive)
    add(
      'page.rush',
      'message',
      16,
      ['Pressure to act', '催促用户操作'],
      [
        'A call to act is paired with a threat or deadline near a sensitive form.',
        '敏感表单所在页面同时给出限时警告和操作要求。',
      ],
    )
  if (snapshot.secretRequest)
    add(
      'page.secret',
      'message',
      38,
      ['Request to share a secret', '要求转交敏感信息'],
      [
        'The page asks a visitor to share a password, code or private key.',
        '页面提示用户向他人提供密码、验证码或私钥。',
      ],
    )
  if (otps && passwords && (brand || unencrypted || actions.some((a) => a.relation === 'external')))
    add(
      'page.both',
      'credentials',
      13,
      ['Multiple factors at risk', '多个身份因子面临风险'],
      [
        'Both a password and a one-time code are requested in a suspicious context.',
        '存在其他异常时，页面还同时索要密码和一次性验证码。',
      ],
    )
  for (const action of actions) {
    if (action.method === 'DIALOG') continue
    if (action.host) {
      endpoints.push(endpoint('action', action.host))
      checkWatchlist(action.host, policy, add)
    }
    if (action.relation === 'external')
      add(
        'page.external',
        'credentials',
        46,
        ['Form submits to another site', '敏感表单跨站提交'],
        [
          'A form sends sensitive data to ' +
            action.host +
            '. Check whether this sign-in provider is expected.',
          '表单将敏感信息提交给 ' + action.host + '，请确认是否为预期的认证服务。',
        ],
      )
    if (action.scheme === 'http' && !describeHost(action.host).local)
      add(
        'page.insecure',
        'credentials',
        66,
        ['Unencrypted form destination', '表单提交端点未加密'],
        [
          'The declared submission target uses HTTP, even if the page itself uses HTTPS.',
          '表单指向 HTTP 地址，即使当前页面使用 HTTPS，提交仍有风险。',
        ],
      )
    if (action.method === 'GET' && action.scheme !== 'other')
      add(
        'page.query',
        'credentials',
        43,
        ['Form uses the URL query', '敏感表单使用 GET'],
        [
          'GET submission can expose named fields in history and server logs.',
          'GET 提交可能把有名称的字段写入浏览历史和服务器日志。',
        ],
      )
    if (action.scheme === 'other')
      add(
        'page.unknown',
        'credentials',
        16,
        ['Unresolved form target', '无法确认表单去向'],
        [
          'A declared action uses an unknown or non-web scheme.',
          '表单声明的目标无法解析，或使用非网页协议。',
        ],
      )
  }
  if (mismatch) {
    endpoints.push(endpoint('label', mismatch.shown), endpoint('target', mismatch.actual))
    add(
      'page.mask',
      'identity',
      31,
      ['Link label hides another site', '链接文字与目标不符'],
      [
        'A link displays ' + mismatch.shown + ' but points to ' + mismatch.actual + '.',
        '链接显示 ' + mismatch.shown + '，实际指向 ' + mismatch.actual + '。',
      ],
    )
  }
  if (snapshot.refresh) {
    endpoints.push(endpoint('redirect', snapshot.refresh))
    checkWatchlist(snapshot.refresh, policy, add)
    add(
      'page.refresh',
      'address',
      14,
      ['Automatic cross-site jump', '自动跳转至其他站点'],
      [
        'The page declares a refresh to ' + snapshot.refresh + '.',
        '页面声明将自动跳转至 ' + snapshot.refresh + '。',
      ],
    )
  }
  const watched = snapshot.destinations.find((host) => matchedRule(host, policy.watchlist))
  if (watched) {
    endpoints.push(endpoint('target', watched))
    add(
      'page.watched',
      'policy',
      35,
      ['Watched link on this page', '页面包含关注名单中的链接'],
      [
        'An outgoing link points to ' +
          watched +
          '. This does not establish that the entire page is malicious.',
        '外部链接指向 ' + watched + '，请单独核实该链接。',
      ],
    )
  }
  return result({
    ...link,
    page,
    findings,
    endpoints,
    checks: {
      ...link.checks,
      content:
        frameGaps || limited || unbound || actions.some((a) => a.scheme === 'other') ? 'partial' : 'ok',
      links: limited ? 'partial' : 'ok',
    },
  })
}
