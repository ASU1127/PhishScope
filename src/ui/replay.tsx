import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle,
  CirclePlay,
  Download,
  FileDown,
  Globe2,
  LoaderCircle,
  Mail,
  Network,
  QrCode,
  RefreshCw,
  ScanEye,
  ShieldCheck,
} from 'lucide-preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { entry } from '../engine/records'
import { scanPolicy, send } from '../shared/messages'
import { goodUrl, incidentUrl } from '../shared/samples'
import { type RecordItem } from '../shared/schema'
import { exportRecords, simulatedPage, work } from './actions'
import { copyError, useScope } from './context'
import { Badge, Empty, Facts, Heading, Section, actionText } from './kit'
import { Evidence } from './proof'

export function Replay() {
  const { prefs, t, navigate, remember, complain, refresh } = useScope()
  const [clean, control] = useState(false)
  const [active, select] = useState(0)
  const [items, set] = useState<RecordItem[]>([])
  const [busy, running] = useState(false)
  const [error, fail] = useState('')
  const ctrl = useRef<AbortController>()
  useEffect(() => () => ctrl.current?.abort(), [])
  const scenarios = [
    {
      icon: Mail,
      title: t('Message', '邮件'),
      desc: t('Sender and link analysis', '发件人与链接核验'),
      label: t('Message preview', '邮件预览'),
      file: clean ? 'control.eml' : 'incident.eml',
    },
    {
      icon: QrCode,
      title: t('QR code', '二维码'),
      desc: t('Offline decoding', '离线解析去向'),
      label: t('QR image', '二维码图片'),
      file: clean ? 'control.png' : 'example.png',
    },
    {
      icon: Globe2,
      title: t('Page', '网页'),
      desc: t('Credential destination', '凭据提交方向'),
      label: t('Simulated structure', '网页结构'),
      file: '',
    },
  ]
  const item = items[active],
    r = item?.report
  const run = async () => {
    if (busy) return
    const abort = new AbortController()
    ctrl.current = abort
    running(true)
    fail('')
    set([])
    select(0)
    const policy = scanPolicy(prefs)
    const earned: RecordItem[] = []
    try {
      for (let index = 0; index < 3; index++) {
        select(index)
        const path = scenarios[index].file
        const payload = path
          ? new Uint8Array(
              await (await fetch(chrome.runtime.getURL(path), { signal: abort.signal })).arrayBuffer(),
            )
          : null
        const report = await work(
          index === 0
            ? { mode: 'email', payload: payload!, policy }
            : index === 1
              ? { mode: 'qr', payload: payload!, policy }
              : { mode: 'page', payload: simulatedPage(clean), policy },
          undefined,
          abort.signal,
        )
        earned.push(entry({ ...report, demo: true }))
        set([...earned])
      }
      select(0)
    } catch (e) {
      if (!abort.signal.aborted) fail(copyError(e, t))
    } finally {
      running(false)
    }
  }
  const save = async () => {
    running(true)
    try {
      await send({ op: 'group', reports: items.map((it) => it.report) })
      await refresh()
      navigate('case/d/' + (clean ? 'luma.example' : 'verify-portal.example'))
    } catch (e) {
      complain(e)
    } finally {
      running(false)
    }
  }
  const toggle = (v: boolean) => {
    if (v !== clean) {
      control(v)
      set([])
      select(0)
      fail('')
    }
  }
  return (
    <>
      <Heading
        title={t('Incident replay', '事件演示')}
        description={t(
          'Follow a simulated campus notification across three independent scans.',
          '从一封虚构的校园通知出发，串联三次独立检测。',
        )}
      >
        <div class="segments">
          <button
            class={!clean ? 'current' : ''}
            disabled={busy}
            aria-pressed={!clean}
            onClick={() => toggle(false)}
          >
            {t('Suspicious', '可疑样本')}
          </button>
          <button
            class={clean ? 'current' : ''}
            disabled={busy}
            aria-pressed={clean}
            onClick={() => toggle(true)}
          >
            {t('Control', '正常对照')}
          </button>
        </div>
      </Heading>
      <div class="replay-top">
        <div>
          <span class="kicker">
            LUMA CAMPUS <i /> {t('SIMULATION', '模拟事件')}
          </span>
          <h2>
            {clean
              ? t('New library hours', '图书馆开放时间调整')
              : t('An urgent account notice', '一封紧急账户通知')}
          </h2>
          <p>
            {clean
              ? t(
                  'A routine notice links to campus services. Check what changes in the evidence.',
                  '普通公告指向校内服务，观察发件身份、二维码与表单目标的变化。',
                )
              : t(
                  'The message requests verification. Do its sender, QR destination and sign-in page belong together?',
                  '通知要求限时验证身份。发件人、二维码去向和登录页面是否属于同一个站点？',
                )}
          </p>
        </div>
        <button class="primary" disabled={busy} onClick={run}>
          {busy ? (
            <LoaderCircle class="spin" size={18} />
          ) : items.length ? (
            <RefreshCw size={17} />
          ) : (
            <CirclePlay size={19} />
          )}
          {busy
            ? t('Analyzing', '正在检测')
            : items.length
              ? t('Run again', '重新运行')
              : t('Run 3 scans', '运行三项检测')}
        </button>
      </div>
      {error && (
        <p class="input-error" role="alert">
          {error}
        </p>
      )}
      <div class="steps">
        {scenarios.map(({ title, desc, icon: Icon }, i) => (
          <button
            key={i}
            class={'step' + (i === active ? ' selected' : '')}
            onClick={() => select(i)}
            aria-pressed={i === active}
            disabled={busy}
          >
            <span class="step-number">{'0' + (i + 1)}</span>
            <span class="step-name">
              <b>{title}</b>
              <small>{desc}</small>
            </span>
            {items[i] ? (
              <span class={'step-value ' + items[i].report.band}>{items[i].report.score}</span>
            ) : (
              <Icon size={22} />
            )}
          </button>
        ))}
      </div>
      <div class="grid-equal replay-grid">
        <Section
          title={scenarios[active].label}
          icon={scenarios[active].icon}
          extra={
            scenarios[active].file ? (
              <a
                class="text-button"
                href={scenarios[active].file}
                download={'PhishScope-' + scenarios[active].file}
              >
                <FileDown size={15} />
                {t('Sample', '下载样本')}
              </a>
            ) : (
              <span class="tag neutral">DOM</span>
            )
          }
        >
          {active === 0 ? (
            <>
              <Facts
                data={[
                  [t('From', '发件域'), clean ? 'luma.example' : 'student-bulletin.example'],
                  [t('Reply-To', '回复域'), clean ? 'luma.example' : 'verify-portal.example'],
                  [t('Subject', '主题'), clean ? 'New library hours' : 'Account notice'],
                ]}
              />
              <div class="mail-preview">
                <strong>Luma Campus</strong>
                <p>
                  {clean
                    ? t('Campus library hours for this week are listed here.', '本周图书馆开放时间已更新。')
                    : t(
                        'Final notice. Verify your campus account within 2 hours.',
                        '最后通知。请在 2 小时内核验校园账户。',
                      )}
                </p>
                <code>{clean ? 'library.luma.example/hours' : 'id.luma.example'}</code>
                {!clean && (
                  <img width="78" height="78" src="example.png" alt={t('Sample QR code', '模拟二维码')} />
                )}
              </div>
            </>
          ) : active === 1 ? (
            <div class="qr-preview">
              <img width="196" height="196" src={scenarios[1].file} alt={t('Example code', '示例二维码')} />
              <p>
                {r
                  ? r.host
                  : t('Only a reserved .example address is encoded.', '仅包含保留的 .example 域名。')}
              </p>
            </div>
          ) : (
            <>
              <div class="host-break">
                <b>{clean ? goodUrl : incidentUrl}</b>
              </div>
              <Facts
                data={[
                  [t('Heading', '页面标题'), 'Luma Campus'],
                  [
                    t('Requested fields', '表单字段'),
                    clean ? t('Password', '密码') : t('Password + one-time code', '密码 + 一次性验证码'),
                  ],
                  [t('Method', '提交方式'), 'POST'],
                  [t('Target', '提交目标'), clean ? 'id.luma.example' : 'receive.verify-box.example'],
                ]}
              />
              <p class="fine-print">
                <ShieldCheck size={14} />
                {t(
                  'An isolated DOM with disabled fields is analyzed by the real page collector. No credentials or requests are sent.',
                  '使用与真实网页相同的采集器检查隔离的 DOM。表单字段已禁用，不接受输入或提交。',
                )}
              </p>
            </>
          )}
        </Section>
        <Section
          title={t('Scan result', '检测结果')}
          extra={r ? <Badge band={r.band} score={r.score} /> : undefined}
        >
          {r ? (
            <>
              <p class="advice">{actionText(r, t)}</p>
              {r.findings.length ? (
                <Evidence items={r.findings.slice(0, 3)} compact />
              ) : (
                <div class="fine-print">
                  <CheckCircle size={17} />
                  {t('No scoring rules triggered.', '未触发计分规则。')}
                </div>
              )}
              <button class="text-button next-scan" onClick={() => remember(item)}>
                {t('Inspect this result', '查看本次分析')}
                <ArrowUpRight size={16} />
              </button>
            </>
          ) : (
            <Empty
              icon={busy ? LoaderCircle : ScanEye}
              title={busy ? t('Scanning…', '检测中…') : t('Ready for analysis', '等待检测')}
              text={t(
                'Scores and findings come from the same engines used for your own inputs.',
                '运行后由真实检测引擎生成分数和证据。',
              )}
            />
          )}
        </Section>
      </div>
      {items.length === 3 && (
        <div class="case-ready">
          <span class="box-icon link">
            <Network size={23} />
          </span>
          <div>
            <strong>{clean ? 'luma.example' : 'verify-portal.example'}</strong>
            <p>
              {t(
                'Shared by the three scans. Simulated and real records stay separate.',
                '三次检测共同指向的站点。模拟数据与真实记录分开关联。',
              )}
            </p>
          </div>
          <button class="secondary" onClick={() => exportRecords(items)}>
            <Download size={15} />
            JSON
          </button>
          {prefs.keepHistory ? (
            <button class="primary" disabled={busy} onClick={save}>
              {t('Save & connect', '保存并关联调查')}
              <ArrowRight size={16} />
            </button>
          ) : (
            <button class="primary" onClick={() => navigate('settings')}>
              {t('Enable history', '开启会话记录')}
            </button>
          )}
        </div>
      )}
    </>
  )
}
