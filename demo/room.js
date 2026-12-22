const structure = document.querySelector('#structure')
const buttons = Array.from(document.querySelectorAll('[data-mode]'))
let en = false,
  mode = 'clean'
const choose = (a, b) => (en ? a : b)
function node(tag, copy, parent = structure) {
  const el = document.createElement(tag)
  el.textContent = copy
  parent.appendChild(el)
  return el
}
const copy = Array.from(document.querySelectorAll('[data-en]')).map((el) => ({ el, zh: el.textContent }))
function rebuild() {
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  for (const item of copy) item.el.textContent = choose(item.el.dataset.en, item.zh)
  document.querySelector('#lang').textContent = en ? '中' : 'EN'
  for (const button of buttons) button.setAttribute('aria-pressed', String(mode === button.dataset.mode))
  structure.replaceChildren()
  if (mode === 'clean') {
    node('h2', choose('Campus library', '校园图书馆'))
    node('p', choose('The fourth-floor study room now opens at 8 am.', '四层自习室开放时间调整为早上 8 点。'))
    node('code', '0 input · 0 form')
  } else if (mode === 'check') {
    node('h2', choose('Compare the displayed and actual host', '对比显示地址和实际去向'))
    const link = node('a', 'https://library.luma.example')
    link.href = 'https://resources.verify-portal.example/'
    link.setAttribute('aria-disabled', 'true')
    link.tabIndex = -1
    link.addEventListener('click', (e) => e.preventDefault())
    node('p', 'href → resources.verify-portal.example')
  } else {
    node('h2', choose('Luma Campus · Form structure', '星澜大学 · 表单结构'))
    node(
      'p',
      choose(
        'Simulated pressure indicators: “final notice” and “verify”.',
        '模拟催促词包含“最后通知”和“验证”。',
      ),
    )
    const form = node('form', '')
    form.action = 'https://receive.verify-box.example/form'
    form.method = 'POST'
    form.addEventListener('submit', (e) => e.preventDefault())
    for (const [type, name] of [
      ['password', 'current-password'],
      ['text', 'one-time-code'],
    ]) {
      const field = node('input', '', form)
      field.type = type
      field.setAttribute('autocomplete', name)
      field.disabled = true
      field.setAttribute('aria-label', name)
      field.placeholder = name + ' · disabled'
    }
    node('code', 'POST → receive.verify-box.example · blocked by CSP')
  }
}
for (const button of buttons)
  button.addEventListener('click', () => {
    mode = button.dataset.mode
    rebuild()
  })
document.querySelector('#lang').addEventListener('click', () => {
  en = !en
  rebuild()
})
rebuild()
