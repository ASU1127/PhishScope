import { Building2, Check, Pencil, Plus, Trash2 } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { maxProfiles, normalKey, profileFrom } from '../engine/organization'
import { type IdentityProfile } from '../shared/schema'
import { useScope } from './context'
import { IconButton, Modal, Section } from './kit'

export function Organizations() {
  const { t, prefs, update, notify } = useScope()
  const [name, setName] = useState('')
  const [domains, setDomains] = useState('')
  const [editing, show] = useState<number>()
  const [warning, fail] = useState('')
  const [pending, remove] = useState<IdentityProfile>()
  function edit(index: number) {
    const initial = prefs.profiles[index]
    setName(initial?.name || '')
    setDomains(initial?.domains.join(', ') || '')
    fail('')
    show(index)
  }
  async function submit(e: Event) {
    e.preventDefault()
    const entry = profileFrom(
      name,
      domains
        .trim()
        .split(/[\s,，;；]+/)
        .filter(Boolean),
    )
    if (!entry) {
      fail(
        t(
          'Use a distinctive name and 1–8 domain names without a scheme, wildcard or path.',
          '请输入有辨识度的名称和 1 至 8 个域名。请省略协议、通配符与路径。',
        ),
      )
      return
    }
    if (prefs.profiles.some((p, i) => i !== editing && normalKey(p.name) === normalKey(entry.name))) {
      fail(
        t('Edit the existing name to add more official domains.', '名称已存在，请在原条目中补充官方域名。'),
      )
      return
    }
    const profiles = [...prefs.profiles]
    if (editing === -1) profiles.push(entry)
    else if (editing !== undefined) profiles[editing] = entry
    if (await update({ profiles })) {
      notify(t('Identity protection updated.', '身份保护规则已生效。'))
      show(undefined)
    }
  }
  return (
    <Section
      title={t('Protected identities', '受保护的身份')}
      icon={Building2}
      extra={
        <span class="count">
          {prefs.profiles.length} / {maxProfiles}
        </span>
      }
      className="org-panel"
    >
      <p class="muted">
        {t(
          'Add a school or organization. Compare its name with the real domain in URLs, sign-in headings and message senders.',
          '添加学校或机构名称，检测网址、登录标题和发件人显示名是否与官方域名相符。',
        )}
      </p>
      {!!prefs.profiles.length && (
        <div class="rules">
          {prefs.profiles.map((item, i) => (
            <div key={item.name}>
              <span>
                <b>{item.name}</b>
                <small>{item.domains.join(' · ')}</small>
              </span>
              <IconButton icon={Pencil} label={t('Edit ', '编辑 ') + item.name} onClick={() => edit(i)} />
              <IconButton
                icon={Trash2}
                label={t('Remove ', '移除 ') + item.name}
                onClick={() => remove(item)}
              />
            </div>
          ))}
        </div>
      )}
      <button
        class="secondary add-profile"
        disabled={prefs.profiles.length >= maxProfiles}
        onClick={() => edit(-1)}
      >
        <Plus size={15} />
        {t('Add an identity', '添加保护对象')}
      </button>
      {editing !== undefined && (
        <Modal
          title={
            editing === -1 ? t('Protect an identity', '添加保护对象') : t('Edit identity', '编辑保护对象')
          }
          close={() => show(undefined)}
        >
          <form class="org-form" onSubmit={submit}>
            <label>
              {t('Organization name', '机构名称')}
              <input
                value={name}
                onInput={(e) => {
                  setName(e.currentTarget.value)
                  fail('')
                }}
                placeholder={t('e.g. Northbridge College', '例如 北桥学院')}
                maxLength={46}
                required
                spellcheck={false}
              />
            </label>
            <label>
              {t('Official domains', '官方域名')}
              <textarea
                value={domains}
                onInput={(e) => {
                  setDomains(e.currentTarget.value)
                  fail('')
                }}
                rows={3}
                required
                spellcheck={false}
                placeholder="northbridge.example, nb-campus.example"
              />
            </label>
            <p class="fine-print">
              {t(
                'Use at least two Chinese characters or four Latin characters. Commas separate domains. Subdomains are included. Other warnings still apply on official sites.',
                '至少两个汉字或四个英文字母。多个域名用逗号分隔，自动覆盖下级子域名。官方站点仍会接受其他风险检查。',
              )}
            </p>
            {warning && (
              <p class="input-error" role="alert">
                {warning}
              </p>
            )}
            <div class="modal-buttons">
              <button type="button" class="secondary" onClick={() => show(undefined)}>
                {t('Cancel', '取消')}
              </button>
              <button class="primary" disabled={!name.trim() || !domains.trim()}>
                <Check size={16} />
                {t('Save', '保存')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {pending && (
        <Modal title={t('Remove this identity?', '移除保护对象？')} close={() => remove(undefined)}>
          <p>
            {pending.name} · {pending.domains.join(' / ')}
          </p>
          <div class="modal-buttons">
            <button class="secondary" onClick={() => remove(undefined)}>
              {t('Cancel', '取消')}
            </button>
            <button
              class="danger"
              onClick={async () => {
                await update({ profiles: prefs.profiles.filter((p) => p.name !== pending.name) })
                remove(undefined)
              }}
            >
              {t('Remove', '确认移除')}
            </button>
          </div>
        </Modal>
      )}
    </Section>
  )
}
