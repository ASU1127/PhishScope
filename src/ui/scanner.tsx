import {
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  CirclePlay,
  Download,
  FileCheck2,
  History,
  Layers,
  Link2,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Paperclip,
  QrCode,
  Search,
  UploadCloud,
  X,
} from 'lucide-preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { batchCsv } from '../engine/batch'
import { type BatchRow, type Job, limits, scanPolicy, send } from '../shared/messages'
import { batchExample, exampleUrl, mailExample } from '../shared/samples'
import type { InputMode, RecordItem, Report } from '../shared/schema'
import { download, work } from './actions'
import { copyError, useScope } from './context'
import { Badge, channelIcons, channelName, Empty, Heading, IconButton, RadarArtwork, Section } from './kit'
import { RecordList } from './lists'

const modes: InputMode[] = ['link', 'email', 'qr', 'batch']
export const modeFrom = (key?: string): InputMode =>
  modes.includes(key as InputMode) ? (key as InputMode) : 'link'
export async function samplePayload(type: InputMode) {
  if (type === 'qr')
    return new Uint8Array(await (await fetch(chrome.runtime.getURL('example.png'))).arrayBuffer())
  return type === 'email' ? mailExample : type === 'batch' ? batchExample : exampleUrl
}

export function Scanner({
  mode,
  onBatch,
  hasBatch,
}: {
  mode: InputMode
  onBatch: (rows: BatchRow[]) => void
  hasBatch: boolean
}) {
  const { t, prefs, navigate, records, remember } = useScope()
  const [text, input] = useState<Record<InputMode, string>>({ link: '', email: '', qr: '', batch: '' })
  const [files, setFile] = useState<Partial<Record<InputMode, File>>>({})
  const [error, fail] = useState('')
  const [busy, loading] = useState(false)
  const [drag, hover] = useState(false)
  const [progress, setProgress] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const running = useRef<AbortController>()
  const file = files[mode],
    value = text[mode]
  const title = {
    link: t('Where does this link lead?', '这个链接指向哪里？'),
    email: t('Check an email', '检查一封邮件'),
    qr: t('Look inside a QR code', '查看二维码里的网址'),
    batch: t('Triage a list of links', '批量筛查网址'),
  }
  const subtitle = {
    link: t(
      'Inspect the address without visiting the site.',
      '无需打开网页，识别仿冒域名、伪装跳转和异常网址。',
    ),
    email: t(
      'Inspect the sender, authentication claims, links and attachments.',
      '对比发件人、认证头与真实链接，检查附件类型和内嵌二维码。',
    ),
    qr: t(
      'Paste or upload a screenshot. The destination will stay closed.',
      '粘贴或上传截图，在本机解码，不打开目标网页。',
    ),
    batch: t(
      'One address per line. Triage up to 150 rows and export the results.',
      '每行一个网址，最多 150 条。自动去重、排序并支持导出。',
    ),
  }
  const accepts = {
    link: '',
    email: '.eml,.txt,message/rfc822,text/plain',
    qr: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',
    batch: '.txt,text/plain',
  }
  const examples = [
    {
      id: 'link',
      icon: Link2,
      title: t('Deceptive subdomain', '仿冒品牌网址'),
      desc: t('Find the real site', '识别真实主域名'),
    },
    {
      id: 'email',
      icon: Mail,
      title: t('Campus account alert', '校园账户通知'),
      desc: t('Compare sender and links', '核对发件人与链接'),
    },
    {
      id: 'qr',
      icon: QrCode,
      title: t('Unknown QR code', '来源不明的二维码'),
      desc: t('Decode without opening', '解码并检查目标'),
    },
  ] as const
  useEffect(() => {
    fail('')
    hover(false)
    if (picker.current) picker.current.value = ''
  }, [mode])
  useEffect(() => () => running.current?.abort(), [])
  function update(value: string) {
    input((old) => ({ ...old, [mode]: value }))
    fail('')
  }
  function choose(f: File | undefined) {
    if (f && (f.size > limits[mode] || !f.size)) {
      fail(t('File is empty or exceeds the size limit.', '文件为空或超过大小限制。'))
      return
    }
    if (
      f &&
      mode === 'qr' &&
      !/image\/(?:png|jpeg|webp)$/i.test(f.type) &&
      !/\.(?:png|webp|jpe?g)$/i.test(f.name)
    ) {
      fail(t('Choose a PNG, JPEG or WebP image.', '请选择 PNG、JPEG 或 WebP 图片。'))
      return
    }
    if (f && mode !== 'qr' && !(mode === 'email' ? /\.(?:eml|txt)$/i : /\.txt$/i).test(f.name)) {
      fail(
        mode === 'email'
          ? t('Select an .eml or .txt file.', '请选择 .eml 或 .txt 文件。')
          : t('Select a .txt file.', '请选择 .txt 文件。'),
      )
      return
    }
    setFile((old) => ({ ...old, [mode]: f }))
    fail('')
    if (picker.current) picker.current.value = ''
  }
  async function run(type: InputMode = mode, example = false) {
    if (busy) return
    running.current?.abort()
    const ctrl = new AbortController()
    running.current = ctrl
    loading(true)
    fail('')
    setProgress('')
    try {
      const payload = example
        ? await samplePayload(type)
        : file
          ? type === 'batch'
            ? await file.text()
            : new Uint8Array(await file.arrayBuffer())
          : value.trim()
      const job = { mode: type, payload, policy: scanPolicy(prefs) } as Job
      if (type === 'batch') {
        const result = await work<BatchRow[]>(job, (n, total) => setProgress(n + ' / ' + total), ctrl.signal)
        if (example)
          result.forEach((row) => {
            if (row.report) row.report.demo = true
          })
        onBatch(result)
        return
      }
      const report = await work(job, undefined, ctrl.signal)
      if (example) report.demo = true
      const item = await send<RecordItem>({ op: 'save', report })
      if (!ctrl.signal.aborted) remember(item)
    } catch (e) {
      if (!ctrl.signal.aborted) fail(copyError(e, t))
    } finally {
      if (running.current === ctrl) loading(false)
    }
  }
  const disabled = busy || !(file || value.trim())
  const submit = (
    <button class="scan-submit" type="submit" disabled={disabled}>
      {busy ? (
        <>
          <LoaderCircle size={18} class="spin" />
          {progress || t('Scanning', '检测中')}
        </>
      ) : (
        <>
          {t('Scan', '开始检测')}
          <ArrowRight size={17} />
        </>
      )}
    </button>
  )
  return (
    <>
      <Heading
        title={t('Scan center', '检测中心')}
        description={t(
          'Check links, emails and QR codes on this device.',
          '在本机检查可疑链接、邮件和二维码。',
        )}
      >
        <button class="secondary play" onClick={() => navigate('replay')}>
          <CirclePlay size={17} />
          {t('Replay an incident', '事件演示')}
        </button>
      </Heading>
      <section class={'scan-hero ' + mode}>
        <RadarArtwork />
        <div class="hero-content">
          <div class="mode-tabs" role="group" aria-label={t('Scan mode', '检测方式')}>
            {modes.map((key) => {
              const Icon = channelIcons[key]
              return (
                <button
                  disabled={busy}
                  key={key}
                  class={mode === key ? 'active' : ''}
                  aria-pressed={mode === key}
                  onClick={() => navigate('scan/' + key)}
                >
                  <Icon size={17} />
                  {channelName(key, t)}
                </button>
              )
            })}
          </div>
          <div class="hero-copy">
            <h2>{title[mode]}</h2>
            <p>{subtitle[mode]}</p>
          </div>
          <form
            class={'scan-form' + (drag ? ' drag' : '')}
            onSubmit={(e) => {
              e.preventDefault()
              void run()
            }}
            onDragOver={(e) => {
              if (mode !== 'link') {
                e.preventDefault()
                hover(true)
              }
            }}
            onDragLeave={() => hover(false)}
            onDrop={(e) => {
              e.preventDefault()
              hover(false)
              if (mode !== 'link' && e.dataTransfer?.files[0]) choose(e.dataTransfer.files[0])
            }}
            onPaste={(e) => {
              if (mode === 'qr' && e.clipboardData?.files[0]) {
                e.preventDefault()
                choose(e.clipboardData.files[0])
              }
            }}
          >
            <input
              type="file"
              hidden
              ref={picker}
              accept={accepts[mode]}
              onChange={(e) => choose(e.currentTarget.files?.[0])}
            />
            {mode === 'link' ? (
              <div class="link-field">
                <Link2 size={21} />
                <input
                  aria-label={t('Web address', '网址')}
                  placeholder={t('Paste a URL or type a domain', '粘贴网址或输入域名，例如 example.com')}
                  value={value}
                  onInput={(e) => update(e.currentTarget.value)}
                  autoComplete="off"
                  spellcheck={false}
                  disabled={busy}
                />
                {value && (
                  <IconButton
                    label={t('Clear', '清空')}
                    icon={X}
                    onClick={(e) => {
                      e.preventDefault()
                      update('')
                    }}
                  />
                )}
                {submit}
              </div>
            ) : (
              <div class="file-field">
                {file ? (
                  <div class="file-selected">
                    <FileCheck2 size={26} />
                    <span>
                      <b>{file.name}</b>
                      <small>{(file.size / 1024).toFixed(1)} KB</small>
                    </span>
                    <IconButton
                      label={t('Remove file', '移除文件')}
                      icon={X}
                      onClick={(e) => {
                        e.preventDefault()
                        choose(undefined)
                      }}
                    />
                  </div>
                ) : mode === 'qr' ? (
                  <button class="drop-area" type="button" onClick={() => picker.current?.click()}>
                    <UploadCloud size={30} />
                    <b>
                      {t('Choose an image, drag it here or paste', '选择图片、拖放文件，或按 Ctrl + V 粘贴')}
                    </b>
                    <small>PNG · JPEG · WebP · 8 MB</small>
                  </button>
                ) : (
                  <textarea
                    value={value}
                    onInput={(e) => update(e.currentTarget.value)}
                    spellcheck={false}
                    aria-label={title[mode]}
                    placeholder={
                      mode === 'email'
                        ? t(
                            'Paste the original email source, headers or message text…',
                            '粘贴原始邮件、邮件头或正文，也可以拖入 .eml 文件…',
                          )
                        : t('One URL per line…', '请输入网址，每行一条…')
                    }
                    disabled={busy}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !disabled) {
                        e.preventDefault()
                        void run()
                      }
                    }}
                  />
                )}
                <div class="file-actions">
                  {mode !== 'qr' ? (
                    <button type="button" onClick={() => picker.current?.click()}>
                      <Paperclip size={16} />
                      {mode === 'email'
                        ? t('Import .eml · 8 MB', '导入 .eml · 8 MB')
                        : t('Import .txt · 1 MB', '导入 .txt · 1 MB')}
                    </button>
                  ) : (
                    <span>
                      <LockKeyhole size={14} />
                      {t('One code per image', '每张图片解析一个二维码')}
                    </span>
                  )}
                  {value && !file && (
                    <button type="button" onClick={() => update('')}>
                      {t('Clear', '清空')}
                    </button>
                  )}
                  {submit}
                </div>
              </div>
            )}
            {error && (
              <div role="alert" class="form-warning">
                <CircleAlert size={16} />
                {error}
              </div>
            )}
          </form>
          <div class="scan-foot">
            <span>
              <LockKeyhole size={14} />
              {t('Local analysis · No uploads', '本地分析 · 原文不上传')}
            </span>
            {busy ? (
              <button onClick={() => running.current?.abort()}>{t('Cancel', '取消')}</button>
            ) : mode === 'batch' && hasBatch ? (
              <button onClick={() => navigate('batch')}>
                {t('Last batch', '上次结果')}
                <ArrowRight size={14} />
              </button>
            ) : (
              <button onClick={() => run(mode, true)}>
                {t('Try sample', '使用示例')}
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </section>
      <div class="strip-title">
        <h2>{t('Explore a sample', '试试这些场景')}</h2>
        <span>{t('Simulated data', '模拟数据')}</span>
      </div>
      <div class="examples">
        {examples.map(({ id, icon: Icon, title, desc }) => (
          <button key={id} disabled={busy} class="example" onClick={() => run(id, true)}>
            <span class={'box-icon ' + id}>
              <Icon size={22} />
            </span>
            <span>
              <b>{title}</b>
              <small>{desc}</small>
            </span>
            <ArrowUpRight class="example-arrow" size={18} />
          </button>
        ))}
      </div>
      <Section
        title={t('Recent scans', '最近检测')}
        className="recent"
        extra={
          <button class="text-button" onClick={() => navigate('history')}>
            {t('View all', '查看全部')}
            <ChevronRight size={15} />
          </button>
        }
      >
        {records.length ? (
          <RecordList list={records.slice(0, 4)} />
        ) : (
          <div class="empty-line">
            <span class="box-icon neutral">
              <History size={20} />
            </span>
            <div>
              <b>
                {prefs.keepHistory
                  ? t('No scans this session', '本次会话还没有检测记录')
                  : t('Session history is off', '会话记录已关闭')}
              </b>
              <p>
                {prefs.keepHistory
                  ? t(
                      'Your scans will appear here until the browser closes.',
                      '检测结果会保留至浏览器会话结束。',
                    )
                  : t(
                      'Enable history in Settings to connect related findings.',
                      '可在防护设置中开启会话记录，用于关联调查。',
                    )}
              </p>
            </div>
          </div>
        )}
      </Section>
    </>
  )
}

export function BatchResults({ rows, clear }: { rows: BatchRow[]; clear: () => void }) {
  const { t, navigate, remember, complain } = useScope()
  const [filter, set] = useState('all')
  const [sort, order] = useState(true)
  const [query, search] = useState('')
  if (!rows.length)
    return (
      <Empty icon={Layers} title={t('No batch in this tab', '当前标签页没有批量结果')}>
        <button class="primary" onClick={() => navigate('scan/batch')}>
          {t('Start batch', '开始批量检测')}
        </button>
      </Empty>
    )
  const options = [
    ['all', t('All', '全部')],
    ['high', t('High risk', '高风险')],
    ['review', t('Review', '需核实')],
    ['low', t('Low risk', '低风险')],
    ['duplicate', t('Duplicate', '重复')],
    ['invalid', t('Invalid', '无效')],
  ]
  const status = (row: BatchRow) => row.report?.band || (row.duplicate ? 'duplicate' : 'invalid')
  const visible = rows.filter(
    (r) =>
      (filter === 'all' || status(r) === filter) &&
      (!query || r.report?.host.includes(query.trim().toLowerCase())),
  )
  if (sort) visible.sort((a, b) => (b.report?.score ?? -1) - (a.report?.score ?? -1))
  async function open(report: Report) {
    try {
      remember(await send<RecordItem>({ op: 'save', report }))
    } catch (e) {
      complain(e)
    }
  }
  return (
    <>
      <Heading
        title={t('Batch results', '批量检测结果')}
        description={t(
          'Only opened results are added to session history. Exports omit paths and invalid text.',
          '仅展开的检测结果会进入会话记录。导出不含网址路径或无效原文。',
        )}
      >
        <button class="secondary" onClick={clear}>
          {t('Clear batch', '清空结果')}
        </button>
        <button
          class="primary"
          disabled={!visible.length}
          onClick={() => download('PhishScope-batch.csv', batchCsv(visible), 'text/csv;charset=utf-8')}
        >
          <Download size={16} />
          {t('Export view', '导出筛选结果')} CSV
        </button>
      </Heading>
      <div class="filter-row">
        {options.map(([id, label]) => (
          <button class={filter === id ? 'filter active' : 'filter'} key={id} onClick={() => set(id)}>
            {label} <b>{id === 'all' ? rows.length : rows.filter((x) => status(x) === id).length}</b>
          </button>
        ))}
      </div>
      <Section
        title={t('Address list', '网址列表')}
        extra={
          <button class="text-button" onClick={() => order(!sort)}>
            <ArrowUpDown size={15} />
            {sort ? t('By risk', '按风险排序') : t('By line', '按原始行号')}
          </button>
        }
      >
        <div class="search">
          <Search size={17} />
          <input
            aria-label={t('Search hosts', '搜索域名')}
            value={query}
            onInput={(e) => search(e.currentTarget.value)}
            placeholder={t('Filter by host…', '输入域名筛选…')}
          />
        </div>
        {!visible.length && <Empty icon={Search} title={t('No matching rows', '没有匹配项')} />}
        <div class="batch-rows">
          {visible.map((r) => (
            <button
              key={r.line}
              class="batch-row"
              disabled={!r.report}
              onClick={() => r.report && open(r.report)}
            >
              <span class="row-index">#{r.line}</span>
              {r.report ? (
                <>
                  <span>{r.report.host}</span>
                  <Badge band={r.report.band} score={r.report.score} />
                  <ChevronRight size={15} />
                </>
              ) : (
                <span>
                  {r.duplicate
                    ? t('Same as row ', '重复于第 ') + r.duplicate + t('', ' 行')
                    : t('Invalid input', '无效网址')}
                </span>
              )}
            </button>
          ))}
        </div>
      </Section>
      <button class="text-button next-scan" onClick={() => navigate('scan/batch')}>
        {t('New batch', '新建批量检测')}
        <ArrowRight size={16} />
      </button>
    </>
  )
}
