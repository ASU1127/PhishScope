import { Parser } from 'htmlparser2'
import { parseAddress, related } from './domain'
import { shownHost } from './identity'

export interface MailAddress {
  url: URL
  shown: string
  source: 'text' | 'html' | 'qr'
}

export function mailBody(plain: string, markup: string) {
  const found: MailAddress[] = []
  const embedded: Uint8Array[] = []
  const known = new Map<string, number>()
  const flags = new Set<string>()
  let limited = markup.length > 1200000 || plain.length > 600000
  let visible = '',
    ignored = 0,
    active: { url: URL; label: string } | null = null,
    base = ''
  const add = (url: URL, shown: string, source: MailAddress['source']) => {
    const key = url.href
    const index = known.get(key)
    const mismatch = shown && !related(shown, url.hostname)
    if (mismatch) flags.add('label')
    if (index !== undefined) {
      if (mismatch && !found[index].shown) found[index] = { url, shown, source }
      return
    }
    if (found.length >= 60) {
      limited = true
      return
    }
    known.set(key, found.length)
    found.push({ url, shown, source })
  }
  const finish = () => {
    if (active) add(active.url, shownHost(active.label), 'html')
    active = null
  }
  const parser = new Parser(
    {
      onopentag(tag, attrs) {
        if (['style', 'script', 'head', 'template', 'noscript', 'title'].includes(tag)) ignored++
        if (tag === 'base' && !base && attrs.href) base = parseAddress(attrs.href)?.href || ''
        if (ignored) return
        if (tag === 'a' || tag === 'area') {
          finish()
          const raw = (attrs.href || '').trim().replace(/[\t\r\n]/g, '')
          if (/^(?:javascript|data|file|vbscript|intent|ms-excel|ms-word|shell):/i.test(raw)) {
            flags.add('active')
            return
          }
          if (/^(?:tel|mailto):/i.test(raw) || !raw || raw.startsWith('#')) return
          let value = raw.startsWith('//') ? 'https:' + raw : raw
          if (base && raw.length <= 8192)
            try {
              value = new URL(raw, base).href
            } catch {
              /* Invalid address */
            }
          const url = parseAddress(value)
          if (url) active = { url, label: '' }
          else limited = true
        }
        if (tag === 'img') {
          const src = attrs.src || ''
          if (active && attrs.alt && active.label.length < 400) active.label += attrs.alt.slice(0, 400)
          if (/^data:image\/(?:png|jpe?g|webp);base64,/i.test(src)) {
            if (src.length > 900000 || embedded.length >= 3) {
              limited = true
              return
            }
            try {
              const data = atob(src.slice(src.indexOf(',') + 1))
              embedded.push(Uint8Array.from(data, (ch) => ch.charCodeAt(0)))
            } catch {
              limited = true
            }
          } else if (/^(?:https?:)?\/\//i.test(src)) flags.add('remote')
        }
        if (tag === 'form' || (tag === 'input' && /password/i.test(attrs.type || ''))) flags.add('form')
        if (['br', 'div', 'p', 'li', 'td'].includes(tag) && visible.length < 300000) visible += ' '
      },
      ontext(value) {
        if (ignored) return
        if (visible.length < 300000) visible += value.slice(0, 300000 - visible.length)
        else limited = true
        if (active && active.label.length < 400) active.label += value.slice(0, 400)
      },
      onclosetag(tag) {
        if (tag === 'a' || tag === 'area') finish()
        if (['style', 'script', 'head', 'template', 'noscript', 'title'].includes(tag))
          ignored = Math.max(0, ignored - 1)
      },
    },
    { decodeEntities: true },
  )
  parser.end(markup.slice(0, 1200000))
  finish()
  const text = plain.slice(0, 600000) + ' ' + visible
  const urls = /(?:https?:\/\/|www\.)[^\s<>"'，。；、【】《》“”！？（）\u200b-\u200f]+/gi
  let total = 0
  for (const m of text.matchAll(urls)) {
    if (++total > 300) {
      limited = true
      break
    }
    const url = parseAddress(m[0].replace(/[),.;!?\]}]+$/g, ''), true)
    if (!url) {
      limited = true
      continue
    }
    // Keep link labels as labels when a mail parser derives a plain text part from HTML.
    if (
      found.some((a) => a.shown === url.hostname && !related(a.shown, a.url.hostname)) &&
      !known.has(url.href)
    )
      continue
    add(url, '', 'text')
  }
  return { links: found, embedded, text: text.slice(0, 600000), limited, flags }
}
