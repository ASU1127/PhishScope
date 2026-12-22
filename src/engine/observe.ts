import type { FormTarget, IdentityProfile, PageProof } from '../shared/schema'
import { cleanHost, parseAddress, related } from './domain'
import { claimedBrands, messageSignals, shownHost } from './identity'
import { organizationClaims } from './organization'

export interface Observation extends PageProof {
  pressure: boolean
  secretRequest: boolean
  destinations: string[]
  refresh: string
  hidden: number
}

export function emptyObservation(): Observation {
  return {
    forms: 0,
    passwords: 0,
    otps: 0,
    cards: 0,
    unbound: 0,
    actions: [],
    brands: [],
    links: 0,
    frames: 0,
    frameGaps: 0,
    shadowRoots: 0,
    limited: false,
    pressure: false,
    secretRequest: false,
    destinations: [],
    refresh: '',
    hidden: 0,
  }
}
function kindOf(input: HTMLInputElement): FormTarget['kind'] | null {
  const auto = (input.getAttribute('autocomplete') || '').toLowerCase()
  const hint = [
    input.getAttribute('name'),
    input.id,
    input.getAttribute('placeholder'),
    input.getAttribute('aria-label'),
  ]
    .join(' ')
    .slice(0, 200)
  if (
    /one-time-code/.test(auto) ||
    /(?:^|[\s_-])(?:otp|totp|2fa|mfa|verification[-_ ]?code)(?:$|[\s_-])|动态口令|短信验证码/i.test(hint)
  )
    return 'otp'
  if (/\bcc-(?:number|csc)\b/.test(auto) || /card[-_ ]?number|^cv[cv]2?$|银行卡号/i.test(hint)) return 'card'
  if (input.type === 'password' || /(?:^|\s)(?:current|new)-password\b/.test(auto)) return 'password'
  return null
}

function actionOf(
  form: HTMLFormElement,
  control: Element | null,
  kind: FormTarget['kind'],
  page: URL,
  docUrl: URL,
  base: string,
): FormTarget {
  // A form control may shadow properties on its owner form. Read attributes via the prototype.
  const attr = (name: string) => Element.prototype.getAttribute.call(form, name)
  const methodPart = control?.getAttribute('formmethod') ?? attr('method') ?? ''
  const method =
    methodPart.toUpperCase() === 'POST' ? 'POST' : methodPart.toUpperCase() === 'DIALOG' ? 'DIALOG' : 'GET'
  const raw = control?.getAttribute('formaction') ?? attr('action')
  let url: URL | null = null
  try {
    url = raw?.trim() ? new URL(raw, base) : docUrl
  } catch {
    /* Unknown target is reported as a coverage limit. */
  }
  if (!url || !/^https?:$/.test(url.protocol))
    return { kind, method, scheme: 'other', host: '', relation: 'unknown' }
  const host = cleanHost(url.hostname)
  return {
    kind,
    method,
    scheme: url.protocol === 'https:' ? 'https' : 'http',
    host,
    relation: url.origin === page.origin ? 'same' : related(host, page.hostname) ? 'sibling' : 'external',
  }
}

// Read structure, never field values. No form names, visible copy, or paths are returned.
export function observe(doc: Document, page: URL, profiles: IdentityProfile[] = []) {
  const out = emptyObservation()
  const brandMap = new Map<string, boolean>()
  const actions = new Map<string, FormTarget>()
  const destinations = new Set<string>()
  const roots: { node: Document | ShadowRoot; url: URL }[] = [{ node: doc, url: page }]
  const watched: (Document | ShadowRoot)[] = []
  let budget = 12000
  for (let i = 0; i < roots.length && budget > 0; i++) {
    const { node, url } = roots[i]
    watched.push(node)
    const owner: Document = node.nodeType === 9 ? (node as Document) : node.ownerDocument!
    const base = owner.baseURI && !owner.baseURI.startsWith('about:') ? owner.baseURI : url.href
    let identity = (node === owner ? owner.title : '').slice(0, 360)
    let message = ''
    const walker = owner.createTreeWalker(node, 1)
    let el: Element | null
    const sensitive = new Map<HTMLFormElement, Set<FormTarget['kind']>>()
    const overrides = new Map<HTMLFormElement, Element[]>()
    while (budget > 0 && (el = walker.nextNode() as Element | null)) {
      budget--
      const tag = Reflect.get(Element.prototype, 'localName', el)
      const shadow = Reflect.get(Element.prototype, 'shadowRoot', el) as ShadowRoot | null
      if (shadow) {
        if (roots.length < 40) {
          roots.push({ node: shadow, url })
          out.shadowRoots++
        } else out.limited = true
      }
      if (tag === 'iframe' || tag === 'frame') {
        out.frames++
        try {
          const inner = (el as HTMLIFrameElement).contentDocument
          const innerUrl = inner && parseAddress(inner.URL)
          if (
            inner &&
            inner.documentElement &&
            roots.length < 40 &&
            (!innerUrl || innerUrl.origin === page.origin)
          ) {
            roots.push({ node: inner, url: innerUrl || url })
          } else out.frameGaps++
        } catch {
          out.frameGaps++
        }
      }
      if (tag === 'meta' && /^refresh$/i.test(el.getAttribute('http-equiv') || '')) {
        const raw = el
          .getAttribute('content')
          ?.slice(0, 2048)
          .match(/\burl\s*=\s*['"]?([^'"]+)/i)?.[1]
        if (raw)
          try {
            const hop = new URL(raw, base)
            if (/^https?:$/.test(hop.protocol) && !related(hop.hostname, page.hostname))
              out.refresh = cleanHost(hop.hostname)
          } catch {
            /* Malformed meta refresh */
          }
      }
      if (tag === 'form') out.forms++
      // Detect both external form-associated controls and image submitters, which
      // are omitted by HTMLFormElement.elements on some browsers.
      if (
        (tag === 'button' || tag === 'input') &&
        (el.hasAttribute('formaction') || el.hasAttribute('formmethod'))
      ) {
        const submitter = el as HTMLInputElement | HTMLButtonElement
        if (submitter.form && /^(submit|image)$/.test(submitter.type)) {
          const controls = overrides.get(submitter.form) || []
          if (controls.length < 32) controls.push(el)
          else out.limited = true
          overrides.set(submitter.form, controls)
        }
      }
      if (tag === 'input') {
        const input = el as HTMLInputElement
        const kind = kindOf(input)
        if (!kind) continue
        if (input.hidden || input.type === 'hidden') {
          out.hidden++
          continue
        }
        if (kind === 'password') out.passwords++
        else if (kind === 'otp') out.otps++
        else out.cards++
        const form = input.form
        if (!form) out.unbound++
        else {
          const set = sensitive.get(form) || new Set<FormTarget['kind']>()
          set.add(kind)
          sensitive.set(form, set)
        }
      }
      if (/^(h1|h2|h3|legend)$/.test(tag) && identity.length < 1500)
        identity += ' ' + (el.textContent || '').slice(0, 240)
      if (/^(h1|h2|h3|p|label|button|legend|strong|small)$/.test(tag) && message.length < 8000)
        message += ' ' + (el.textContent || '').slice(0, 360)
      if (tag === 'a' && el.hasAttribute('href')) {
        const href = el.getAttribute('href') || ''
        if (out.links >= 300 || href.length > 8192) {
          out.limited = true
          continue
        }
        if (!href || /^(?:#|mailto:|tel:|javascript:|data:)/i.test(href)) continue
        try {
          const target = new URL(href, base)
          if (!/^https?:$/.test(target.protocol)) continue
          out.links++
          const actual = cleanHost(target.hostname)
          destinations.add(actual)
          const shown = shownHost((el.textContent || '').slice(0, 400))
          if (shown && !related(shown, actual) && !out.mismatch) out.mismatch = { shown, actual }
        } catch {
          /* Non-address anchor */
        }
      }
    }
    for (const [form, kinds] of sensitive) {
      const controls: (Element | null)[] = [null, ...(overrides.get(form) || [])]
      for (const kind of kinds)
        for (const control of controls) {
          const target = actionOf(form, control, kind, page, url, base)
          if (actions.size < 32) actions.set(JSON.stringify(target), target)
          else out.limited = true
        }
    }
    for (const brand of [
      ...claimedBrands(identity, page.hostname),
      ...organizationClaims(profiles, identity, page.hostname),
    ])
      brandMap.set(brand.name, brand.aligned)
    const flags = messageSignals(identity + ' ' + message)
    out.pressure ||= flags.urgency && flags.action
    out.secretRequest ||= flags.secret
  }
  out.limited ||= budget === 0
  out.brands = [...brandMap].map(([name, aligned]) => ({ name, aligned }))
  out.actions = [...actions.values()]
  out.destinations = [...destinations]
  return { snapshot: out, watched }
}
