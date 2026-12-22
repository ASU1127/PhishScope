import {
  ArrowLeft,
  ChevronRight,
  CirclePlay,
  Download,
  Globe2,
  History,
  Network,
  Search,
  Shield,
  Trash2,
} from 'lucide-preact'
import { useState } from 'preact/hooks'
import { correlate } from '../engine/records'
import { send } from '../shared/messages'
import { type Band, type Channel, bandFor } from '../shared/schema'
import { exportRecords } from './actions'
import { useScope } from './context'
import { Badge, Empty, Heading, Modal, Section, bandName, channelIcons, channelName, roleName } from './kit'
import { RecordList, statusText } from './lists'

export function Investigations() {
  const { records, prefs, t, navigate, complain, refresh } = useScope()
  const [search, find] = useState('')
  const [band, risk] = useState('all')
  const [mode, source] = useState('all')
  const [state, flag] = useState('all')
  const [confirm, prompt] = useState(false)
  const [expanded, expand] = useState(false)
  const cases = correlate(records)
  const query = search.trim().toLowerCase()
  const visible = records
    .filter(
      (x) =>
        (band === 'all' || x.report.band === band) &&
        (mode === 'all' || x.report.channel === mode) &&
        (state === 'all' ||
          (state === 'pinned' && x.pinned) ||
          state === x.status ||
          (state === 'demo' && x.report.demo)) &&
        (!query || x.report.endpoints.some((e) => e.host.includes(query)) || x.report.host.includes(query)),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
  const clear = async () => {
    try {
      await send({ op: 'forget' })
      await refresh()
      prompt(false)
    } catch (e) {
      complain(e)
    }
  }
  return (
    <>
      <Heading
        title={t('Investigations', '调查记录')}
        description={t(
          'Find shared destinations across this browser session.',
          '查看本次浏览器会话中的风险线索和跨来源关联。',
        )}
      >
        <button class="secondary" disabled={!records.length} onClick={() => prompt(true)}>
          <Trash2 size={16} />
          {t('Clear', '清空')}
        </button>
        <button class="primary" disabled={!visible.length} onClick={() => exportRecords(visible)}>
          <Download size={16} />
          {t('Export view', '导出筛选结果')}
        </button>
      </Heading>
      {records.length === 0 ? (
        <div class="panel">
          <Empty
            icon={History}
            title={
              prefs.keepHistory
                ? t('No investigations yet', '还没有检测记录')
                : t('History is disabled', '会话记录已关闭')
            }
            text={
              prefs.keepHistory
                ? t(
                    'Run a scan or replay a simulated incident to see how a message, a QR code and a page connect.',
                    '先检测一条网址，或通过事件演示查看邮件、二维码与网页如何关联。',
                  )
                : t(
                    'History stays on this device and expires at the end of the browser session.',
                    '会话记录仅保留在本机，浏览器会话结束后自动失效。',
                  )
            }
          >
            <button class="primary" onClick={() => navigate(prefs.keepHistory ? 'replay' : 'settings')}>
              {prefs.keepHistory ? <CirclePlay size={17} /> : <Shield size={17} />}
              {prefs.keepHistory ? t('Replay an incident', '开始事件演示') : t('Open settings', '打开设置')}
            </button>
          </Empty>
        </div>
      ) : (
        <>
          <Section
            title={t('Shared sites', '关联站点')}
            className="case-panel"
            icon={Network}
            extra={<span class="count">{cases.length}</span>}
          >
            {cases.length > 0 ? (
              <div class="case-list">
                {cases.slice(0, expanded ? cases.length : 3).map((c) => (
                  <button
                    class="case-row"
                    key={c.site + String(c.demo)}
                    onClick={() => navigate('case/' + (c.demo ? 'd/' : 'u/') + c.site)}
                  >
                    <span class="box-icon neutral">
                      <Globe2 size={19} />
                    </span>
                    <span class="site-info">
                      <b>{c.site}</b>
                      <small>
                        {c.records.length +
                          t(' records · ', ' 条记录 · ') +
                          c.channels +
                          t(' sources', ' 类来源')}
                        {c.demo ? ' · ' + t('Simulation', '模拟') : ''}
                      </small>
                    </span>
                    <span class="sources">
                      {[...new Set(c.records.map((x) => x.report.channel))].map((channel) => {
                        const Icon = channelIcons[channel]
                        return (
                          <span class={'mini-icon ' + channel} key={channel}>
                            <Icon size={16} />
                          </span>
                        )
                      })}
                    </span>
                    <Badge band={bandFor(c.score)} score={c.score} />
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            ) : (
              <p class="muted">
                {t(
                  'No two records share a site yet. Link labels alone do not create a case.',
                  '暂无多条记录指向同一个站点。只有链接显示文字相同不会建立关联。',
                )}
              </p>
            )}
            {cases.length > 3 && (
              <button class="text-button" onClick={() => expand(!expanded)}>
                {expanded ? t('Show fewer', '收起') : t('Show all sites', '全部站点')}
                <ChevronRight size={15} />
              </button>
            )}
          </Section>
          <Section
            title={t('Session records', '会话记录')}
            className="timeline"
            extra={
              <span class="muted">
                {visible.length} / {records.length}
              </span>
            }
          >
            <div class="tools">
              <div class="search">
                <Search size={16} />
                <input
                  type="search"
                  aria-label={t('Find a domain', '查找域名')}
                  placeholder={t('Find a domain', '搜索关联域名')}
                  value={search}
                  onInput={(e) => find(e.currentTarget.value)}
                />
              </div>
              <select
                value={mode}
                aria-label={t('Source', '来源')}
                onChange={(e) => source(e.currentTarget.value)}
              >
                <option value="all">{t('All sources', '全部来源')}</option>
                {(['page', 'email', 'qr', 'link'] as Channel[]).map((v) => (
                  <option value={v} key={v}>
                    {channelName(v, t)}
                  </option>
                ))}
              </select>
              <select
                value={band}
                aria-label={t('Risk', '风险')}
                onChange={(e) => risk(e.currentTarget.value)}
              >
                <option value="all">{t('All risks', '全部风险')}</option>
                {(['high', 'review', 'low'] as Band[]).map((v) => (
                  <option value={v} key={v}>
                    {bandName(v, t)}
                  </option>
                ))}
              </select>
              <select
                value={state}
                aria-label={t('Status', '状态')}
                onChange={(e) => flag(e.currentTarget.value)}
              >
                <option value="all">{t('All statuses', '全部状态')}</option>
                <option value="pinned">{t('Pinned', '已置顶')}</option>
                <option value="demo">{t('Simulations', '模拟数据')}</option>
                {(['open', 'verified', 'reported'] as const).map((v) => (
                  <option value={v} key={v}>
                    {statusText(v, t)}
                  </option>
                ))}
              </select>
            </div>
            {visible.length ? (
              <RecordList list={visible} detailed />
            ) : (
              <Empty icon={Search} title={t('No matching records', '没有符合条件的记录')}>
                <button
                  class="text-button"
                  onClick={() => {
                    find('')
                    risk('all')
                    source('all')
                    flag('all')
                  }}
                >
                  {t('Reset filters', '重置筛选')}
                </button>
              </Empty>
            )}
          </Section>
        </>
      )}
      {confirm && (
        <Modal title={t('Clear this session?', '清空本次会话记录？')} close={() => prompt(false)}>
          <p>
            {t(
              'All session records and pins will be removed. Saved exports and settings stay on this device.',
              '所有会话记录和置顶项将被移除。已经导出的文件和设置会保留。',
            )}
          </p>
          <div class="modal-buttons">
            <button class="secondary" onClick={() => prompt(false)}>
              {t('Cancel', '取消')}
            </button>
            <button class="danger" onClick={clear}>
              {t('Clear records', '清空记录')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

export function CaseView({ site, demo }: { site: string; demo: boolean }) {
  const { records, t, navigate } = useScope()
  const group = correlate(records).find((g) => g.site === site && g.demo === demo)
  const [focused, focus] = useState<Channel>()
  if (!group)
    return (
      <Empty icon={Network} title={t('This site no longer has related records.', '该站点已没有关联记录。')}>
        <a class="primary" href="#history">
          {t('Investigations', '调查记录')}
        </a>
      </Empty>
    )
  const channels = [...new Set(group.records.map((x) => x.report.channel))]
  const visible = group.records.filter((r) => !focused || r.report.channel === focused)
  const steps = channels.map((key) => {
    const items = group.records.filter((r) => r.report.channel === key)
    const targets = [...new Set(items.flatMap((r) => group.roles.get(r.id) || []))]
    return { key, items, targets }
  })
  return (
    <>
      <button class="text-button back" onClick={() => navigate('history')}>
        <ArrowLeft size={15} />
        {t('Investigations', '调查记录')}
      </button>
      <Heading
        title={site}
        description={
          t('Connected by a shared site · ', '同站点关联 · ') +
          group.records.length +
          t(' records', ' 条记录') +
          (demo ? ' · ' + t('Simulation', '模拟数据') : '')
        }
      >
        <button class="secondary" onClick={() => exportRecords(group.records)}>
          <Download size={16} />
          {t('Export case', '导出关联记录')}
        </button>
      </Heading>
      <Section
        title={t('How the records connect', '关联路径')}
        icon={Network}
        extra={<Badge band={bandFor(group.score)} score={group.score} />}
      >
        <div class="map-view">
          <div class="map-inputs">
            {steps.map(({ key, items, targets }) => {
              const Icon = channelIcons[key]
              return (
                <button
                  key={key}
                  class={'map-source' + (focused === key ? ' chosen' : '')}
                  aria-pressed={focused === key}
                  onClick={() => focus(focused === key ? undefined : key)}
                >
                  <span class={'box-icon ' + key}>
                    <Icon size={20} />
                  </span>
                  <span>
                    <b>
                      {channelName(key, t)} · {items.length}
                    </b>
                    <small>{targets.map((role) => roleName(role, t)).join(' / ')}</small>
                  </span>
                </button>
              )
            })}
          </div>
          <svg viewBox="0 0 200 200" class="edges" preserveAspectRatio="none" fill="none" aria-hidden="true">
            {steps.map(({ key }, i) => (
              <path
                key={key}
                stroke-width="2"
                stroke={focused === key ? 'var(--accent)' : 'var(--wire)'}
                vector-effect="non-scaling-stroke"
                d={
                  'M0 ' +
                  ((i + 0.5) * 200) / steps.length +
                  ' C106 ' +
                  ((i + 0.5) * 200) / steps.length +
                  ' 80 100 185 100'
                }
              />
            ))}
            <path d="M182 95L192 100L182 105Z" fill="var(--accent)" />
          </svg>
          <div class="site-node">
            <Globe2 size={25} />
            <span>
              <small>{t('Shared site', '共同站点')}</small>
              <b>{group.site}</b>
            </span>
          </div>
        </div>
        <p class="fine-print">
          {t(
            'Select a source to filter. The highest individual score is shown. Shared infrastructure is a lead, not proof of common ownership.',
            '点击来源可以筛选。图中取单条记录的最高分。多个目标共用站点可以作为线索，不能直接证明归属相同。',
          )}
        </p>
      </Section>
      <Section
        title={t('Matching records', '匹配记录')}
        className="timeline"
        extra={
          focused ? (
            <button class="text-button" onClick={() => focus(undefined)}>
              {t('Show all', '显示全部')}
            </button>
          ) : undefined
        }
      >
        <RecordList list={visible} detailed />
      </Section>
    </>
  )
}
