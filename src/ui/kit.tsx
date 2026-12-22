import {
  AlertTriangle,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleMinus,
  Globe2,
  Layers3,
  Link2,
  Mail,
  Moon,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-preact'
import { type ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { Band, Channel, Coverage, InputMode, Report, Role, Check as Test } from '../shared/schema'
import { useScope, type T } from './context'

export const channelIcons = { link: Link2, page: Globe2, email: Mail, qr: QrCode, batch: Layers3 }
export const bandIcons = { low: ShieldCheck, review: AlertTriangle, high: ShieldAlert }
export function channelName(key: Channel | InputMode, t: T) {
  return {
    page: t('Page', '网页'),
    link: t('URL', '网址'),
    email: t('Email', '邮件'),
    qr: t('QR code', '二维码'),
    batch: t('Batch', '批量'),
  }[key]
}
export function bandName(band: Band, t: T) {
  return {
    low: t('Low risk', '低风险'),
    review: t('Needs review', '需要核实'),
    high: t('High risk', '高风险'),
  }[band]
}
export function roleName(role: Role, t: T) {
  return {
    origin: t('Source', '当前地址'),
    target: t('Destination', '链接目标'),
    label: t('Displayed', '显示地址'),
    action: t('Form target', '表单去向'),
    sender: t('Sender', '发件域'),
    reply: t('Replies', '回复域'),
    return: t('Return path', '退信域'),
    redirect: t('Redirect', '跳转目标'),
    qr: t('QR target', '二维码目标'),
  }[role]
}
export function dateText(epoch: number, zh: boolean, full = false) {
  return new Date(epoch).toLocaleString(zh ? 'zh-CN' : 'en-GB', {
    ...(full ? { month: 'short', day: 'numeric' } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function checkName(key: Test, t: T) {
  return {
    url: t('URL structure', '网址结构'),
    content: t('Content', '内容检查'),
    auth: t('Authentication headers', '邮件认证头'),
    links: t('Link targets', '链接目标'),
    attachment: t('Attachment metadata', '附件元数据'),
    qr: t('QR decoding', '二维码解析'),
    ml: t('Host classifier', '域名分类器'),
    domain: t('Registration date', '注册日期'),
    source: t('Historical fingerprints', '历史指纹'),
  }[key]
}
export function coverageName(key: Coverage, t: T) {
  return {
    ok: t('Checked', '已检查'),
    partial: t('Partial', '部分检查'),
    missing: t('Unavailable', '信息缺失'),
    skip: t('Not run', '未执行'),
  }[key]
}
export const coverageIcons = { ok: CircleCheck, partial: CircleAlert, missing: CircleHelp, skip: CircleMinus }
export function actionText(report: Report, t: T) {
  const evidence = report.findings
  const hit = (key: string) => evidence.some((x) => x.id.startsWith(key))
  if (report.band === 'high') {
    if (hit('file.'))
      return t(
        'Do not open the attachment. Verify the sender independently and report the message.',
        '不要打开附件。请通过其他渠道核实发件人，并报告可疑邮件。',
      )
    if (report.channel === 'email')
      return t(
        'Do not reply or follow the links. Contact the sender using an address you already trust.',
        '不要回复或打开链接。请使用已知的联系方式向发件人核实。',
      )
    if (report.channel === 'qr')
      return t(
        'Do not visit the decoded destination. Ask for the original address through another channel.',
        '不要访问二维码指向的目标，请通过独立渠道取得原始地址。',
      )
    return t(
      'Do not enter credentials. Use a saved bookmark or open the official app separately.',
      '请勿输入密码或验证码。建议使用已有书签，或单独打开官方应用。',
    )
  }
  if (report.band === 'review')
    return t(
      'Verify the actual destination before sharing information. Use a trusted contact or a saved bookmark.',
      '提供个人信息前，请先通过可信联系人或已有书签核实实际去向。',
    )
  if (report.channel === 'email' && report.checks.auth !== 'ok')
    return t(
      'Few warning signs in the supplied content. Import the original .eml for a fuller header check.',
      '已提供的内容中异常较少。可导入原始 .eml 邮件，补充邮件头检查。',
    )
  if (report.checks.content === 'partial')
    return t(
      'Few signals in the accessible content. Some elements could not be checked.',
      '可读取的内容中异常较少，仍有部分元素无法检查。',
    )
  return t(
    'Few warning signs were found. Check the domain before entering sensitive information.',
    '未发现明显风险。输入敏感信息前，仍请核对域名。',
  )
}
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span class={'brand' + (compact ? ' compact' : '')}>
      <img src="icon128.png" alt="" width={compact ? 30 : 36} height={compact ? 30 : 36} />
      <span>
        Phish<span>Scope</span>
      </span>
    </span>
  )
}
export function IconButton({
  label,
  icon: Icon,
  onClick,
  disabled = false,
  active = false,
  className = '',
}: {
  label: string
  icon: LucideIcon
  onClick: (e: MouseEvent) => void
  disabled?: boolean
  active?: boolean
  className?: string
}) {
  return (
    <button
      title={label}
      aria-label={label}
      class={'icon-button ' + className + (active ? ' selected' : '')}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={18} />
    </button>
  )
}
export function LangButton() {
  const { t, zh, update } = useScope()
  return (
    <button
      class="language"
      aria-label={t('切换至中文', 'Switch to English')}
      title={t('切换至中文', 'Switch to English')}
      onClick={() => update({ language: zh ? 'en' : 'zh' })}
    >
      {zh ? 'EN' : '中'}
    </button>
  )
}
export function ThemeButton() {
  const { t, prefs, update } = useScope()
  const dark =
    prefs.theme === 'dark' || (prefs.theme === 'system' && matchMedia('(prefers-color-scheme:dark)').matches)
  return (
    <IconButton
      label={dark ? t('Use light mode', '切换浅色模式') : t('Use dark mode', '切换深色模式')}
      icon={dark ? Sun : Moon}
      onClick={() => update({ theme: dark ? 'light' : 'dark' })}
    />
  )
}
export function Switch({
  checked,
  label,
  onChange,
  disabled = false,
}: {
  checked: boolean
  label: string
  onChange: () => void
  disabled?: boolean
}) {
  return (
    <button
      role="switch"
      type="button"
      disabled={disabled}
      aria-checked={checked}
      aria-label={label}
      class={'switch' + (checked ? ' on' : '')}
      onClick={onChange}
    >
      <span />
    </button>
  )
}
export function Badge({ band, score }: { band: Band; score?: number }) {
  const { t } = useScope()
  return (
    <span class={'badge ' + band}>
      <i />
      {bandName(band, t)}
      {score !== undefined && <b>{score}</b>}
    </span>
  )
}
export function Empty({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  title: string
  text?: string
  children?: ComponentChildren
}) {
  return (
    <div class="empty">
      <span class="box-icon">
        <Icon size={27} />
      </span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {children}
    </div>
  )
}
export function Section({
  icon: Icon,
  title,
  extra,
  children,
  className = '',
}: {
  icon?: LucideIcon
  title: string
  extra?: ComponentChildren
  children: ComponentChildren
  className?: string
}) {
  return (
    <section class={'panel ' + className}>
      <div class="section-title">
        <h2>
          {Icon && <Icon size={19} />}
          {title}
        </h2>
        {extra}
      </div>
      {children}
    </section>
  )
}
export function Heading({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ComponentChildren
}) {
  return (
    <div class="heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div class="button-row">{children}</div>}
    </div>
  )
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ComponentChildren
  close: () => void
}) {
  const { t } = useScope()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div class="modal-inner">
        <div class="section-title">
          <h2>{title}</h2>
          <IconButton icon={X} label={t('Close', '关闭')} onClick={close} />
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Facts({ data }: { data: ([string, ComponentChildren] | false | undefined)[] }) {
  return (
    <dl class="facts">
      {data.map(
        (row) =>
          row && (
            <div key={row[0]}>
              <dt>{row[0]}</dt>
              <dd>{row[1]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}

export function RiskDial({ score, small = false }: { score: number; small?: boolean }) {
  const { t } = useScope()
  const x = 130,
    y = 123
  const point = (n: number, r: number) => {
    const angle = ((144 + n * 2.52) * Math.PI) / 180
    return [x + r * Math.cos(angle), y + r * Math.sin(angle)]
  }
  const color = (percent: number) => (percent < 30 ? '#12AB87' : percent < 65 ? '#E9A024' : '#ED5468')
  const path = (a: number, b: number, r: number) =>
    'M' +
    point(a, r).join(' ') +
    ' A ' +
    r +
    ' ' +
    r +
    ' 0 ' +
    (b - a > 71 ? 1 : 0) +
    ' 1 ' +
    point(b, r).join(' ')
  const [cx, cy] = point(score, 101)
  return (
    <svg
      class={'dial' + (small ? ' small' : '')}
      viewBox="0 0 260 205"
      role="img"
      aria-label={t('Risk score ', '风险分 ') + score + ' / 100'}
    >
      <path d={path(0, 100, 101)} fill="none" stroke="var(--line)" stroke-width="12" stroke-linecap="round" />
      {Array.from({ length: 50 }, (_, i) => (
        <path
          key={i}
          d={path(i * 2 + 0.25, i * 2 + 1.75, 101)}
          stroke={color(i * 2)}
          stroke-opacity={i * 2 <= score ? 1 : 0.32}
          fill="none"
          stroke-width="12"
          stroke-linecap="butt"
        />
      ))}
      {Array.from({ length: 21 }, (_, i) => {
        const a = point(i * 5, 86),
          b = point(i * 5, i % 5 === 0 ? 78 : 82)
        return (
          <line
            key={i}
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            stroke="var(--faint)"
            stroke-width="1.5"
            opacity=".64"
          />
        )
      })}
      <circle cx={cx} cy={cy} r="15" fill={color(score)} opacity=".16" />
      <circle cx={cx} cy={cy} r="9" fill={color(score)} stroke="var(--card)" stroke-width="4" />
      <text x={x} y="133" class="dial-value" text-anchor="middle" fill="var(--ink)">
        {score}
      </text>
      <text x={x} y="159" class="dial-caption" text-anchor="middle" fill="var(--muted)">
        {t('RISK / 100', '风险分 / 100')}
      </text>
      <text x="41" y="204" class="dial-end" text-anchor="middle" fill="var(--dim)">
        0
      </text>
      <text x="216" y="204" class="dial-end" text-anchor="middle" fill="var(--dim)">
        100
      </text>
    </svg>
  )
}
export function RadarArtwork({ small = false }: { small?: boolean }) {
  return (
    <svg viewBox="0 0 500 340" class={'radar-art' + (small ? ' mini' : '')} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sweep" x1="0" x2="1" y1=".88" y2=".2">
          <stop stop-color="#71ebff" stop-opacity="0" />
          <stop offset="1" stop-color="#74f7ff" stop-opacity=".65" />
        </linearGradient>
        <linearGradient id="shieldglass" x1=".1" y1="0" x2=".84" y2=".9">
          <stop stop-color="#dfe9ff" stop-opacity=".95" />
          <stop offset=".3" stop-color="#a5b9ff" stop-opacity=".75" />
          <stop offset="1" stop-color="#4a71ee" stop-opacity=".48" />
        </linearGradient>
        <linearGradient id="edgelight" x1="0" y1="0" x2="1" y2=".95">
          <stop stop-color="#fff" />
          <stop offset="1" stop-color="#8fb7ff" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stop-color="#75d9ff" stop-opacity=".48" />
          <stop offset=".8" stop-color="#548bff" stop-opacity=".1" />
          <stop offset="1" stop-color="#4268fa" stop-opacity="0" />
        </radialGradient>
        <pattern id="stars" patternUnits="userSpaceOnUse" width="25" height="25">
          <circle cx="1" cy="1" r=".9" fill="#d2e2ff" opacity=".45" />
        </pattern>
        <filter id="blur">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <rect width="500" height="340" fill="url(#stars)" />
      <g transform="translate(280 165)">
        <circle r={205} fill="url(#glow)" />
        {[47, 78, 111, 146, 190, 239].map((r, i) => (
          <circle
            key={r}
            r={r}
            stroke="#bbdaff"
            stroke-width={i === 2 ? 1.2 : 1}
            opacity={i === 2 ? 0.43 : 0.23}
            stroke-dasharray={i === 3 ? '2 6' : undefined}
          />
        ))}
        <path d="M-240 0H240M0 -210V180M-155 -155L155 155M-170 170L170 -170" stroke="#C0D7FF" opacity=".16" />
        {Array.from({ length: 72 }, (_, n) => (
          <path
            key={n}
            d={n % 6 === 0 ? 'M0 -117V-125' : 'M0 -118V-121'}
            transform={'rotate(' + n * 5 + ')'}
            stroke="#b5dcff"
            stroke-width={n % 6 === 0 ? 1.5 : 1}
            opacity=".48"
          />
        ))}
        <g class="radar-sweep">
          <path d="M0 0L-22 -144A146 146 0 0 1 131 -64Z" fill="url(#sweep)" opacity=".72" />
          <path d="M0 0 L154 -75" stroke="#98ffff" stroke-width="1.7" />
        </g>
        {[
          [129, -64, 4],
          [-132, -56, 3],
          [-83, 74, 5],
          [77, 18, 3],
          [48, -101, 2],
          [-170, 8, 2],
          [133, 62, 4],
          [-94, -115, 3],
        ].map(([a, b, r], i) => (
          <g key={i} transform={'translate(' + a + ' ' + b + ')'}>
            <circle r={r * 2.3} stroke="#99f5ed" opacity=".34" />
            <circle r={r} fill={i === 2 ? '#ffcd86' : '#93fbf5'} />
          </g>
        ))}
        <path
          d="M0 -50Q17 -35 44 -30V1Q43 32 0 55Q-43 32 -44 1V-30Q-17 -35 0 -50Z"
          fill="#5bd8ff"
          filter="url(#blur)"
        />
        <path
          d="M0 -48Q17 -34 43 -29V0Q42 31 0 54Q-42 31 -43 0V-29Q-17 -34 0 -48Z"
          stroke="url(#edgelight)"
          stroke-width="1.75"
          fill="url(#shieldglass)"
        />
        <path
          d="M-17 0L-4 13L20 -13"
          stroke="#fff"
          stroke-width="7.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
    </svg>
  )
}
