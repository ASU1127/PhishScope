import { describeHost, isWithin, parseAddress } from './domain'

export const brands = [
  {
    name: 'Microsoft',
    pattern: /(?:\bmicrosoft\b|\boffice\s*365\b|\boutlook\b|\bonedrive\b|微软)/i,
    tokens: ['microsoft', 'office365', 'outlook', 'onedrive'],
    roots: [
      'microsoft.com',
      'microsoftonline.com',
      'office.com',
      'office365.com',
      'outlook.com',
      'microsoft365.com',
      'live.com',
      'msftauth.net',
      'windows.net',
      'microsoft.cn',
      'login.partner.microsoftonline.cn',
    ],
  },
  {
    name: 'Google',
    pattern: /\b(?:google|gmail)\b|谷歌/i,
    tokens: ['google', 'gmail'],
    roots: [
      'google.com',
      'google.cn',
      'google.com.hk',
      'google.co.uk',
      'google.co.jp',
      'google.com.tw',
      'gmail.com',
      'googlemail.com',
      'googleapis.com',
    ],
  },
  {
    name: 'Apple',
    pattern: /\b(?:apple\s*(?:id|account|store)|icloud)\b|苹果账户/i,
    tokens: ['apple', 'icloud'],
    roots: ['apple.com', 'apple.com.cn', 'icloud.com', 'icloud.com.cn'],
  },
  {
    name: 'PayPal',
    pattern: /\bpaypal\b/i,
    tokens: ['paypal'],
    roots: ['paypal.com', 'paypal.cn', 'paypal.co.uk', 'paypalobjects.com'],
  },
  {
    name: 'Amazon',
    pattern: /\bamazon\b|亚马逊/i,
    tokens: ['amazon'],
    roots: [
      'amazon.com',
      'amazon.cn',
      'amazon.de',
      'amazon.co.uk',
      'amazon.co.jp',
      'amazon.in',
      'amazon.ca',
      'amazon.fr',
      'amazon.com.au',
      'amazon.es',
      'amazon.it',
      'amazonaws.com',
    ],
  },
  {
    name: 'GitHub',
    pattern: /\bgithub\b/i,
    tokens: ['github'],
    roots: ['github.com', 'githubenterprise.com'],
  },
  { name: 'Netflix', pattern: /\bnetflix\b/i, tokens: ['netflix'], roots: ['netflix.com'] },
  {
    name: 'Facebook',
    pattern: /\bfacebook\b/i,
    tokens: ['facebook'],
    roots: ['facebook.com', 'fb.com', 'meta.com'],
  },
  {
    name: 'Instagram',
    pattern: /\binstagram\b/i,
    tokens: ['instagram'],
    roots: ['instagram.com', 'facebook.com', 'meta.com'],
  },
  { name: 'LinkedIn', pattern: /\blinkedin\b/i, tokens: ['linkedin'], roots: ['linkedin.com', 'lnkd.in'] },
  { name: 'Dropbox', pattern: /\bdropbox\b/i, tokens: ['dropbox'], roots: ['dropbox.com'] },
  {
    name: 'WeChat',
    pattern: /微信|\bwechat\b/i,
    tokens: ['wechat', 'weixin'],
    roots: ['weixin.qq.com', 'wechat.com', 'weixin.com', 'tenpay.com'],
  },
  {
    name: 'Alipay',
    pattern: /支付宝|\balipay\b/i,
    tokens: ['alipay'],
    roots: ['alipay.com', 'alipay.cn', 'alipay.com.cn', 'alipayplus.com', 'alipay.hk'],
  },
  {
    name: 'Tencent',
    pattern: /腾讯|\btencent\b/i,
    tokens: ['tencent'],
    roots: ['tencent.com', 'qq.com', 'tenpay.com'],
  },
  { name: 'Taobao', pattern: /淘宝|\btaobao\b/i, tokens: ['taobao'], roots: ['taobao.com', 'tmall.com'] },
  {
    name: 'Luma Campus',
    pattern: /\bluma\s*(?:campus|id|university)\b|星澜大学/i,
    tokens: ['lumacampus'],
    roots: ['luma.example', 'luma.test'],
  },
]
type Brand = (typeof brands)[number]
const owns = (brand: Brand, host: string) => brand.roots.some((root) => isWithin(host, root))
const confusable: Record<string, string> = {
  '0': 'o',
  '1': 'l',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  а: 'a',
  ɑ: 'a',
  α: 'a',
  е: 'e',
  ε: 'e',
  ѕ: 's',
  і: 'i',
  ι: 'i',
  ı: 'i',
  ј: 'j',
  к: 'k',
  ӏ: 'l',
  ⅼ: 'l',
  м: 'm',
  о: 'o',
  ο: 'o',
  р: 'p',
  ρ: 'p',
  с: 'c',
  х: 'x',
  χ: 'x',
  у: 'y',
  ν: 'v',
  в: 'b',
  һ: 'h',
  ԁ: 'd',
}
const fold = (word: string) =>
  Array.from(word.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, ''), (ch) => confusable[ch] || ch).join(
    '',
  )

// Bounded one-edit comparison, including a single transposition.
export function oneEdit(left: string, right: string) {
  if (Math.abs(left.length - right.length) > 1 || left === right) return false
  let at = 0
  while (left[at] === right[at] && at < left.length) at++
  if (left.length === right.length) {
    return (
      left.slice(at + 1) === right.slice(at + 1) ||
      (left[at] === right[at + 1] && left[at + 1] === right[at] && left.slice(at + 2) === right.slice(at + 2))
    )
  }
  return left.length > right.length
    ? left.slice(at + 1) === right.slice(at)
    : left.slice(at) === right.slice(at + 1)
}

export function identitySignal(host: string) {
  const { decoded, domainLabel, ip } = describeHost(host)
  if (ip) return null
  const parts = decoded.split(/[.-]/)
  const tokens = [...parts, domainLabel.replace(/-/g, '')]
  let weaker: { name: string; kind: 'typo' | 'keyword' } | null = null
  for (const brand of brands) {
    if (owns(brand, host)) continue
    if (brand.roots.some((root) => host.startsWith(root + '.') || host.includes('.' + root + '.'))) {
      return { name: brand.name, kind: 'prefix' as const }
    }
    for (const keyword of brand.tokens) {
      for (const token of tokens) {
        if (token.length < 4) continue
        const normalized = fold(token)
        if (token !== keyword && normalized === keyword) return { name: brand.name, kind: 'glyph' as const }
        if (
          token === keyword ||
          (normalized.includes(keyword) &&
            (keyword.length > 5 || /login|check|verify|account|secure|auth|support|pay/i.test(token)))
        ) {
          weaker = { name: brand.name, kind: 'keyword' }
        } else if (!weaker && keyword.length >= 5 && oneEdit(normalized, keyword)) {
          weaker = { name: brand.name, kind: 'typo' }
        }
      }
    }
  }
  return weaker
}
export function claimedBrands(text: string, host: string) {
  return brands.filter((b) => b.pattern.test(text)).map((b) => ({ name: b.name, aligned: owns(b, host) }))
}

export function shownHost(text: string) {
  const candidate = text.trim().replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  const match = candidate.match(
    /^(?:https?:\/\/)?(?:[a-z0-9\u0080-\uffff-]+\.)+[a-z\u0080-\uffff]{2,63}(?::\d+)?(?:[/?#]\S*)?$/i,
  )
  return match ? parseAddress(match[0], true)?.hostname || '' : ''
}

export function messageSignals(text: string) {
  const limited = text.slice(0, 300000).normalize('NFKC')
  const urgency =
    /\b(?:immediately|urgently?|today only|last chance|final (?:notice|warning)|within (?:\d+|one|two) (?:minutes?|hours?)|suspend(?:ed)?|terminate(?:d)?|expires? (?:today|soon)|locked|overdue|act now)\b|立即|马上|限时|已冻结|将被停用|即将过期|最后通[知牒]|紧急|\d+\s*(?:分钟|小时)内/i.test(
      limited,
    )
  const action =
    /\b(?:verify|sign[ -]?in|log[ -]?in|activate|restore|confirm|validate|unlock|re-?authenticate|reset|transfer|pay now|open (?:the )?attachment)\b|核验|认证|验证|登[录陆]|重置|解锁|转账|付款|点击|扫码/i.test(
      limited,
    )
  const secret =
    /(?:send|share|provide|reply with|tell (?:us|me)|forward)(?:\s+\S+){0,6}\s+(?:one[- ]time (?:password|code)|verification code|otp|pass(?:word|code)|security code|seed phrase|private key|recovery phrase)\b|(?:回复|发送|告知|提供|转发).{0,14}(?:密码|验证码|助记词|私钥|安全码)/i.test(
      limited,
    )
  const caution =
    /(?:do not|don.t|never|won.t|will not|must not)[^.!?\n]{0,55}(?:send|provide|ask|reply|forward|share|tell)|(?:不要|请勿|切勿|不会|严禁).{0,25}(?:发送|告知|提供|转发|回复|索要)/i.test(
      limited,
    )
  const payment =
    /(?:gift card|wire transfer|bank (?:details|account).{0,12}chang|crypto(?:currency)? payment|bitcoin wallet|changed.{0,16}bank (?:account|details))|礼品卡|更换收款|银行账户变更|汇款至/i.test(
      limited,
    )
  return { urgency, action, secret: secret && !caution, payment }
}
