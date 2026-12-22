import { observe } from './engine/observe'
import { send } from './shared/messages'
import type { IdentityProfile } from './shared/schema'
export async function capture() {
  const profiles = await send<IdentityProfile[]>({ op: 'profiles' })
  const page = new URL(location.href)
  return { url: page.href, snapshot: observe(document, page, profiles).snapshot }
}
