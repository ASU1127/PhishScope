import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Download,
  Info,
  Laptop,
  ListChecks,
  LockKeyhole,
  Moon,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { published, zoneCount } from '../engine/age'
import { parseWatchRule } from '../engine/domain'
import { maxProfiles, normalKey, profileFrom } from '../engine/organization'
import { type IdentityProfile, type Preferences, type WatchRule } from '../shared/schema'
import { download, requestGuard } from './actions'
import { useScope } from './context'
import { Heading, IconButton, Modal, Section, Switch } from './kit'
import { Organizations } from './organizations'

function Setting({ title, text, children }: { title: string; text: string; children: ComponentChildren }) {
  return (
    <div class="setting">
      <div>
        <b>{title}</b>
        <p>{text}</p>
      </div>
      {children}
    </div>
  )
}
export function Settings() {
  const { prefs, t, update, refresh, complain, notify } = useScope()
  const [busy, wait] = useState(false)
  const [prompt, ask] = useState<'on' | 'off' | 'history' | 'list' | ''>('')
  const [value, input] = useState('')
  const [children, include] = useState(false)
  const [bad, fail] = useState('')
  const [nextRules, preview] = useState<WatchRule[]>([])
  const [nextProfiles, listProfiles] = useState<IdentityProfile[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const all = prefs.guard === 'all'
  async function guard(mode: Preferences['guard'], origins: string[] = []) {
    wait(true)
    ask('')
    try {
      await requestGuard(prefs, mode, origins)
      await refresh()
      notify(t('Protection updated.', '防护设置已更新。'))
    } catch (err) {
      complain(err)
    } finally {
      wait(false)
    }
  }
  const add = async (e: Event) => {
    e.preventDefault()
    const rule = parseWatchRule(value, children)
    if (!rule) {
      fail(
        t(
          'Use a hostname without a scheme, path, port or wildcard.',
          '请输入主机名，省略协议、路径、端口和通配符。',
        ),
      )
      return
    }
    const list = [...prefs.watchlist.filter((r) => r.site !== rule.site), rule]
    if (await update({ watchlist: list })) {
      input('')
      fail('')
      notify(t('Watchlist updated.', '关注名单已更新。'))
    }
  }
  async function load(file?: File) {
    if (!file) return
    if (picker.current) picker.current.value = ''
    fail('')
    try {
      if (file.size > 150000) throw new Error()
      const parsed = JSON.parse(await file.text())
      if (
        !['phishscope/watchlist-v1', 'phishscope/policy-v2'].includes(parsed.schema) ||
        !Array.isArray(parsed.rules) ||
        !Array.isArray(parsed.profiles || []) ||
        !(parsed.rules.length || parsed.profiles?.length)
      )
        throw new Error()
      const profiles = new Map(prefs.profiles.map((p) => [normalKey(p.name), p]))
      for (const row of parsed.profiles || []) {
        const profile = profileFrom(row?.name, row?.domains)
        if (!profile) throw new Error()
        profiles.set(normalKey(profile.name), profile)
      }
      if (profiles.size > maxProfiles) throw new Error()
      listProfiles([...profiles.values()])
      const rules = new Map(prefs.watchlist.map((r) => [r.site, r]))
      for (const row of parsed.rules) {
        if (typeof row?.site !== 'string' || typeof row.children !== 'boolean') throw new Error()
        const rule = parseWatchRule(row.site, row.children)
        if (!rule) throw new Error()
        rules.set(rule.site, rule)
      }
      if (rules.size > 500) throw new Error()
      preview([...rules.values()])
      ask('list')
    } catch {
      fail(
        t(
          'Use a valid policy with up to 500 hosts and 40 identities. No changes were made.',
          '请导入有效的 PhishScope 规则，合并后最多 500 个主机和 40 个身份。当前设置未修改。',
        ),
      )
    }
  }
  return (
    <>
      <Heading
        title={t('Protection settings', '防护设置')}
        description={t(
          'Control site access, detection rules and what is kept on this device.',
          '管理网站权限、检测策略和本地数据。',
        )}
      />
      <div class="settings-grid">
        <div class="stack">
          <Section
            title={t('Live protection', '实时防护')}
            icon={ShieldCheck}
            extra={
              <span class={'tag ' + (prefs.guard === 'manual' ? 'neutral' : 'low')}>
                {all
                  ? t('All sites', '全部网站')
                  : prefs.guard === 'sites'
                    ? prefs.origins.length + t(' sites', ' 个站点')
                    : t('Manual', '手动检测')}
              </span>
            }
          >
            <Setting
              title={t('Protect all websites', '所有网站实时防护')}
              text={t(
                'Requires optional access to HTTP and HTTPS sites. Checks the active page and new pages, including form changes.',
                '需要额外的网站访问权限。监测当前活动网页及新打开的网页，检查动态表单变化。',
              )}
            >
              <Switch
                checked={all}
                disabled={busy}
                label={t('All websites', '全部网站')}
                onChange={() => ask(all ? 'off' : 'on')}
              />
            </Setting>
            <p class="note">
              <Info size={15} />
              {all
                ? t(
                    'Turning off full protection returns to manual checks. You can then enable individual sites.',
                    '关闭全站防护后会恢复手动检测，可再逐个开启站点。',
                  )
                : t(
                    'For one site, use the toolbar popup on that page. Access is limited to that protocol and hostname across ports.',
                    '只想保护某个网站时，在对应网页的工具栏弹窗中开启。授权限于该协议和主机名，覆盖其所有端口。',
                  )}
            </p>
            {prefs.guard === 'sites' && (
              <div class="rules">
                {prefs.origins.map((p) => (
                  <div key={p}>
                    <code>{p.slice(0, -2)}</code>
                    <IconButton
                      icon={X}
                      label={t('Revoke access for ', '撤销授权 ') + p}
                      disabled={busy}
                      onClick={() =>
                        guard(
                          'sites',
                          prefs.origins.filter((x) => x !== p),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            )}
            <Setting
              title={t('Warning threshold', '实时预警阈值')}
              text={t(
                'Affects live warnings only. Scores stay the same.',
                '只改变实时弹窗的触发时机，风险分不变。',
              )}
            >
              <select
                value={prefs.sensitivity}
                aria-label={t('Warning threshold', '预警阈值')}
                onChange={(e) => update({ sensitivity: e.currentTarget.value as Preferences['sensitivity'] })}
              >
                <option value="balanced">{t('Balanced · 65+', '均衡 · 65 分')}</option>
                <option value="strict">{t('Strict · 30+', '严格 · 30 分')}</option>
              </select>
            </Setting>
            <Setting
              title={t('Host classification model', '本地域名分类模型')}
              text={t(
                'Adds up to 17 points. Historical fingerprints and other checks remain independent.',
                '最多增加 17 分。关闭后仍保留历史指纹和规则检测。',
              )}
            >
              <Switch
                checked={prefs.model}
                label={t('Host model', '域名模型')}
                onChange={() => update({ model: !prefs.model })}
              />
            </Setting>
          </Section>
          <Organizations />
          <Section
            icon={ListChecks}
            title={t('Watchlist', '关注名单')}
            extra={<span class="count">{prefs.watchlist.length} / 500</span>}
          >
            <p class="muted">
              {t(
                'A direct host match adds 85 points to future scans. Import and export rules to share them with your team.',
                '以后检测到匹配的目标主机时会增加 85 分。可以导入或导出规则，与团队成员共享。',
              )}
            </p>
            <form onSubmit={add} class="rule-form">
              <div class="button-row">
                <input
                  aria-label={t('Hostname', '主机名')}
                  spellcheck={false}
                  autocomplete="off"
                  value={value}
                  onInput={(e) => {
                    input(e.currentTarget.value)
                    fail('')
                  }}
                  placeholder="login.example.org"
                />
                <button class="primary" disabled={!value.trim()}>
                  <Plus size={16} />
                  {t('Save', '保存')}
                </button>
              </div>
              <label class="check">
                <input
                  type="checkbox"
                  checked={children}
                  onChange={(e) => include(e.currentTarget.checked)}
                />
                {t('Include subdomains', '同时匹配下级子域名')}
              </label>
            </form>
            {bad && (
              <p role="alert" class="input-error">
                {bad}
              </p>
            )}
            {prefs.watchlist.length > 0 && (
              <div class="rules">
                {prefs.watchlist.map((rule) => (
                  <div key={rule.site}>
                    <span>
                      <code>{rule.site}</code>
                      {rule.children && <small>{t('Includes subdomains', '含子域名')}</small>}
                    </span>
                    <IconButton
                      icon={X}
                      label={t('Remove ', '移除 ') + rule.site}
                      onClick={() =>
                        update({ watchlist: prefs.watchlist.filter((x) => x.site !== rule.site) })
                      }
                    />
                  </div>
                ))}
              </div>
            )}
            <div class="button-row rule-tools">
              <input
                type="file"
                accept=".json,application/json"
                ref={picker}
                hidden
                onChange={(e) => load(e.currentTarget.files?.[0])}
              />
              <button class="secondary" onClick={() => picker.current?.click()}>
                <Upload size={15} />
                {t('Import', '导入规则')}
              </button>
              <button
                class="secondary"
                disabled={!prefs.watchlist.length && !prefs.profiles.length}
                onClick={() =>
                  download(
                    'PhishScope-rules.json',
                    JSON.stringify(
                      { schema: 'phishscope/policy-v2', rules: prefs.watchlist, profiles: prefs.profiles },
                      null,
                      2,
                    ),
                  )
                }
              >
                <Download size={15} />
                {t('Export', '导出规则')}
              </button>
            </div>
            <p class="fine-print">
              {t(
                'Policy files contain watched hosts and protected identities only.',
                '规则文件只包含关注名单和受保护的身份。',
              )}
            </p>
          </Section>
        </div>
        <div class="stack">
          <Section title={t('Local data', '本地数据')} icon={LockKeyhole}>
            <Setting
              title={t('Session history', '会话记录')}
              text={t(
                'Save manual scans and live warnings for this browser session. Up to 48 entries, including 12 pins.',
                '本次浏览器会话保留手动检测和实时预警，最多 48 条，含 12 条置顶。',
              )}
            >
              <Switch
                checked={prefs.keepHistory}
                label={t('Session history', '会话记录')}
                onChange={() => (prefs.keepHistory ? ask('history') : update({ keepHistory: true }))}
              />
            </Setting>
            <p class="muted">
              {t(
                'Records include hostnames, scores and derived evidence. They omit URL paths, query values, mailbox names, message bodies and form values. Settings and watchlist persist locally.',
                '记录包含主机名、分数和提取的证据，省略路径、参数值、邮箱用户名、正文及表单输入。设置与关注名单会在本机持续保存。',
              )}
            </p>
            <p class="muted">
              {t(
                'Only explicit registration lookups contact a registry. Support covers ' +
                  zoneCount +
                  ' suffixes using an IANA snapshot dated ' +
                  published.slice(0, 10) +
                  '.',
                '只有主动查询域龄时才会联系注册局。基于 ' +
                  published.slice(0, 10) +
                  ' 的 IANA 名录，支持 ' +
                  zoneCount +
                  ' 个后缀。',
              )}
            </p>
            <a class="text-button" href="#history">
              {t('Manage history', '管理调查记录')}
              <ArrowRight size={15} />
            </a>
          </Section>
          <Section title={t('Appearance', '界面偏好')} icon={SlidersHorizontal}>
            <Setting
              title={t('Language', '显示语言')}
              text={t('Also applies to warnings.', '同样应用于实时预警。')}
            >
              <select
                aria-label={t('Language', '显示语言')}
                value={prefs.language}
                onChange={(e) => update({ language: e.currentTarget.value as Preferences['language'] })}
              >
                <option value="zh">简体中文</option>
                <option value="en">English</option>
              </select>
            </Setting>
            <div class="segments themes">
              {(['light', 'dark', 'system'] as const).map((key) => {
                const Icon = { light: Sun, dark: Moon, system: Laptop }[key]
                return (
                  <button
                    class={prefs.theme === key ? 'current' : ''}
                    key={key}
                    aria-pressed={prefs.theme === key}
                    onClick={() => update({ theme: key })}
                  >
                    <Icon size={15} />
                    {key === 'light'
                      ? t('Light', '浅色')
                      : key === 'dark'
                        ? t('Dark', '深色')
                        : t('Auto', '跟随系统')}
                  </button>
                )
              })}
            </div>
          </Section>
          <Section title={'PhishScope ' + chrome.runtime.getManifest().version} icon={BookOpen}>
            <p class="muted">
              {t(
                'Right-click a link or selected email text to inspect it without visiting the destination.',
                '右键单击链接或选中的邮件文字，可以直接检测，无需打开目标。',
              )}
            </p>
            <div class="shortcuts">
              <span>{t('Inspect tab', '检测当前页')}</span>
              <kbd>Alt + Shift + P</kbd>
            </div>
            <div class="shortcuts">
              <span>{t('Scan center', '打开检测中心')}</span>
              <kbd>Alt + Shift + U</kbd>
            </div>
            <a class="text-button" href="third-party.txt" target="_blank" rel="noopener noreferrer">
              {t('Licenses & sources', '开源许可与数据来源')}
              <ArrowUpRight size={15} />
            </a>
          </Section>
        </div>
      </div>
      {!!prompt && (
        <Modal
          close={() => ask('')}
          title={
            prompt === 'list'
              ? t('Merge rules?', '合并规则？')
              : prompt === 'history'
                ? t('Disable history?', '关闭会话记录？')
                : prompt === 'on'
                  ? t('Protect all websites?', '启用全站防护？')
                  : t('Return to manual checks?', '恢复手动检测？')
          }
        >
          <p>
            {prompt === 'list'
              ? t(
                  'Merged policy contains ' +
                    nextRules.length +
                    ' hosts and ' +
                    nextProfiles.length +
                    ' identities. Matching entries will be replaced.',
                  '合并后有 ' +
                    nextRules.length +
                    ' 个主机、' +
                    nextProfiles.length +
                    ' 个身份。同名条目将被导入的配置替换。',
                )
              : prompt === 'history'
                ? t(
                    'Existing session records and pins will be cleared. Current results can still be displayed and exported.',
                    '将清空本次会话的历史和置顶记录。检测结果仍可即时查看和导出。',
                  )
                : prompt === 'on'
                  ? t(
                      'The browser will request access to HTTP and HTTPS websites. This replaces the current site selection. No form values are read.',
                      '浏览器将请求访问 HTTP 和 HTTPS 网站的权限，并替代原有单站选择。插件不读取表单输入值。',
                    )
                  : t(
                      'The automatic monitor will stop and site access will be released.',
                      '自动监测将停止，并释放站点权限。',
                    )}
          </p>
          {prompt === 'list' && (
            <div class="rules">
              {nextProfiles.map((p) => (
                <div key={p.name}>
                  <b>{p.name}</b>
                  <code>{p.domains.join(' / ')}</code>
                </div>
              ))}
              {nextRules.map((r) => (
                <div key={r.site}>
                  <code>{r.site}</code>
                  <span>{r.children ? t('Subdomains', '含子域名') : t('Exact', '精确匹配')}</span>
                </div>
              ))}
            </div>
          )}
          <div class="modal-buttons">
            <button class="secondary" onClick={() => ask('')}>
              {t('Cancel', '取消')}
            </button>
            <button
              class={prompt === 'history' ? 'danger' : 'primary'}
              onClick={async () => {
                if (prompt === 'on' || prompt === 'off') return guard(prompt === 'on' ? 'all' : 'manual')
                if (prompt === 'list') await update({ watchlist: nextRules, profiles: nextProfiles })
                else await update({ keepHistory: false })
                ask('')
              }}
            >
              {t('Confirm', '确认')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
