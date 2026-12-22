import type { IdentityProfile } from '../shared/schema'
import { describeHost, isWithin, parseWatchRule } from './domain'

export const maxProfiles = 40
export const maxAliases = 8

// Every name is a literal. A policy file can never supply executable code or regular expressions.
export const normalKey = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
export function profileFrom(name: string, hosts: string[]): IdentityProfile | null {
  if (typeof name !== 'string' || !Array.isArray(hosts) || hosts.length < 1 || hosts.length > maxAliases)
    return null
  const display = name.trim().replace(/\s+/g, ' ').normalize('NFKC')
  const key = normalKey(display)
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} .&_-]{1,45}$/u.test(display) ||
    key.length < 2 ||
    (/^[a-z0-9]+$/.test(key) && key.length < 4)
  )
    return null
  const domains: string[] = []
  for (const input of hosts) {
    if (typeof input !== 'string') return null
    const rule = parseWatchRule(input, true)
    if (!rule || !rule.children || describeHost(rule.site).local) return null
    if (!domains.includes(rule.site)) domains.push(rule.site)
  }
  return { name: display, domains }
}
function owns(profile: IdentityProfile, host: string) {
  return profile.domains.some((domain) => isWithin(host, domain))
}
export function organizationClaims(profiles: IdentityProfile[], text: string, host: string) {
  if (!profiles.length) return []
  const key = normalKey(text.slice(0, 2400))
  return profiles
    .filter((p) => key.includes(normalKey(p.name)))
    .map((p) => ({ name: p.name, aligned: owns(p, host) }))
}
export function organizationInHost(profiles: IdentityProfile[], host: string) {
  if (!profiles.length) return undefined
  const { decoded } = describeHost(host)
  const key = normalKey(decoded)
  return profiles.find(
    (p) =>
      !owns(p, host) &&
      (key.includes(normalKey(p.name)) ||
        p.domains.some((domain) => ('.' + host + '.').includes('.' + domain + '.'))),
  )
}
