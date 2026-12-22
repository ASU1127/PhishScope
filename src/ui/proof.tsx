import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  ChevronDown,
  CircleCheck,
  Cpu,
  FileSearch,
  Fingerprint,
  Globe2,
  Info,
  KeyRound,
  Link,
  LockKeyhole,
  Mail,
  Paperclip,
  QrCode,
  Route,
  ScanEye,
  ShieldAlert,
} from 'lucide-preact'
import { useState } from 'preact/hooks'
import { related } from '../engine/domain'
import type { Finding, MailProof, ModelTrace, PageProof, Report, Route as RouteInfo } from '../shared/schema'
import { aggregate, bandFor } from '../shared/schema'
import { useScope, type T } from './context'
import { Badge, Facts, Section } from './kit'
import { ScoreExperiment } from './score-experiment'

const categoryIcons = {
  address: Link,
  identity: Fingerprint,
  credentials: KeyRound,
  message: Mail,
  attachment: Paperclip,
  policy: ShieldAlert,
  model: BrainCircuit,
}
export function Evidence({ items, compact = false }: { items: Finding[]; compact?: boolean }) {
  const { t } = useScope()
  return (
    <div class={'findings' + (compact ? ' compact' : '')}>
      {items.map((item, i) => {
        const Icon = categoryIcons[item.category]
        return (
          <details key={item.id} open={i === 0 && !compact}>
            <summary>
              <span
                class={'hit-icon ' + (item.points >= 40 ? 'high' : item.points >= 17 ? 'review' : 'neutral')}
              >
                <Icon size={17} />
              </span>
              <strong>{t(...item.title)}</strong>
              <b class={'points ' + (item.points >= 40 ? 'high' : item.points >= 17 ? 'review' : 'neutral')}>
                +{item.points}
              </b>
              <ChevronDown class="chev" size={16} />
            </summary>
            <div class="reason">
              <p>{t(...item.reason)}</p>
              <code>{item.id}</code>
            </div>
          </details>
        )
      })}
    </div>
  )
}
export function EvidencePanel({ report: r }: { report: Report }) {
  const { t } = useScope()
  const { total: sum } = aggregate(r.findings)
  const [trial, preview] = useState(false)
  return (
    <Section
      title={t('Risk evidence', '风险证据')}
      extra={
        <>
          <span class="count">{r.findings.length}</span>
          {r.findings.length > 0 && (
            <button class="text-button experiment" onClick={() => preview(true)}>
              {t('Explore score', '试算分数')}
              <ArrowUpRight size={14} />
            </button>
          )}
        </>
      }
      className="evidence"
    >
      {trial && <ScoreExperiment report={r} close={() => preview(false)} />}
      {r.findings.length ? (
        <>
          <Evidence items={r.findings} />
          <div class="fine-print">
            <Info size={14} />
            {sum > 100
              ? t(
                  'Signals total ' + sum + ' points. The score is capped at 100.',
                  '各项合计 ' + sum + ' 分，风险分上限为 100。',
                )
              : t(
                  'Points add up to a risk score. This is not a probability.',
                  '风险分为各项证据加分之和，不代表钓鱼概率。',
                )}
          </div>
        </>
      ) : (
        <div class="clear-evidence">
          <CircleCheck size={20} />
          <div>
            <b>{t('No scoring rules triggered', '没有触发计分规则')}</b>
            <p>
              {t(
                'This conclusion covers only the available evidence. New or concealed threats may be missed.',
                '结论仅覆盖可见证据，尚未出现或被隐藏的威胁可能漏检。',
              )}
            </p>
          </div>
        </div>
      )}
    </Section>
  )
}
function Flow({ from, to, label, warn }: { from: string; to: string; label: string; warn?: boolean }) {
  return (
    <div class={'flow' + (warn ? ' warning' : '')}>
      <small>{label}</small>
      <div>
        <code>{from}</code>
        <ArrowRight size={15} />
        <code>{to}</code>
      </div>
    </div>
  )
}

export function AddressPanel({ route: r }: { route: RouteInfo }) {
  const { t } = useScope()
  return (
    <Section
      title={t('Address anatomy', '网址结构')}
      icon={Globe2}
      extra={<span class={'tag ' + (r.scheme === 'https' ? 'low' : 'review')}>{r.scheme.toUpperCase()}</span>}
    >
      <div class="host-break">
        <span>{r.scheme}://</span>
        {r.subdomain && <span>{r.subdomain}.</span>}
        <b>{r.site}</b>
      </div>
      <div class="fine-print">
        <Info size={14} />
        {r.ip
          ? t('The destination is an IP address.', '当前目标为 IP 地址。')
          : r.privateSuffix
            ? t('The highlighted site uses a private hosting suffix.', '高亮站点使用私有托管后缀。')
            : t(
                'The highlighted part is the site boundary. Paths and query values are omitted.',
                '高亮部分为识别的站点边界。路径和参数值已省略。',
              )}
      </div>
      <div class="stat-strip">
        {[
          [r.length, t('Characters', '字符')],
          [r.punctuation, t('Symbols', '特殊符号')],
          [r.parameters, t('Parameters', '参数')],
          [r.levels, t('Subdomains', '子域层数')],
        ].map(([value, label]) => (
          <div key={label}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <Facts
        data={[
          [t('Port', '端口'), r.port],
          [t('Encoded sequences', '编码片段'), String(r.encodings)],
          [
            t('Internationalized', '国际化域名'),
            r.unicode ? t('Yes · shown as ASCII', '是 · 已显示 ASCII 形式') : t('No', '否'),
          ],
        ]}
      />
      {r.destinations.map((host) => (
        <Flow
          key={host}
          label={t('Embedded destination · not followed', '内嵌目标 · 未实际访问')}
          from={r.host}
          to={host}
          warn={!related(host, r.host)}
        />
      ))}
    </Section>
  )
}
export function PagePanel({ page: p, host }: { page: PageProof; host: string }) {
  const { t } = useScope()
  const fields = {
    otp: t('One-time code', '一次性验证码'),
    card: t('Card', '银行卡'),
    password: t('Password', '密码'),
  }
  const relation = {
    same: t('Same origin', '同源'),
    sibling: t('Same site', '同站不同源'),
    external: t('Other site', '跨站'),
    unknown: t('Unknown', '未知去向'),
  }
  return (
    <Section title={t('Page inspection', '页面结构')} icon={ScanEye}>
      <div class="stat-strip">
        {[
          [p.forms, t('Forms', '表单')],
          [p.passwords, t('Passwords', '密码框')],
          [p.otps, t('Codes', '验证码框')],
          [p.cards, t('Cards', '卡片字段')],
        ].map(([value, label]) => (
          <div key={label}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      {p.actions.map((action, i) => (
        <Flow
          key={i}
          label={fields[action.kind] + ' · ' + action.method + ' · ' + relation[action.relation]}
          from={host}
          to={
            action.method === 'DIALOG'
              ? t('Dialog only', '仅对话框')
              : action.host
                ? action.scheme + '://' + action.host
                : t('Unknown', '未知')
          }
          warn={
            action.method !== 'DIALOG' &&
            (action.relation === 'external' || action.scheme !== 'https' || action.method === 'GET')
          }
        />
      ))}
      {p.mismatch && (
        <Flow
          label={t('Link text → destination', '链接文字 → 实际目标')}
          from={p.mismatch.shown}
          to={p.mismatch.actual}
          warn
        />
      )}
      <Facts
        data={[
          [t('Links checked', '已检查链接'), p.links],
          [t('Frames checked', '可访问框架'), p.frames - p.frameGaps + ' / ' + p.frames],
          [t('Open shadow roots', '开放的 Shadow DOM'), p.shadowRoots],
          [
            t('Identity in headings', '标题品牌'),
            p.brands.length
              ? p.brands.map((x) => (
                  <span key={x.name} class={'tag ' + (x.aligned ? 'low' : 'review')}>
                    {x.name} · {x.aligned ? t('Match', '匹配') : t('Check', '待核实')}
                  </span>
                ))
              : t('None detected', '未识别'),
          ],
          !!p.unbound && [t('Fields without forms', '未绑定表单的输入框'), p.unbound],
        ]}
      />
      <p class="fine-print">
        <LockKeyhole size={14} />
        {t(
          'Declared targets only. Input values are never read. Scripts and closed components may behave differently.',
          '只检查声明的目标，不读取输入值。脚本或封闭组件的实际行为可能不同。',
        )}
      </p>
      {(p.frameGaps > 0 || p.limited) && (
        <p class="note warning">
          {t(
            'Some frames or elements were inaccessible or beyond the scan limit.',
            '部分框架或元素无法访问，或已超过检查上限。',
          )}
        </p>
      )}
    </Section>
  )
}
const fileNames = (t: T): Record<string, string> => ({
  disguised: t('Disguised', '类型伪装'),
  executable: t('Executable', '可执行'),
  macro: t('Macro-capable', '支持宏'),
  markup: t('Active document', '活动文档'),
  archive: t('Archive', '压缩包'),
  nested: t('Nested message', '嵌套邮件'),
  image: t('Image', '图片'),
  other: t('Other', '其他'),
})

export function MailPanels({ mail: m }: { mail: MailProof }) {
  const { t } = useScope()
  const authDefs = {
    spf: t('Sending server', '发送服务器'),
    dkim: t('Signature', '邮件签名'),
    dmarc: t('Alignment', '身份对齐'),
  }
  const unknown = t('Not supplied', '未提供')
  const names = fileNames(t)
  return (
    <>
      <Section title={t('Message identity', '邮件身份')} icon={Mail}>
        <Facts
          data={[
            [t('From', '发件域'), m.sender || unknown],
            [t('Reply-To', '回复域'), m.reply || unknown],
            [t('Return-Path', '退信域'), m.bounce || unknown],
            [t('Received headers', '收到的路由记录'), m.trace],
            [t('Authentication-Results', '认证结果头'), m.receivedClaims],
          ]}
        />
        <div class="auth-grid">
          {(['spf', 'dkim', 'dmarc'] as const).map((key) => (
            <div key={key}>
              <b>{key.toUpperCase()}</b>
              <small>{authDefs[key]}</small>
              {m.auth[key].length ? (
                m.auth[key].map((value) => (
                  <span
                    key={value}
                    class={'tag ' + (value === 'pass' ? 'low' : value.endsWith('fail') ? 'high' : 'review')}
                  >
                    {value}
                  </span>
                ))
              ) : (
                <span class="tag neutral">{t('Missing', '缺失')}</span>
              )}
            </div>
          ))}
        </div>
        <p class="fine-print">
          <Info size={14} />
          {!m.headers
            ? t(
                'Message body only. Import an .eml for header inspection.',
                '仅检查了正文。请导入 .eml 文件以检查邮件头。',
              )
            : t(
                'These are claims in the supplied headers. PhishScope does not re-verify signatures or DNS records.',
                '结果来自所提供的邮件头，插件没有重新验证签名或 DNS 记录。',
              )}
        </p>
        {m.flags.includes('conflict') && (
          <p class="note warning">
            {t(
              'Mixed authentication results. Inspect the trusted receiver’s original headers.',
              '存在相互冲突的结果，请复核收件服务器提供的原始邮件头。',
            )}
          </p>
        )}
      </Section>
      <Section
        title={t('Destinations', '邮件中的目标')}
        icon={Route}
        extra={<span class="count">{m.links.length}</span>}
      >
        {!m.links.length && (
          <p class="muted">{t('No readable web targets were extracted.', '未提取到可解析的网址。')}</p>
        )}
        {m.links.map((link, index) => {
          const mismatch = link.shown && !related(link.shown, link.host)
          const Source = link.source === 'qr' ? QrCode : Link
          return (
            <details class="link-proof" key={index} open={index === 0 && Boolean(mismatch)}>
              <summary>
                <Source size={17} />
                <span>
                  <b>{link.host}</b>
                  <small>
                    {link.source === 'qr'
                      ? t('Embedded QR', '内嵌二维码')
                      : link.source === 'html'
                        ? 'HTML'
                        : t('Plain text', '纯文本')}{' '}
                    · {link.scheme.toUpperCase()}
                    {mismatch ? ' · ' + t('Mismatch', '文字伪装') : ''}
                  </small>
                </span>
                <Badge band={bandFor(link.score)} score={link.score} />
                <ChevronDown class="chev" size={15} />
              </summary>
              <div class="link-body">
                {link.shown && (
                  <Flow
                    label={t('Displayed → actual', '显示地址 → 真实去向')}
                    from={link.shown}
                    to={link.host}
                    warn={!!mismatch}
                  />
                )}
                {link.redirects.map((host) => (
                  <Flow key={host} label={t('Embedded redirect', '内嵌跳转')} from={link.host} to={host} />
                ))}
                {link.findings.length ? (
                  <Evidence compact items={link.findings} />
                ) : (
                  <p class="muted">
                    {t(
                      'No URL-only signals. Context is scored separately.',
                      '单独检查该网址未发现异常。邮件上下文另行计分。',
                    )}
                  </p>
                )}
              </div>
            </details>
          )
        })}
        <p class="fine-print">
          <Info size={14} />
          {t(
            'Scores here cover each URL alone. Display mismatches and sender identity count toward the message score. No links were opened.',
            '这里仅显示网址本身的分数。文字伪装和发件人身份计入邮件总分。未打开任何链接。',
          )}
        </p>
        {(m.flags.includes('remote') || m.flags.includes('nonWebQr')) && (
          <p class="note">
            {t(
              'Remote images were not loaded. Non-web QR payloads are ignored.',
              '未加载远程图片，非网页二维码内容已忽略。',
            )}
          </p>
        )}
      </Section>
      {(m.files.length > 0 || m.inlineImages > 0) && (
        <Section title={t('Attachment metadata', '附件元数据')} icon={Paperclip}>
          <Facts
            data={[
              [t('Images', '本地图片'), m.inlineImages],
              [t('Codes found', '检出的二维码'), m.qrCount],
            ]}
          />
          {m.files.map((f, i) => (
            <details class="file-proof" key={i}>
              <summary>
                <FileSearch size={17} />
                <b>{f.extension ? '.' + f.extension : t('No extension', '无扩展名')}</b>
                <span>{names[f.kind]}</span>
                <small>{(f.size / 1024).toFixed(1)} KB</small>
                <ChevronDown class="chev" size={16} />
              </summary>
              <div class="note">
                SHA-256 <code>{f.sha256}</code>
              </div>
            </details>
          ))}
          <p class="fine-print">
            <Fingerprint size={14} />
            {t(
              'Attachment metadata and hashes only, plus up to three local QR images. Files were not run or unpacked.',
              '检查附件元数据和指纹，并尝试解析最多三张本地图片中的二维码。未运行文件或解压。',
            )}
          </p>
        </Section>
      )}
      {m.limited && (
        <p class="note warning">
          {t(
            'Some message parts could not be fully inspected. Review large attachments and unsupported content separately.',
            '部分邮件内容未能完整检查，请单独核实较大附件和不支持的内容。',
          )}
        </p>
      )}
    </>
  )
}
const featureLabels = (t: T): Record<string, string> => ({
  labelLength: t('Label length', '站点名称长度'),
  digits: t('Digit share', '数字占比'),
  dashes: t('Hyphens', '连字符数量'),
  distinct: t('Distinct characters', '不同字符占比'),
  entropy: t('Character entropy', '字符熵'),
  privateSuffix: t('Private hosting', '私有托管后缀'),
  digitRun: t('Digit run', '连续数字长度'),
  consonantRun: t('Consonant run', '连续辅音长度'),
  transitions: t('Letter/digit switches', '字母数字切换'),
  vowels: t('Vowel share', '元音占比'),
  suffixLength: t('Suffix length', '后缀长度'),
  gramMean: t('Spelling · average', '三字符组合均值'),
  gramMax: t('Spelling · maximum', '三字符组合最大值'),
  digitPrefix: t('Starts with a digit', '数字开头'),
  nonAscii: t('IDN notation', '国际化域名'),
  longestWord: t('Longest letter run', '连续字母长度'),
  gramMin: t('Spelling · minimum', '三字符组合最小值'),
  numberOfLabels: t('Suffix depth', '后缀层数'),
  intentWord: t('Account terms', '账户相关词'),
})
export function ModelPanel({ model: m }: { model: ModelTrace }) {
  const { t, navigate } = useScope()
  const labels = featureLabels(t)
  return (
    <Section
      title={t('Host model', '域名模型')}
      icon={Cpu}
      extra={
        <button class="text-button" onClick={() => navigate('lab')}>
          {t('Evaluate', '模型评估')}
          <ArrowUpRight size={14} />
        </button>
      }
    >
      <div class="model-head">
        <strong>{m.output.toFixed(3)}</strong>
        <span class={'tag ' + (m.output >= m.limit ? 'review' : 'neutral')}>
          {m.output >= m.limit ? t('Flagged · +17', '触发 · +17') : t('Below threshold', '未达阈值')}
        </span>
      </div>
      <svg class="model-bar" viewBox="0 0 300 15" preserveAspectRatio="none" aria-hidden="true">
        <rect x="0" y="4" width="300" height="7" rx="3" fill="var(--line)" />
        <rect x="0" y="4" width={m.output * 300} height="7" rx="3" fill="var(--accent)" />
        <path d={'M' + m.limit * 300 + ' 0v15'} stroke="var(--ink)" stroke-width="2" />
      </svg>
      <p class="muted">
        {t('Operating threshold', '分类阈值')} {m.limit.toFixed(2)} · {t('68 trees', '68 棵树')}
      </p>
      {m.influences.length > 0 && (
        <>
          <Facts
            data={m.influences.map((v) => [
              labels[v.name] || v.name,
              <code class={v.delta > 0 ? 'positive' : 'negative'}>
                {v.delta > 0 ? '+' : ''}
                {v.delta.toFixed(3)}
              </code>,
            ])}
          />
          <p class="fine-print">
            <Info size={14} />
            {t(
              'Each change compares the model output with a single feature reset to its training median. Effects are not additive.',
              '逐项替换为训练集的中位数，显示原输出与替换后输出的差值。各项影响不能相加。',
            )}
          </p>
        </>
      )}
    </Section>
  )
}
