import { describeHost } from './domain'

export const featureNames = [
  'labelLength',
  'digits',
  'dashes',
  'distinct',
  'entropy',
  'privateSuffix',
  'digitRun',
  'consonantRun',
  'transitions',
  'vowels',
  'suffixLength',
  'digitPrefix',
  'nonAscii',
  'longestWord',
  'numberOfLabels',
  'intentWord',
  'gramMean',
  'gramMax',
  'gramMin',
]

const longest = (text: string, pattern: RegExp) =>
  Math.max(0, ...(text.match(pattern) || []).map((word) => word.length))

// The site boundary is deliberate. Neither www nor other subdomains can drive the model.
export function siteFeatures(hostname: string) {
  const { site, domainLabel: label, suffix, privateSuffix } = describeHost(hostname)
  const length = Math.max(1, label.length)
  const characters = new Map<string, number>()
  for (const ch of label) characters.set(ch, (characters.get(ch) ?? 0) + 1)
  let entropy = 0
  for (const n of characters.values()) entropy -= (n / length) * Math.log2(n / length)
  const count = (pattern: RegExp) => (label.match(pattern) || []).length
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789-^$'
  const sequence = '^' + label + '$'
  const grams: number[] = []
  for (let i = 0; i < sequence.length - 2; i++) {
    let index = 0
    for (let j = i; j < i + 3; j++) index = 39 * index + Math.max(0, alphabet.indexOf(sequence[j]))
    grams.push(index)
  }
  const base = [
    length,
    count(/\d/g) / length,
    count(/-/g),
    characters.size / length,
    entropy,
    Number(privateSuffix),
    longest(label, /\d+/g),
    longest(label, /[bcdfghjklmnpqrstvwxyz]+/g),
    count(/(?<=\d)[a-z]|(?<=[a-z])\d/g),
    count(/[aeiou]/g) / length,
    suffix.length,
    Number(/^\d/.test(label)),
    Number(site.includes('xn--')),
    longest(label, /[a-z]+/g),
    suffix.split('.').length,
    Number(
      /login|signin|update|support|account|verify|service|billing|wallet|security|secure|confirm|auth/.test(
        label,
      ),
    ),
  ]
  return { base, grams }
}

export function assemble(base: number[], grams: number[], weights: number[]) {
  const values = grams.map((index) => weights[index] ?? 0)
  return [
    ...base,
    values.reduce((n, v) => n + v, 0) / values.length,
    Math.max(...values),
    Math.min(...values),
  ]
}
