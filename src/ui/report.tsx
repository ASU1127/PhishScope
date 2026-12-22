import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  Globe2,
  History,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Network,
  Pin,
  PinOff,
  ShieldPlus,
  Trash2,
} from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { addRegistration, importRegistration, queryRegistration, registryFor } from '../engine/age'
import { matchedRule, parseWatchRule } from '../engine/domain'
import { correlate } from '../engine/records'
import { send } from '../shared/messages'
import { type Check, type Coverage, type Disposition, type RecordItem } from '../shared/schema'
import { exportRecords } from './actions'
import { copyError, useScope } from './context'
import {
  Empty,
  Facts,
  IconButton,
  Modal,
  RiskDial,
  Section,
  actionText,
  bandIcons,
  bandName,
  channelIcons,
  channelName,
  checkName,
  coverageIcons,
  coverageName,
  dateText,
} from './kit'
import { statusText } from './lists'
import { AddressPanel, EvidencePanel, MailPanels, ModelPanel, PagePanel } from './proof'

function DomainAge({ item, save }: { item: RecordItem; save: (r: RecordItem) => Promise<void> }) {
  const { t, complain } = useScope()
  const { report } = item
  const config = registryFor(report.host)
  const [prompt, confirm] = useState(false)
  const [loading, set] = useState(false)
  const [failure, fail] = useState('')
  async function readFile(file: File) {
    if (!config || loading) return
    set(true)
    fail('')
    try {
      const data = importRegistration(file.size <= 800000 ? await file.text() : '', report.host)
      await save({ ...item, report: addRegistration(report, data) })
    } catch (e) {
      fail(copyError(e, t))
    } finally {
      set(false)
    }
  }
  async function lookup() {
    if (!config) return
    set(true)
    fail('')
    confirm(false)
    const permission = { origins: [config.origin] }
    let temporary = false
    try {
      const existing = await chrome.permissions.contains(permission)
      if (!existing) {
        const granted = await chrome.permissions.request(permission).catch(() => false)
        if (!granted) {
          fail(t('Registry access was not granted.', '未授予注册局访问权限。'))
          return
        }
        temporary = true
      }
      const registration = await queryRegistration(report.host)
      await save({ ...item, report: addRegistration(report, registration) })
    } catch (e) {
      fail(copyError(e, t))
    } finally {
      if (temporary) {
        const state = await chrome.storage.local.get('prefs')
        const prefs = state.prefs as { guard?: string; origins?: string[] } | undefined
        if (prefs?.guard !== 'all' && !prefs?.origins?.includes(config.origin)) {
          try {
            await chrome.permissions.remove(permission)
          } catch (e) {
            complain(e)
          }
        }
      }
      set(false)
    }
  }
  return (
    <Section
      icon={CalendarDays}
      title={t('Domain age', '域名年龄')}
      extra={<span class="tag neutral">RDAP</span>}
    >
      {report.registration ? (
        <>
          <Facts
            data={[
              [t('Registered', '注册日期'), report.registration.date],
              [t('Age at lookup', '查询时域龄'), report.registration.age + t(' days', ' 天')],
              [
                t('Source', '来源'),
                report.registration.source === 'file'
                  ? t('Local file', '本地文件')
                  : report.registration.registry,
              ],
            ]}
          />
          {report.registration.source === 'file' && (
            <p class="fine-print">
              {t(
                'The file matches this domain. Its origin has not been independently verified.',
                '文件中的域名与当前站点一致。未独立验证文件来源。',
              )}
            </p>
          )}
        </>
      ) : config ? (
        <>
          <p class="muted">
            {t(
              'Optional registry lookup. No query is sent until you confirm.',
              '可选的联网查询。确认前不会向注册局发送请求。',
            )}
          </p>
          <button class="secondary fill" disabled={loading} onClick={() => confirm(true)}>
            {loading ? <LoaderCircle class="spin" size={16} /> : <Globe2 size={16} />}
            {t('Check registration date', '查询注册日期')}
          </button>
          <div class="rdap-source">
            <input
              id="rdap-file"
              type="file"
              accept=".json,application/rdap+json,application/json"
              hidden
              disabled={loading}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void readFile(file)
              }}
            />
            <button
              disabled={loading}
              class="text-button"
              onClick={() => document.getElementById('rdap-file')?.click()}
            >
              {t('Import RDAP JSON', '导入 RDAP 文件')}
            </button>
            {config.domain === 'example.com' && (
              <a class="text-button" href="example.com.rdap.json" download="example.com.rdap.json">
                {t('Sample', '示例文件')}
                <Download size={13} />
              </a>
            )}
          </div>
        </>
      ) : (
        <p class="muted">
          {t(
            'No supported registry for this host. This does not affect the score.',
            '该目标没有受支持的注册局，不影响风险分。',
          )}
        </p>
      )}
      {failure && (
        <p class="input-error" role="alert">
          {failure}
        </p>
      )}
      {prompt && config && (
        <Modal title={t('Check the registry?', '向注册局查询？')} close={() => confirm(false)}>
          <p>
            {t(
              'A request containing only the site name will be sent to the registry below. The registry can also see your network address.',
              '本次仅提交下列站点名称，注册局也可看到你的网络地址。',
            )}
          </p>
          <Facts
            data={[
              [t('Site name', '站点名称'), config.domain],
              [t('Registry', '注册局'), config.registry],
            ]}
          />
          <p class="fine-print">
            {t(
              'No message, full URL, query values or cookies are included. Newly requested access is released after the check.',
              '不包含正文、完整网址、参数值或 Cookie。查询结束后将释放临时申请的权限。',
            )}
          </p>
          <div class="modal-buttons">
            <button class="secondary" onClick={() => confirm(false)}>
              {t('Cancel', '取消')}
            </button>
            <button class="primary" onClick={lookup}>
              {t('Allow this lookup', '允许本次查询')}
            </button>
          </div>
        </Modal>
      )}
    </Section>
  )
}
export function Transfer({ token }: { token: string }) {
  const { remember, t } = useScope()
  const [bad, fail] = useState(false)
  useEffect(() => {
    void send<RecordItem>({ op: 'receive', token })
      .then((r) => remember(r, true))
      .catch(() => fail(true))
  }, [token])
  return bad ? (
    <Empty icon={History} title={t('This one-time result has expired.', '一次性结果已过期。')}>
      <a class="primary" href="#scan">
        {t('Scan again', '重新检测')}
      </a>
    </Empty>
  ) : (
    <div class="initial">
      <LoaderCircle class="spin" />
    </div>
  )
}

export function Analysis({ id, previous }: { id: string; previous: string }) {
  const { prefs, zh, t, records, scratch, notify, complain, remember, navigate, refresh, update } = useScope()
  const inHistory = records.find((x) => x.id === id)
  const item = inHistory || (scratch?.id === id ? scratch : undefined)
  const [watch, setWatch] = useState(false)
  const [del, remove] = useState(false)
  if (!item)
    return (
      <Empty
        icon={History}
        title={t('Result unavailable', '结果已失效')}
        text={t(
          'This scan was cleared or is no longer in the current browser session.',
          '本次检测已清除或会话已结束。',
        )}
      >
        <a class="primary" href="#scan">
          {t('Return to scanner', '返回检测中心')}
        </a>
      </Empty>
    )
  const r = item.report
  const Icon = channelIcons[r.channel],
    Status = bandIcons[r.band]
  const linked = correlate(records).filter((c) => c.records.some((x) => x.id === id))
  const watched = matchedRule(r.host, prefs.watchlist)
  const canAdd = !r.demo && !watched && !!parseWatchRule(r.host, false)
  const checks = Object.entries(r.checks).filter(([key]) => key !== 'domain') as [Check, Coverage][]
  const change = async (data: { pinned?: boolean; status?: Disposition }) => {
    try {
      await send<RecordItem>({ op: 'record', id, change: data })
      await refresh()
    } catch (e) {
      complain(e)
    }
  }
  const amend = async (result: RecordItem) => {
    if (inHistory) {
      await send({ op: 'amend', id, report: result.report })
      await refresh()
    } else if (location.hash === '#r/' + id) remember(result)
  }
  async function add() {
    const rule = parseWatchRule(r.host, false)
    if (!rule) return
    if (await update({ watchlist: [...prefs.watchlist, rule] }))
      notify(t('Added. The rule applies to future scans.', '添加成功。规则会在下次检测时生效。'))
    setWatch(false)
  }
  const source = previous.split('/')[0]
  const returnTo =
    source === 'batch'
      ? t('Batch results', '批量结果')
      : source === 'history'
        ? t('Investigations', '调查记录')
        : source === 'case'
          ? t('Shared site', '关联调查')
          : source === 'replay'
            ? t('Incident replay', '事件演示')
            : t('Scan center', '检测中心')
  const goBack = () =>
    ['batch', 'history', 'case', 'replay', 'scan'].includes(source) ? history.back() : navigate('scan')
  const scoreTitle = bandName(r.band, t)
  return (
    <>
      <div class="detail-top">
        <button class="text-button" onClick={goBack}>
          <ArrowLeft size={16} />
          {returnTo}
        </button>
        <div class="button-row">
          {inHistory && (
            <IconButton
              label={item.pinned ? t('Unpin', '取消置顶') : t('Pin', '置顶')}
              icon={item.pinned ? PinOff : Pin}
              onClick={() => change({ pinned: !item.pinned })}
              active={item.pinned}
            />
          )}
          {inHistory && (
            <IconButton
              label={t('Remove from history', '移除记录')}
              icon={Trash2}
              onClick={() => remove(true)}
            />
          )}
          <button class="secondary" onClick={() => exportRecords([item])}>
            <Download size={16} /> {t('Export JSON', '导出 JSON')}
          </button>
        </div>
      </div>
      <div class="result-heading">
        <span class={'box-icon ' + r.channel}>
          <Icon size={23} />
        </span>
        <div>
          <h1>{r.host || t('Message body', '邮件正文')}</h1>
          <p>
            {channelName(r.channel, t)} {t('analysis', '分析')} <i /> {dateText(r.time, zh, true)}{' '}
            {r.demo && <span class="tag demo">{t('Simulation', '模拟数据')}</span>}
          </p>
        </div>
        {inHistory && (
          <label class="status-select">
            <span class="sr-only">{t('Investigation status', '调查状态')}</span>
            <select
              value={item.status}
              onChange={(e) => change({ status: e.currentTarget.value as Disposition })}
            >
              {(['open', 'verified', 'reported'] as Disposition[]).map((key) => (
                <option value={key}>{statusText(key, t)}</option>
              ))}
            </select>
            <ChevronDown size={15} />
          </label>
        )}
      </div>
      <div class="report-grid">
        <div class="stack left-stack">
          <section class={'panel verdict ' + r.band}>
            <div class="verdict-head">
              <Status size={24} />
              <h2>{scoreTitle}</h2>
            </div>
            <RiskDial score={r.score} />
            <div class="band-legend">
              <span class="low">0–29</span>
              <span class="review">30–64</span>
              <span class="high">65–100</span>
            </div>
            <p class="advice">{actionText(r, t)}</p>
            {canAdd && (
              <button class="secondary fill" onClick={() => setWatch(true)}>
                <ShieldPlus size={16} />
                {t('Add host to watchlist', '将主机加入关注名单')}
              </button>
            )}
            {watched && (
              <button class="text-button" onClick={() => navigate('settings')}>
                {t('Watchlist settings', '管理关注名单')}
                <ChevronRight size={15} />
              </button>
            )}
          </section>
          {linked.length > 0 && (
            <Section icon={Network} title={t('Shared sites', '关联站点')}>
              {linked.slice(0, 4).map((c) => (
                <button
                  key={c.site}
                  class="case-link"
                  onClick={() => navigate('case/' + (c.demo ? 'd/' : 'u/') + c.site)}
                >
                  <span>
                    <b>{c.site}</b>
                    <small>
                      {c.records.length +
                        t(' records · ', ' 条记录 · ') +
                        c.channels +
                        t(' sources', ' 类来源')}
                    </small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </Section>
          )}
          <Section icon={ListChecks} title={t('Coverage', '检查范围')}>
            <div class="coverage">
              {checks.map(([key, state]) => {
                const C = coverageIcons[state]
                return (
                  <div key={key}>
                    <span>{checkName(key, t)}</span>
                    <span class={'coverage-state ' + state}>
                      <C size={14} />
                      {coverageName(state, t)}
                    </span>
                  </div>
                )
              })}
            </div>
            {r.checks.source === 'ok' && (
              <p class="fine-print">
                {t(
                  'SHA-256 lookup against historical training URLs. No live reputation feed.',
                  '仅与历史训练网址的 SHA-256 指纹比对，未查询在线信誉库。',
                )}
              </p>
            )}
          </Section>
          {r.host && <DomainAge key={id} item={item} save={amend} />}
          {r.model && <ModelPanel model={r.model} />}
        </div>
        <div class="stack main-stack">
          <EvidencePanel report={r} />
          {r.page && <PagePanel page={r.page} host={r.host} />}
          {r.mail && <MailPanels mail={r.mail} />}
          {r.channel === 'qr' && (
            <div class="note qr-note">
              <LockKeyhole size={17} />
              {t(
                'A web address was decoded locally. The destination was not opened.',
                '已在本机从二维码提取网址，没有访问目标网页。',
              )}
            </div>
          )}
          {r.address && <AddressPanel route={r.address} />}
        </div>
      </div>
      {watch && (
        <Modal title={t('Watch this host?', '关注此主机？')} close={() => setWatch(false)}>
          <div class="note">
            <code>{r.host}</code>
          </div>
          <p>
            {t(
              'Future scans matching this exact hostname will receive 85 risk points. Existing reports keep their original scores.',
              '以后检测到完全相同的主机名时会增加 85 分。已有报告保留原始分数。',
            )}
          </p>
          <div class="modal-buttons">
            <button class="secondary" onClick={() => setWatch(false)}>
              {t('Cancel', '取消')}
            </button>
            <button class="primary" onClick={add}>
              {t('Add host', '确认添加')}
            </button>
          </div>
        </Modal>
      )}
      {del && (
        <Modal title={t('Remove this record?', '移除此记录？')} close={() => remove(false)}>
          <p>
            {t(
              'The session copy and its related case links will be removed.',
              '将移除这一条会话记录及对应的关联关系。',
            )}
          </p>
          <div class="modal-buttons">
            <button class="secondary" onClick={() => remove(false)}>
              {t('Cancel', '取消')}
            </button>
            <button
              class="danger"
              onClick={async () => {
                try {
                  await send({ op: 'forget', id })
                  await refresh()
                  navigate('history')
                } catch (e) {
                  complain(e)
                }
              }}
            >
              {t('Remove', '移除')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
