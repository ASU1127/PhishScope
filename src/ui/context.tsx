import { AlertCircle, CheckCircle2, LoaderCircle, X } from 'lucide-preact'
import { createContext, type ComponentChildren } from 'preact'
import { useContext, useEffect, useState } from 'preact/hooks'
import { send, type SettingsChange, type State } from '../shared/messages'
import {
  DEFAULT_PREFERENCES,
  InspectionError,
  type Copy,
  type Preferences,
  type RecordItem,
} from '../shared/schema'

export type T = (english: string, chinese: string) => string
export const translate =
  (zh: boolean): T =>
  (en, cn) =>
    zh ? cn : en
export function copyError(e: unknown, t: T) {
  return e instanceof InspectionError ? t(...e.copy) : t('Action failed. Try again.', '操作失败，请重试。')
}
interface Value extends State {
  t: T
  zh: boolean
  notify: (msg: string, bad?: boolean) => void
  complain: (err: unknown) => void
  refresh: () => Promise<void>
  update: (change: SettingsChange) => Promise<Preferences | undefined>
  navigate: (route: string) => void
  remember: (item: RecordItem, replace?: boolean) => void
  scratch?: RecordItem
}
const Scope = createContext<Value | null>(null)
export const useScope = () => useContext(Scope)!

export function Provider({ children }: { children: ComponentChildren }) {
  const [state, set] = useState<State>()
  const [fail, failed] = useState<Copy>()
  const [toast, announce] = useState<{ msg: string; bad: boolean }>()
  const [scratch, memorize] = useState<RecordItem>()
  const preferences = state?.prefs || { ...DEFAULT_PREFERENCES, language: 'zh' }
  const zh = preferences.language === 'zh',
    t = translate(zh)
  const notify = (msg: string, bad = false) => announce({ msg, bad })
  const complain = (err: unknown) => notify(copyError(err, t), true)
  const refresh = async () => {
    try {
      set(await send<State>({ op: 'state' }))
      failed(undefined)
    } catch (e) {
      failed(e instanceof InspectionError ? e.copy : ['Unable to load extension data.', '无法读取扩展数据。'])
    }
  }
  useEffect(() => {
    void refresh()
    let timer = 0
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes.records) {
        const old = changes.records.oldValue as RecordItem[] | undefined
        const next = changes.records.newValue as RecordItem[] | undefined
        memorize((item) =>
          item && old?.some((x) => x.id === item.id) && !next?.some((x) => x.id === item.id)
            ? undefined
            : item,
        )
      }
      if ((area === 'local' && changes.prefs) || (area === 'session' && changes.records)) {
        clearTimeout(timer)
        timer = window.setTimeout(refresh, 30)
      }
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => {
      clearTimeout(timer)
      chrome.storage.onChanged.removeListener(onChange)
    }
  }, [])
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme:dark)')
    const update = () => {
      document.documentElement.lang = zh ? 'zh-CN' : 'en'
      document.documentElement.dataset.theme =
        preferences.theme === 'system' ? (media.matches ? 'dark' : 'light') : preferences.theme
    }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [preferences.theme, zh])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => announce(undefined), toast.bad ? 6400 : 3200)
    return () => clearTimeout(timer)
  }, [toast])
  async function update(change: SettingsChange) {
    try {
      const prefs = await send<Preferences>({ op: 'settings', change })
      set((prev) => (prev ? { ...prev, prefs } : prev))
      if (change.keepHistory === false) memorize(undefined)
      return prefs
    } catch (err) {
      complain(err)
    }
  }
  const navigate = (route: string) => {
    location.hash = route
  }
  const remember = (item: RecordItem, replace = false) => {
    memorize(item)
    const hash = 'r/' + item.id
    if (replace && location.hash !== '#' + hash) location.replace('#' + hash)
    else navigate(hash)
  }
  if (!state && fail)
    return (
      <div class="initial">
        <AlertCircle size={28} />
        <p>{t(...fail)}</p>
        <button class="primary" onClick={refresh}>
          {t('Retry', '重新连接')}
        </button>
      </div>
    )
  if (!state)
    return (
      <div class="initial" aria-busy="true">
        <LoaderCircle class="spin" size={25} />
      </div>
    )
  return (
    <Scope.Provider
      value={{ ...state, t, zh, notify, complain, refresh, update, navigate, scratch, remember }}
    >
      {children}
      {toast && (
        <div role="status" class={'toast' + (toast.bad ? ' error' : '')}>
          {toast.bad ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
          <span>{toast.msg}</span>
          <button aria-label={t('Dismiss', '关闭')} onClick={() => announce(undefined)}>
            <X size={16} />
          </button>
        </div>
      )}
    </Scope.Provider>
  )
}
