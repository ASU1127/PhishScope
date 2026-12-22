import PostalMime, { addressParser, type Attachment, type Email } from 'postal-mime'
import {
  InspectionError,
  result,
  type Endpoint,
  type Finding,
  type LinkProof,
  type MailProof,
  type Policy,
  type Report,
} from '../shared/schema'
import { endpoint, parseAddress, related } from './domain'
import { claimedBrands, identitySignal, messageSignals } from './identity'
import { mailBody } from './mailBody'
import { sha256 } from './model'
import { organizationClaims, organizationInHost } from './organization'
import { readQr } from './qr'
import { checkWatchlist, collect, scanUrl } from './url'

export const mailLimit = 8 * 1024 * 1024
type AuthKey = keyof MailProof['auth']
const rawHeaders =
  /^(?:from|subject|sender|return-path|date|delivered-to|x-[a-z0-9-]+|to|received|message-id|reply-to|authentication-results|received-spf|arc-[a-z-]+|dkim-signature|content-type|mime-version|cc):/i

function parseMailbox(value?: string) {
  const host = value?.trim().replace(/>$/, '').split('@').at(-1)?.trim()
  if (!host || !value?.includes('@') || /[\/#?\\@:]/.test(host)) return ''
  return parseAddress('https://' + host)?.hostname || ''
}

export function authenticationResults(mail: Email) {
  const auth: MailProof['auth'] = { spf: [], dkim: [], dmarc: [] }
  let count = 0
  function append(k: AuthKey, value?: string) {
    if (
      value &&
      /^(?:pass|fail|neutral|softfail|temperror|permerror|none|policy|bestguesspass|hardfail)$/i.test(
        value,
      ) &&
      !auth[k].includes(value.toLowerCase())
    )
      auth[k].push(value.toLowerCase())
  }
  for (const header of mail.headers) {
    if (header.key === 'received-spf') append('spf', header.value.trim().split(/[\s(;]/, 1)[0])
    if (header.key !== 'authentication-results') continue
    count++
    // Only receiver-provided method tokens are extracted. These claims are not verified.
    const raw = header.value
      .slice(0, 30000)
      .replace(/\([^()]{0,300}\)/g, ' ')
      .replace(/"[^"]{0,1000}"/g, ' ')
    for (const part of raw.split(';')) {
      const m = part.trim().match(/^(spf|dkim|dmarc)(?:\/\d+)?\s*=\s*([a-z]+)\b/i)
      if (m) append(m[1].toLowerCase() as AuthKey, m[2])
    }
  }
  return { auth, count }
}

function bytesOf(attachment: Attachment) {
  const value = attachment.content
  return typeof value === 'string'
    ? new TextEncoder().encode(value)
    : value instanceof Uint8Array
      ? value
      : new Uint8Array(value)
}

export function fileClass(filename: string | null, mimeType: string) {
  const display = (filename || '').normalize('NFKC').toLowerCase()
  const name = display.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[. ]+$/, '')
  const ext = name.match(/\.([a-z0-9]{1,10})$/)?.[1] || ''
  const control = /[\u202a-\u202e\u2066-\u2069]/.test(display)
  const executable =
    /^(?:exe|dll|scr|vbs|vbe|js|jse|wsf|wsh|ps1|bat|cmd|com|lnk|hta|msi|msp|cpl|jar|reg|apk|chm|url|iso|img|pif|scf|sh|desktop|dmg|appx|gadget)$/.test(
      ext,
    ) || /javascript|x-msdownload|x-msdos-program|x-dosexec/i.test(mimeType)
  const disguised = control || (executable && /\.(?:pdf|docx?|xlsx?|png|jpg|jpeg|txt|pptx?)\./.test(name))
  const macro = /^(?:xlsm|docm|pptm|xlam|dotm|xlsb)$/.test(ext) || /macroenabled/i.test(mimeType)
  const markup = /^(?:html?|shtml|svg|mhtml?)$/.test(ext) || /(?:html|svg)/i.test(mimeType)
  const archive = /^(?:rar|zip|7z|gz|tgz|bz2|tar)$/.test(ext)
  const image = /^image\/(?:png|jpeg|webp)$/i.test(mimeType) || /^(?:png|jpe?g|webp)$/.test(ext)
  const nested = /^message\/rfc822/i.test(mimeType) || ext === 'eml'
  const kind = disguised
    ? 'disguised'
    : executable
      ? 'executable'
      : macro
        ? 'macro'
        : markup
          ? 'markup'
          : archive
            ? 'archive'
            : image
              ? 'image'
              : nested
                ? 'nested'
                : 'other'
  return { extension: ext, kind }
}

async function parseMessage(input: Uint8Array | string) {
  const size = typeof input === 'string' ? new TextEncoder().encode(input).byteLength : input.length
  if (!size || size > mailLimit)
    throw new InspectionError(['Choose a non-empty email up to 8 MB.', '请选择非空邮件，大小上限为 8 MB。'])
  const preview = (
    typeof input === 'string' ? input.slice(0, 16000) : new TextDecoder().decode(input.slice(0, 16000))
  ).trimStart()
  if (!preview || /\x00/.test(preview))
    throw new InspectionError(['This does not look like email or text.', '无法识别为邮件或文本。'])
  const headers = rawHeaders.test(preview)
  if (
    !headers &&
    input instanceof Uint8Array &&
    !/^[\w-]{1,80}:./m.test(preview) &&
    !/[a-z\u4e00-\u9fff]{2,}/i.test(preview)
  )
    throw new InspectionError([
      'Cannot read this message. Use an .eml file or paste the email.',
      '无法读取该文件，请导入 .eml 或粘贴邮件。',
    ])
  const content =
    typeof input === 'string' ? input.trimStart() : headers ? input : new TextDecoder().decode(input)
  const markup = /<(?:!doctype html|html|a\s|body|div|p\b|img\s|form\b)/i.test(preview)
  const raw = headers
    ? content
    : 'Content-Type: text/' + (markup ? 'html' : 'plain') + '; charset=utf-8\r\n\r\n' + content
  try {
    const mail = await PostalMime.parse(raw, {
      forceRfc822Attachments: true,
      rfc822Attachments: true,
      maxNestingDepth: 18,
      maxRfc822NestingDepth: 2,
      maxHeadersSize: 160000,
      attachmentEncoding: 'arraybuffer',
    })
    return { mail, headers }
  } catch {
    throw new InspectionError([
      'The message is malformed or exceeds MIME limits.',
      '邮件格式异常或超出 MIME 解析限制。',
    ])
  }
}

export async function scanMail(input: Uint8Array | string, policy: Policy): Promise<Report> {
  const { mail, headers } = await parseMessage(input)
  const sender = parseMailbox(mail.from?.address)
  const reply = parseMailbox(mail.replyTo?.[0]?.address)
  const bounce = parseMailbox(mail.returnPath)
  const trace = mail.headers.filter((h) => h.key === 'received').length
  const { auth, count } = authenticationResults(mail)
  const body = mailBody(mail.text || '', mail.html || '')
  const flags = body.flags
  const findings: Finding[] = [],
    endpoints: Endpoint[] = []
  const add = collect(findings)
  const files: MailProof['files'] = []
  let limited = body.limited || mail.attachments.length > 16,
    images = [...body.embedded],
    qrCount = 0
  let attachmentLimit = mail.attachments.length > 16,
    imageLimit = false
  for (const [role, host] of [
    ['sender', sender],
    ['reply', reply],
    ['return', bounce],
  ] as const) {
    if (host) {
      endpoints.push(endpoint(role, host))
      checkWatchlist(host, policy, add)
    }
  }
  const froms = mail.headers.filter((h) => h.key === 'from')
  if (
    froms.length > 1 ||
    froms.some((h) => addressParser(h.value.slice(0, 8000), { flatten: true }).length > 1)
  )
    add(
      'mail.multiple',
      'identity',
      30,
      ['Ambiguous sender', '发件人不唯一'],
      [
        'Multiple From addresses make the displayed sender ambiguous.',
        '邮件含多个 From 地址，显示的身份可能产生歧义。',
      ],
    )
  if (headers && !sender)
    add(
      'mail.sender',
      'identity',
      10,
      ['Sender cannot be read', '无法解析发件人'],
      ['The message headers do not give a usable From domain.', '邮件头缺少可解析的 From 域名。'],
    )
  if (sender && reply && !related(sender, reply))
    add(
      'mail.reply',
      'identity',
      24,
      ['Replies go to another site', '回复地址与发件域不同'],
      [
        'A reply to ' + sender + ' goes to ' + reply + '. Confirm through a separate channel.',
        '回复 ' + sender + ' 发来的邮件时，实际将发往 ' + reply + '。请通过独立渠道核实。',
      ],
    )
  if (sender && bounce && !related(sender, bounce)) {
    flags.add('return')
    if (auth.dmarc.includes('fail'))
      add(
        'mail.bounce',
        'identity',
        5,
        ['Return path is different', '退信域与发件域不同'],
        [
          'The return path is on ' +
            bounce +
            ' and the header reports DMARC failure. Forwarding can also change return paths.',
          '退信域为 ' + bounce + '，同时邮件头报告 DMARC 失败。转发也可能改变退信路径。',
        ],
      )
  }
  if (sender) {
    const protectedBrand = organizationClaims(policy.profiles, mail.from?.name || '', sender).find(
      (b) => !b.aligned,
    )
    const brand = protectedBrand || claimedBrands(mail.from?.name || '', sender).find((b) => !b.aligned)
    if (brand)
      add(
        'mail.brand',
        'identity',
        protectedBrand ? 44 : 26,
        ['Display name suggests another identity', '显示名与发件域不符'],
        [
          'The name claims ' + brand.name + ', but ' + sender + ' is outside the listed domains.',
          '显示名包含 ' + brand.name + '，发件域 ' + sender + ' 不在该品牌内置列表中。',
        ],
      )
    const look = organizationInHost(policy.profiles, sender) || identitySignal(sender)
    if (look)
      add(
        'mail.lookalike',
        'identity',
        25,
        ['Sender resembles a brand', '发件域疑似仿冒品牌'],
        [
          'The domain resembles ' + look.name + '. Verify the domain, not just the display name.',
          '该域名与 ' + look.name + ' 相似，请核对完整发件域。',
        ],
      )
  }
  const failed = (key: AuthKey) => auth[key].some((v) => ['fail', 'hardfail'].includes(v))
  if (failed('dmarc'))
    add(
      'mail.dmarc',
      'message',
      30,
      ['Header reports DMARC failure', '邮件头报告 DMARC 失败'],
      [
        'The supplied header reports a sender alignment failure. The header itself is not authenticated here.',
        '提供的邮件头报告发件身份对齐失败，插件无法独立验证此邮件头。',
      ],
    )
  if (failed('spf') || auth.spf.includes('softfail'))
    add(
      'mail.spf',
      'message',
      failed('dmarc') ? 7 : failed('spf') ? 15 : 7,
      ['Header questions the sending server', '邮件头报告 SPF 异常'],
      [
        'An SPF result is fail or softfail. Forwarding can affect this result.',
        'SPF 结果为 fail 或 softfail。邮件转发也可能影响该结果。',
      ],
    )
  if (failed('dkim'))
    add(
      'mail.dkim',
      'message',
      failed('dmarc') ? 7 : 14,
      ['Header reports DKIM failure', '邮件头报告 DKIM 失败'],
      [
        'At least one signature reportedly failed verification. Messages may have several signatures.',
        '至少有一条签名被报告验证失败。一封邮件可能有多个签名。',
      ],
    )
  if (Object.values(auth).some((v) => v.includes('pass') && v.some((x) => x.endsWith('fail'))))
    flags.add('conflict')
  const cues = messageSignals((mail.subject || '') + ' ' + body.text.replace(/https?:\/\/\S+/gi, ' '))
  if (cues.urgency) flags.add('urgency')
  if (cues.action) flags.add('action')
  if (cues.urgency && cues.action)
    add(
      'mail.pressure',
      'message',
      16,
      ['Deadline paired with an instruction', '紧迫感与操作指令同时出现'],
      ['The message urges action under a deadline or threat.', '邮件以限时或威胁性措辞要求执行操作。'],
    )
  if (cues.secret)
    add(
      'mail.secret',
      'credentials',
      65,
      ['Request to send a password or code', '要求发送密码或验证码'],
      [
        'The message asks for a secret to be shared. Never reply with a password, recovery phrase or verification code.',
        '邮件要求转交敏感信息。请勿通过回复发送密码、助记词或验证码。',
      ],
    )
  if (cues.payment && (cues.urgency || cues.action))
    add(
      'mail.payment',
      'message',
      34,
      ['Unusual payment instructions', '异常付款指令'],
      [
        'A sensitive payment request is paired with pressure or an instruction. Confirm through a known contact.',
        '敏感付款要求伴随催促或操作指令，请通过已知联系人核实。',
      ],
    )
  if (flags.has('form'))
    add(
      'mail.form',
      'credentials',
      35,
      ['Embedded form in email', '邮件中嵌入表单'],
      [
        'The HTML includes a form or password field. Do not enter credentials in email.',
        'HTML 中存在表单或密码框，请勿在邮件里输入凭据。',
      ],
    )
  if (flags.has('active'))
    add(
      'mail.active',
      'address',
      35,
      ['Non-web action in a link', '链接包含非网页操作'],
      [
        'A link specifies an executable or local action. Nothing was opened.',
        '链接指定了可执行或本地操作。未打开任何目标。',
      ],
    )
  for (const file of mail.attachments.slice(0, 16)) {
    const { extension, kind } = fileClass(file.filename, file.mimeType)
    const bytes = bytesOf(file)
    const sha = Array.from(await sha256(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
    files.push({ extension, kind, size: bytes.length, sha256: sha })
    if (kind === 'image') images.push(bytes)
    if (kind === 'archive' || kind === 'nested') attachmentLimit = true
    if (kind === 'disguised')
      add(
        'file.mask',
        'attachment',
        71,
        ['Attachment disguises its type', '附件伪装文件类型'],
        [
          'A double extension or bidirectional text may hide the real file type.',
          '双重扩展名或双向控制符可能隐藏真实文件类型。',
        ],
      )
    if (kind === 'executable')
      add(
        'file.run',
        'attachment',
        65,
        ['Executable attachment', '可执行类型附件'],
        [
          'The filename or MIME type indicates a program, script or active shortcut. Do not run it.',
          '文件扩展名或 MIME 类型表明可能是程序、脚本或快捷方式，请勿运行。',
        ],
      )
    if (kind === 'macro')
      add(
        'file.macro',
        'attachment',
        36,
        ['Macro-capable attachment', '支持宏的附件'],
        [
          'Office file metadata indicates a format that can run macros.',
          'Office 文件的元数据表明该格式允许执行宏。',
        ],
      )
    if (kind === 'markup')
      add(
        'file.markup',
        'attachment',
        27,
        ['Active document attachment', '含活动内容的文档附件'],
        [
          'An HTML or SVG document can present interactive content. It was not rendered.',
          'HTML 或 SVG 文件可能呈现交互内容，此处未渲染。',
        ],
      )
    if (kind === 'archive')
      add(
        'file.archive',
        'attachment',
        8,
        ['Archive contents not inspected', '压缩包内容未检查'],
        ['Only the outer file was examined.', '只检查了外层文件的元数据。'],
      )
  }
  if (images.length > 3) imageLimit = true
  for (const bytes of images.slice(0, 3)) {
    try {
      const read = await readQr(bytes)
      if (read.found) {
        qrCount++
        if (read.url) body.links.push({ url: read.url, source: 'qr', shown: '' })
        else flags.add('nonWebQr')
      }
    } catch {
      imageLimit = true
    }
  }
  const links: LinkProof[] = []
  let other = false
  for (const target of body.links) {
    const { url, source, shown } = target
    const report = await scanUrl(url, policy, source === 'qr' ? 'qr' : 'link', false)
    endpoints.push(
      endpoint(source === 'qr' ? 'qr' : 'target', report.host),
      ...report.endpoints.filter((e) => e.role === 'redirect'),
    )
    if (shown) endpoints.push(endpoint('label', shown))
    if (sender && !related(sender, report.host)) other = true
    const differs = shown && !related(shown, report.host)
    if (differs)
      add(
        'mail.mask',
        'identity',
        44,
        ['Link text and destination differ', '链接文字和实际去向不一致'],
        [
          'A link reads ' + shown + ' but goes to ' + report.host + '.',
          '链接显示 ' + shown + '，实际前往 ' + report.host + '。',
        ],
      )
    if (report.score > 0)
      add(
        'mail.destination',
        'address',
        report.score,
        ['Highest-risk destination', '风险最高的目标网址'],
        [
          report.host + ' contributes the highest link score. Only one destination contributes points.',
          '目标 ' + report.host + ' 的链接风险分最高。只计入最高的一条，避免重复累计。',
        ],
      )
    links.push({
      host: report.host,
      shown,
      source,
      score: report.score,
      scheme: report.address!.scheme,
      findings: report.findings,
      redirects: report.address!.destinations,
    })
  }
  if (other && cues.action && (cues.urgency || failed('dmarc') || flags.has('label')))
    add(
      'mail.cross',
      'identity',
      14,
      ['Request leads away from the sender', '操作要求指向发件域之外'],
      [
        'An action request and other warning signs appear alongside an off-site destination.',
        '存在其他异常时，邮件还要求操作并指向发件域之外。',
      ],
    )
  if (qrCount && (cues.urgency || cues.action))
    add(
      'mail.qr',
      'message',
      12,
      ['QR code paired with an instruction', '操作指令伴随二维码'],
      [
        'The request includes a QR code. Check the decoded host before using another device.',
        '邮件要求执行操作并附带二维码，请先核对解析出的域名。',
      ],
    )
  limited ||= attachmentLimit || imageLimit
  const proof: MailProof = {
    sender,
    reply,
    bounce,
    trace,
    receivedClaims: count,
    auth,
    files,
    links: links.sort((a, b) => b.score - a.score),
    flags: [...flags],
    limited,
    headers,
    inlineImages: images.length,
    qrCount,
  }
  return result({
    channel: 'email',
    host: sender || '',
    policyRevision: policy.revision,
    findings,
    endpoints,
    mail: proof,
    checks: {
      content: body.limited ? 'partial' : 'ok',
      auth:
        !headers || !Object.values(auth).some((a) => a.length)
          ? 'missing'
          : Object.values(auth).some((a) => !a.length) || flags.has('conflict')
            ? 'partial'
            : 'ok',
      links: body.limited ? 'partial' : 'ok',
      attachment: !files.length ? 'skip' : attachmentLimit ? 'partial' : 'ok',
      qr: !images.length ? 'skip' : imageLimit ? 'partial' : 'ok',
    },
  })
}
