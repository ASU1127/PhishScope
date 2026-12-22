import ensemble from '../models/ensemble.json'
import type { ModelTrace } from '../shared/schema'
import { assemble, featureNames, siteFeatures } from './features'

export function hostFeatures(hostname: string) {
  const { base, grams } = siteFeatures(hostname)
  return assemble(base, grams, ensemble.grams)
}
export const modelInputs = (base: number[], grams: number[]) => assemble(base, grams, ensemble.grams)

export function predict(features: number[]): number {
  if (features.length !== ensemble.features) throw new RangeError('Model feature shape')
  const inputs = features.map(Math.fround)
  let value = ensemble.bias
  for (const tree of ensemble.trees) {
    let entry = tree[0]
    while (entry.length > 1) entry = tree[inputs[entry[0]] <= entry[1] ? entry[2] : entry[3]]
    value += entry[0]
  }
  return 1 / (1 + Math.exp(-value))
}

export function explain(hostname: string, details = true): ModelTrace {
  const x = hostFeatures(hostname)
  const output = predict(x)
  // A local sensitivity check, not a causal attribution. Substitute one training median at a time.
  const influences = details
    ? x
        .map((v, i) => {
          const modified = x.slice()
          modified[i] = ensemble.baseline[i]
          const delta = v === modified[i] ? 0 : output - predict(modified)
          return { name: featureNames[i], delta }
        })
        .filter((x) => Math.abs(x.delta) > 0.002)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 4)
    : []
  return { output, limit: ensemble.threshold, influences }
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
}

export function lookup(index: Uint8Array, needle: Uint8Array) {
  if (needle.length !== 32 || index.length % 32 !== 0) return false
  let start = 0,
    end = index.length / 32 - 1
  while (start <= end) {
    const middle = (start + end) >>> 1
    let cmp = 0
    for (let j = 0; j < 32 && !cmp; j++) cmp = index[middle * 32 + j] - needle[j]
    if (!cmp) return true
    if (cmp < 0) start = middle + 1
    else end = middle - 1
  }
  return false
}

let index: Promise<Uint8Array> | undefined
async function loadIndex() {
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return null
  // chrome.runtime is not available in all extension workers.
  return readIndex(chrome.runtime.getURL('training.idx'))
}

async function readIndex(url: string) {
  if (!index)
    index = (async () => {
      const response = await fetch(url, { credentials: 'omit', redirect: 'error' })
      if (!response.ok) throw new Error('Missing local index')
      const data = new Uint8Array(await response.arrayBuffer())
      if (!data.length || data.length % 32 !== 0) throw new Error('Invalid local index')
      return data
    })()
  return index
}

export async function historicalMatch(url: URL): Promise<boolean | null> {
  try {
    const localIndex =
      typeof location !== 'undefined' && location.protocol === 'chrome-extension:'
        ? await readIndex(new URL('training.idx', location.href).href)
        : await loadIndex()
    if (!localIndex) return null
    const normalized = new URL(url.href)
    normalized.hash = ''
    normalized.username = ''
    normalized.password = ''
    const hash = await sha256(new TextEncoder().encode(normalized.href))
    return lookup(localIndex, hash)
  } catch {
    index = undefined
    return null
  }
}
